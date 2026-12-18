"""Port of blood-bank-donors.service.ts."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, eligibility, http
from app.core.blood_bank.utils import apply_defined, is_valid_date_only, today_utc
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.blood_bank_eligibility.service.blood_bank_eligibility_service import response as assessment_response
from app.modules.blood_bank_screenings.service.blood_bank_screenings_service import response as screening_response

TABLE, ENTITY = "blood_bank_donors", "blood_bank_donor"
CONFIG = http.page_config(
    sortable=("donorNumber", "fullName", "bloodGroup", "lastDonationDate", "nextEligibleDate",
              "totalDonations", "createdAt"),
    searchable=("donorNumber", "fullName", "contactNumber"),
    filterable={"bloodGroup": ("$eq", "$in"), "status": ("$eq",),
                "eligibilityStatus": ("$eq", "$in"),
                "nextEligibleDate": ("$gte", "$lte", "$btw"),
                "lastDonationDate": ("$gte", "$lte", "$btw")},
    default_sort=(("createdAt", "DESC"),), default_limit=25)
HISTORY_LIMIT = 100
UPDATABLE = ("fullName", "dateOfBirth", "gender", "bloodGroup", "contactNumber", "address",
             "notes")
NOT_ELIGIBLE_MESSAGE = "Donor is currently not eligible for donation."
_FIELDS = ("id", "donorNumber", "patientId", "fullName", "dateOfBirth", "gender",
           "contactNumber", "address", "bloodGroup", "status", "eligibilityStatus",
           "deferredUntil", "deferralReason", "lastDonationDate", "nextEligibleDate",
           "totalDonations", "notes")


def response(donor: dict) -> dict:
    return {**{k: donor[k] for k in _FIELDS},
            "createdAt": db.iso(donor["createdAt"]), "updatedAt": db.iso(donor["updatedAt"])}


def assert_valid_date_of_birth(value: str | None) -> None:
    """A real calendar date strictly in the past."""
    if value is None or not is_valid_date_only(value):
        raise http.bad_request("dateOfBirth is not a valid date")
    if value >= today_utc():
        raise http.bad_request("dateOfBirth must be in the past")
    if value < "1900-01-01":
        raise http.bad_request("dateOfBirth is not plausible")


def _find(conn, tenant_id: str, donor_id: str, lock: bool = False) -> dict:
    donor = db.find_one(conn, TABLE, tenant_id, lock=lock, id=donor_id)
    if not donor:
        raise not_found("Donor not found")
    return donor


def list_donors(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response)


def get(engine: Engine, tenant_id: str, donor_id: str) -> dict:
    with engine.connect() as conn:
        return response(_find(conn, tenant_id, donor_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    assert_valid_date_of_birth(dto["dateOfBirth"])
    with engine.begin() as conn:
        tenant = ctx.tenant_id
        patient_id = dto.get("patientId")
        if patient_id:
            core.assert_patient_in_tenant(conn, tenant, patient_id)
            if db.find_one(conn, TABLE, tenant, patientId=patient_id):
                raise ApiError(409, "This patient is already registered as a donor")
        number = codes.next_number(conn, tenant, "DONOR", "DNR", yearly=False)
        with db.unique_conflict("Donor number already exists; retry the request"):
            saved = db.insert(conn, TABLE, {
                "tenantId": tenant, "donorNumber": number, "patientId": patient_id,
                **{k: dto.get(k) for k in UPDATABLE},
                "status": "ACTIVE", "eligibilityStatus": "PENDING_REVIEW", "totalDonations": 0,
                "createdByUserId": ctx.user_id, "updatedByUserId": ctx.user_id,
            })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None,
                   {k: saved[k] for k in ("donorNumber", "patientId", "bloodGroup", "status")})
        return response(saved)


def update(engine: Engine, ctx: core.Ctx, donor_id: str, dto: dict) -> dict:
    if "dateOfBirth" in dto:
        assert_valid_date_of_birth(dto["dateOfBirth"])
    with engine.begin() as conn:
        tenant = ctx.tenant_id
        donor = _find(conn, tenant, donor_id, lock=True)
        # Collected units carry the group they were typed with.
        if "bloodGroup" in dto and dto["bloodGroup"] != donor["bloodGroup"]:
            if db.count(conn, "blood_bank_collections", tenant, donorId=donor_id):
                raise ApiError(409, "Blood group cannot be changed once the donor has collections")
        saved = db.update(conn, TABLE, donor,
                          {**apply_defined(dto, UPDATABLE), "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, donor_id,
                   {"bloodGroup": donor["bloodGroup"], "status": donor["status"]},
                   {"bloodGroup": saved["bloodGroup"], "status": saved["status"],
                    "changedFields": [f for f in UPDATABLE if f in dto]})
        return response(saved)


def set_status(engine: Engine, ctx: core.Ctx, donor_id: str, status: str) -> dict:
    with engine.begin() as conn:
        donor = _find(conn, ctx.tenant_id, donor_id, lock=True)
        saved = db.update(conn, TABLE, donor,
                          {"status": status, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, donor_id, {"status": donor["status"]},
                   {"status": status})
        return response(saved)


def remove(engine: Engine, ctx: core.Ctx, donor_id: str) -> None:
    with engine.begin() as conn:
        tenant = ctx.tenant_id
        donor = _find(conn, tenant, donor_id, lock=True)
        if db.count(conn, "blood_bank_collections", tenant, donorId=donor_id,
                    status="IN_PROGRESS"):
            raise ApiError(409, "Donor has a collection in progress and cannot be deleted")
        db.soft_delete(conn, TABLE, tenant, donor_id)
        core.audit(conn, ctx, "DELETE", ENTITY, donor_id,
                   {k: donor[k] for k in ("donorNumber", "status", "totalDonations")}, None)


def _collection_entry(c: dict) -> dict:
    return {**{k: c[k] for k in ("id", "collectionNumber", "bloodBankId", "status", "volumeMl",
                                 "donationType")},
            "collectedAt": db.iso(c["collectedAt"])}


def _donation_entry(c: dict, unit: dict | None) -> dict:
    return {
        "collectionId": c["id"],
        **{k: c[k] for k in ("collectionNumber", "bloodBankId", "volumeMl", "donationType")},
        "collectedAt": db.iso(c["collectedAt"]),
        "unitId": unit["id"] if unit else None,
        "unitNumber": unit["unitNumber"] if unit else None,
        "unitStatus": unit["status"] if unit else None,
    }


def _unit_entry(u: dict) -> dict:
    return {**{k: u[k] for k in ("id", "unitNumber", "collectionId", "bloodBankId",
                                 "bloodGroup", "status")},
            "collectedAt": db.iso(u["collectedAt"])}


def _test_entry(t: dict) -> dict:
    return {**{k: t[k] for k in ("id", "unitId", "testType", "resultStatus", "result")},
            "performedAt": db.iso(t["performedAt"]), "verifiedAt": db.iso(t["verifiedAt"])}


def _activity_entry(e: dict) -> dict:
    return {**{k: e[k] for k in ("id", "unitId", "componentId", "eventType", "fromStatus",
                                 "toStatus")},
            "occurredAt": db.iso(e["occurredAt"])}


def history(engine: Engine, tenant_id: str, donor_id: str) -> dict:
    """Every section is a bounded "latest N" list."""
    with engine.connect() as conn:
        donor = _find(conn, tenant_id, donor_id)

        def latest(table: str, order: str, **equals) -> list[dict]:
            return db.find(conn, table, tenant_id, order=f'"{order}" DESC',
                           limit=HISTORY_LIMIT, **equals)

        collections = latest("blood_bank_collections", "collectedAt", donorId=donor_id)
        units = latest("blood_bank_units", "collectedAt", donorId=donor_id)
        assessments = latest("blood_bank_donor_assessments", "assessedAt", donorId=donor_id)
        screenings = latest("blood_bank_donor_screenings", "screenedAt", donorId=donor_id)
        unit_ids = [u["id"] for u in units]
        tests = latest("blood_bank_tests", "createdAt", unitId=unit_ids)
        events = latest("blood_bank_unit_events", "occurredAt", unitId=unit_ids)

    by_collection = {u["collectionId"]: u for u in units}
    completed = [c for c in collections if c["status"] == "COMPLETED"]
    number = donor["donorNumber"]
    return {
        "donorId": donor["id"],
        "donorNumber": number,
        "donationCount": donor["totalDonations"],
        "previousDonationDates": list(dict.fromkeys(
            today_utc(c["collectedAt"]) for c in completed)),
        "donations": [_donation_entry(c, by_collection.get(c["id"])) for c in completed],
        "eligibilityHistory": [assessment_response(a, number) for a in assessments],
        "screeningHistory": [screening_response(s) for s in screenings],
        "deferralHistory": [
            assessment_response(a, number) for a in assessments
            if a["status"] in ("TEMPORARILY_DEFERRED", "PERMANENTLY_DEFERRED")],
        "collections": [_collection_entry(c) for c in collections],
        "unitsGenerated": [_unit_entry(u) for u in units],
        "testingHistory": [_test_entry(t) for t in tests],
        "relatedActivity": [_activity_entry(e) for e in events],
        "limitPerSection": HISTORY_LIMIT,
    }


def check_eligibility(engine: Engine, ctx: core.Ctx, donor_id: str, query: dict) -> dict:
    """The route checks donor.read; eligibility.read is needed too, because this view
    exposes the eligibility decision data."""
    tenant, bank_id = ctx.tenant_id, query["bloodBankId"]
    with engine.connect() as conn:
        if not core.has_permission(conn, ctx.user_id, ctx.user_type, tenant,
                                   "tenant:blood_bank.eligibility:read"):
            raise forbidden("Eligibility check requires the eligibility read permission")
        donor = _find(conn, tenant, donor_id)
        core.assert_blood_bank(conn, tenant, bank_id)
        donation_type = query.get("donationType")
        if donation_type:
            core.require_master(conn, tenant, "DONATION_TYPE", donation_type)
        outcome = eligibility.evaluate_for_assessment(
            conn, tenant, donor, bank_id=bank_id, donation_type=donation_type)
        pending = db.scalar(
            conn, 'SELECT count(*) FROM blood_bank_donor_screenings WHERE "tenantId" = :tenant'
                  ' AND "donorId" = :donor AND "deletedAt" IS NULL AND ("resultStatus" = \'PENDING\''
                  ' OR ("resultStatus" IN (\'ACCEPTABLE\', \'REACTIVE\', \'REJECTED\')'
                  ' AND "verifiedAt" IS NULL))', tenant=tenant, donor=donor_id)

    result, rule = outcome["result"], outcome["rule"]
    status, until = donor["eligibilityStatus"], donor["deferredUntil"]
    active = None
    if status == "PERMANENTLY_DEFERRED":
        active = {"type": status, "deferredUntil": None, "reason": donor["deferralReason"]}
    elif status == "TEMPORARILY_DEFERRED" and (until is None or until > today_utc()):
        active = {"type": status, "deferredUntil": until, "reason": donor["deferralReason"]}
    return {
        "donorId": donor["id"],
        "donorNumber": donor["donorNumber"],
        "bloodBankId": bank_id,
        "donationType": donation_type,
        "lastDonationDate": donor["lastDonationDate"],
        "totalDonations": donor["totalDonations"],
        "rule": {k: rule[k] for k in ("id", "name", "intervalValue", "intervalUnit")}
                if rule else None,
        "nextEligibleDate": result["nextEligibleDate"]
                            if result["nextEligibleDate"] is not None
                            else donor["nextEligibleDate"],
        "remainingDays": result["remainingDays"],
        "eligibilityStatus": status,
        "activeDeferral": active,
        "pendingScreeningCount": pending,
        "allowed": result["allowed"],
        "message": None if result["allowed"] else NOT_ELIGIBLE_MESSAGE,
        "blockingCodes": result["blockingCodes"],
        "checks": result["checks"],
    }
