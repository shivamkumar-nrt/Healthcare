"""Port of blood-bank-collections.service.ts and its mapper."""

from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from app.core.blood_bank import core, db, eligibility, http, utils
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_collections.repository import blood_bank_collections_repository as repo
from app.modules.blood_bank_collections.entity.blood_bank_collections_entity import COPIED, FUTURE_TOLERANCE, TABLE

def _response(row: dict, donor_number=None, unit: dict | None = None) -> dict:
    return {
        **{key: row[key] for key in COPIED},
        "donorNumber": donor_number,
        "unitId": unit["id"] if unit else None,
        "unitNumber": unit["unitNumber"] if unit else None,
        "collectedAt": db.iso(row["collectedAt"]),
        "createdAt": db.iso(row["createdAt"]),
        "updatedAt": db.iso(row["updatedAt"]),
    }


def _with_refs(conn: Connection, tenant_id: str, rows: list[dict]) -> list[dict]:
    donors = repo.donors_by_ids(conn, tenant_id, list({r["donorId"] for r in rows}))
    numbers = {d["id"]: d["donorNumber"] for d in donors}
    units = repo.units_by_collections(conn, tenant_id, [r["id"] for r in rows])
    by_collection = {u["collectionId"]: u for u in units}
    return [_response(r, numbers.get(r["donorId"]), by_collection.get(r["id"])) for r in rows]


def list_collections(request, tenant_id: str, query: dict):
    where, params = [], {}
    for key, column in (("bloodBankId", "bloodBankId"), ("donorId", "donorId"),
                        ("status", "status"), ("bloodGroup", "bloodGroup"),
                        ("collector", "collectorUserId")):
        if query.get(key):
            where.append(f't."{column}" = :{key}')
            params[key] = query[key]
    start, end = utils.to_timestamp_range(query.get("from"), query.get("to"))
    if start:
        where.append('t."collectedAt" >= :from_at')
        params["from_at"] = start
    if end:
        where.append('t."collectedAt" < :to_at')
        params["to_at"] = end
    source = f"{TABLE} t"
    if (query.get("search") or "").strip():
        source += (' LEFT JOIN blood_bank_units u ON u."collectionId" = t.id'
                   ' AND u."tenantId" = t."tenantId" AND u."deletedAt" IS NULL')
        where.append("(t.\"collectionNumber\" ILIKE :term ESCAPE '\\'"
                     " OR u.\"unitNumber\" ILIKE :term ESCAPE '\\')")
        params["term"] = utils.like_pattern(query["search"])
    with request.app.state.engine.connect() as conn:
        data, meta, links = repo.list_page(conn, request, tenant_id, where, params, source)
        return _with_refs(conn, tenant_id, data), meta, links


def get(engine: Engine, tenant_id: str, collection_id: str) -> dict:
    with engine.connect() as conn:
        row = repo.find_collection(conn, tenant_id, collection_id)
        if not row:
            raise not_found("Collection not found")
        return _with_refs(conn, tenant_id, [row])[0]


def _not_eligible(result: dict) -> ApiError:
    parts = ["Donor is currently not eligible for donation.",
             *(c["message"] for c in result["checks"] if not c["passed"])]
    if result["lastDonationDate"]:
        parts.append(f"Last donation date: {result['lastDonationDate']}.")
    if result["nextEligibleDate"]:
        parts.append(f"Next eligible date: {result['nextEligibleDate']}.")
    if result["remainingDays"] is not None and result["remainingDays"] > 0:
        parts.append(f"Remaining days: {result['remainingDays']}.")
    return ApiError(409, " ".join(parts))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    now = db.now()
    collected_at = utils.parse_date(dto["collectedAt"]) if dto.get("collectedAt") else now
    if collected_at is None:
        raise http.bad_request("collectedAt is not a valid date")
    if collected_at > now + FUTURE_TOLERANCE:
        raise http.bad_request("collectedAt cannot be in the future")
    tenant = ctx.tenant_id

    with engine.begin() as conn:
        core.assert_blood_bank(conn, tenant, dto["bloodBankId"], require_active=True)
        if dto.get("collectionType"):
            core.require_master(conn, tenant, "COLLECTION_TYPE", dto["collectionType"])
        if dto.get("donationType"):
            core.require_master(conn, tenant, "DONATION_TYPE", dto["donationType"])

        # The donor row is locked and the whole rule set re-evaluated on the server;
        # no request field can skip or soften this decision.
        evaluation = eligibility.evaluate_for_collection(
            conn, tenant, donor_id=dto["donorId"], bank_id=dto["bloodBankId"],
            donation_type=dto.get("donationType"), assessment_id=dto["assessmentId"],
            lock_donor=True)
        if not evaluation["result"]["allowed"] or not evaluation["assessment"]:
            raise _not_eligible(evaluation["result"])

        donor = evaluation["donor"]
        collector = dto.get("collectorUserId")
        row = repo.insert_collection(conn, {
            "tenantId": tenant,
            "collectionNumber": repo.next_collection_number(conn, tenant),
            "donorId": donor["id"],
            "bloodBankId": dto["bloodBankId"],
            "assessmentId": dto["assessmentId"],
            "collectedAt": collected_at,
            "bloodGroup": donor["bloodGroup"],
            "volumeMl": dto["volumeMl"],
            "collectionType": dto.get("collectionType"),
            "donationType": dto.get("donationType"),
            "collectorUserId": ctx.user_id if collector is None else collector,
            "equipmentReference": dto.get("equipmentReference"),
            "notes": dto.get("notes"),
            "status": "IN_PROGRESS",
            "createdByUserId": ctx.user_id,
            "updatedByUserId": ctx.user_id,
        })

        # Compare-and-set: two concurrent collections cannot both consume one assessment.
        consumed = repo.consume_assessment(conn, row["id"], dto["assessmentId"], tenant)
        if consumed.rowcount != 1:
            raise ApiError(409, "This eligibility assessment has already been used for a"
                                " collection.")

        core.audit(conn, ctx, "CREATE", "blood_bank_collection", row["id"], None,
                   {key: row[key] for key in ("collectionNumber", "donorId", "bloodBankId",
                                              "assessmentId", "status")})
        return _response(row, donor["donorNumber"])


def _lock(conn: Connection, tenant_id: str, collection_id: str) -> dict:
    row = repo.find_collection(conn, tenant_id, collection_id, lock=True)
    if not row:
        raise not_found("Collection not found")
    return row


def _insert_unit(conn: Connection, ctx: core.Ctx, collection: dict, prefix: str) -> dict:
    """The unit number and QR token are unique; a collision is retried once with fresh
    values, under a savepoint because a failed INSERT would otherwise poison the
    surrounding transaction."""
    for _ in range(2):
        number = repo.next_unit_number(conn, ctx.tenant_id, prefix)
        savepoint = conn.begin_nested()
        try:
            unit = repo.insert_unit(conn, {
                "tenantId": ctx.tenant_id,
                "unitNumber": number,
                "qrToken": core.new_qr_token(),
                "collectionId": collection["id"],
                **{key: collection[key] for key in
                   ("donorId", "bloodBankId", "bloodGroup", "volumeMl", "collectedAt")},
                "status": "COLLECTED",
                "createdByUserId": ctx.user_id,
                "updatedByUserId": ctx.user_id,
            })
        except IntegrityError as error:
            savepoint.rollback()
            if not db.is_unique_violation(error):
                raise
            continue
        savepoint.commit()
        return unit
    raise ApiError(409, "A unit number or QR token collision occurred; please retry.")


def complete(engine: Engine, ctx: core.Ctx, collection_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        collection = _lock(conn, tenant, collection_id)
        if collection["status"] != "IN_PROGRESS":
            raise ApiError(409, f"Collection is already {collection['status'].lower()}")

        evaluation = eligibility.evaluate_for_collection(
            conn, tenant, donor_id=collection["donorId"], bank_id=collection["bloodBankId"],
            donation_type=collection["donationType"],
            assessment_id=collection["assessmentId"], allow_consumed_by=collection["id"],
            lock_donor=True)
        if not evaluation["result"]["allowed"]:
            raise _not_eligible(evaluation["result"])

        settings = core.get_settings(conn, tenant)
        unit = _insert_unit(conn, ctx, collection, settings["unitNumberPrefix"])
        core.record_event(
            conn, tenant, unit_id=unit["id"], event_type="COLLECTED", to_status="COLLECTED",
            ref_type="collection", ref_id=collection["id"],
            occurred_at=collection["collectedAt"],
            data={"collectionNumber": collection["collectionNumber"]},
            actor_user_id=ctx.user_id)
        core.record_event(conn, tenant, unit_id=unit["id"], event_type="QR_GENERATED",
                          actor_user_id=ctx.user_id)
        for test_type in settings["requiredUnitTestTypes"]:
            repo.insert_test(conn, {
                "tenantId": tenant, "unitId": unit["id"], "testType": test_type,
                "resultStatus": "PENDING"})

        saved = repo.update_collection(conn, collection,
                                       {"status": "COMPLETED", "updatedByUserId": ctx.user_id})
        eligibility.apply_completed_donation(conn, ctx, evaluation["donor"],
                                             saved["collectedAt"], evaluation["rule"])

        core.audit(conn, ctx, "CREATE", "blood_bank_unit", unit["id"], None, {
            "unitNumber": unit["unitNumber"], "collectionId": saved["id"],
            "bloodGroup": unit["bloodGroup"], "status": unit["status"]})
        core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_collection", saved["id"],
                   {"status": "IN_PROGRESS"}, {"status": "COMPLETED", "unitId": unit["id"]})
        return _response(saved, evaluation["donor"]["donorNumber"], unit)


def abort(engine: Engine, ctx: core.Ctx, collection_id: str, reason: str) -> dict:
    if not reason:
        raise http.bad_request("An abort reason is required")
    with engine.begin() as conn:
        collection = _lock(conn, ctx.tenant_id, collection_id)
        if collection["status"] != "IN_PROGRESS":
            raise ApiError(409, "Only a collection that is in progress can be aborted")
        saved = repo.update_collection(conn, collection, {
            "status": "ABORTED", "abortReason": reason, "updatedByUserId": ctx.user_id})

        # Releasing the assessment lets the donor be collected again on it.
        repo.release_assessment(conn, saved["id"], saved["assessmentId"], ctx.tenant_id)

        core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_collection", saved["id"],
                   {"status": "IN_PROGRESS"}, {"status": "ABORTED", "reason": reason})
        return _response(saved)
