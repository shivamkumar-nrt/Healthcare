"""Port of blood-bank-assessments.service.ts (the decision itself is core.blood_bank.eligibility)."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db, eligibility, http
from app.core.blood_bank.utils import is_valid_date_only, today_utc
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_eligibility.repository import blood_bank_eligibility_repository as repo
from app.modules.blood_bank_eligibility.entity.blood_bank_eligibility_entity import CONFIG, TABLE

def response(assessment: dict, donor_number: str | None = None) -> dict:
    return {
        **{k: assessment[k] for k in ("id", "donorId", "bloodBankId", "assessedByUserId",
                                      "status", "deferredUntil", "reason", "notes",
                                      "consumedByCollectionId")},
        "donorNumber": donor_number,
        "assessedAt": db.iso(assessment["assessedAt"]),
        "screeningIds": assessment["screeningIds"] or [],
        "intervalCheck": assessment["intervalCheck"] or {},
    }


def _donor_numbers(conn, tenant_id: str, donor_ids: list[str]) -> dict:
    if not donor_ids:
        return {}
    donors = repo.find_donors(conn, tenant_id, list(set(donor_ids)))
    return {d["id"]: d["donorNumber"] for d in donors}


def list_assessments(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        data, meta, links = http.list_page(conn, request, CONFIG, TABLE, tenant_id)
        numbers = _donor_numbers(conn, tenant_id, [a["donorId"] for a in data])
    return [response(a, numbers.get(a["donorId"])) for a in data], meta, links


def get(engine: Engine, tenant_id: str, assessment_id: str) -> dict:
    with engine.connect() as conn:
        found = repo.find_assessment(conn, tenant_id, assessment_id)
        if not found:
            raise not_found("Assessment not found")
        numbers = _donor_numbers(conn, tenant_id, [found["donorId"]])
        return response(found, numbers.get(found["donorId"]))


def _validate_status_fields(status: str, reason: str | None, deferred_until: str | None) -> None:
    """Reason and date rules per decision; the clinical text itself is not judged."""
    if status == "TEMPORARILY_DEFERRED":
        if not reason:
            raise http.bad_request("A reason is required for a temporary deferral")
        if not deferred_until:
            raise http.bad_request("deferredUntil is required for a temporary deferral")
        if not is_valid_date_only(deferred_until):
            raise http.bad_request("deferredUntil is not a valid date")
        if deferred_until <= today_utc():
            raise http.bad_request("deferredUntil must be a future date")
        return
    if deferred_until:
        raise http.bad_request("deferredUntil applies only to a temporary deferral")
    if status == "PERMANENTLY_DEFERRED" and not reason:
        raise http.bad_request("A reason is required for a permanent deferral")


def _donor_changes(status: str, reason: str | None, deferred_until: str | None,
                   result: dict) -> dict:
    interval = result["nextEligibleDate"]
    if status == "TEMPORARILY_DEFERRED" and deferred_until:
        until, why = deferred_until, reason
        next_date = interval if interval and interval > deferred_until else deferred_until
    elif status == "PERMANENTLY_DEFERRED":
        until, why, next_date = None, reason, None
    else:
        until, why, next_date = None, None, interval
    return {"eligibilityStatus": status, "deferredUntil": until, "deferralReason": why,
            "nextEligibleDate": next_date}


def _donor_snapshot(donor: dict) -> dict:
    return {k: donor[k] for k in ("eligibilityStatus", "deferredUntil", "nextEligibleDate")}


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    status = dto["status"]
    reason = dto.get("reason") or None
    deferred_until = dto.get("deferredUntil")
    _validate_status_fields(status, reason, deferred_until)

    with engine.begin() as conn:
        tenant, bank_id = ctx.tenant_id, dto["bloodBankId"]
        donor = repo.find_donor_locked(conn, tenant, dto["donorId"])
        if not donor:
            raise not_found("Donor not found")
        core.assert_blood_bank(conn, tenant, bank_id, require_active=True)
        donation_type = dto.get("donationType")
        if donation_type:
            core.require_master(conn, tenant, "DONATION_TYPE", donation_type)

        # A permanent deferral can only be reversed outside this endpoint.
        if donor["eligibilityStatus"] == "PERMANENTLY_DEFERRED" \
                and status != "PERMANENTLY_DEFERRED":
            raise ApiError(409, "Donor is permanently deferred; the deferral cannot be changed"
                                " by a new assessment")

        screening_ids = dto.get("screeningIds") or []
        outcome = eligibility.evaluate_for_assessment(
            conn, tenant, donor, bank_id=bank_id, donation_type=donation_type,
            screening_ids=screening_ids)
        result, rule, screenings = outcome["result"], outcome["rule"], outcome["screenings"]
        if screening_ids and len(screenings) != len(screening_ids):
            raise http.bad_request("One or more screenings were not found for this donor")
        if status == "ELIGIBLE" and not result["allowed"]:
            failed = " ".join(c["message"] for c in result["checks"] if not c["passed"])
            raise ApiError(409, f"Donor cannot be marked eligible: {failed}")

        evaluated_at = db.now()
        saved = repo.insert_assessment(conn, {
            "tenantId": tenant, "donorId": donor["id"], "bloodBankId": bank_id,
            "assessedAt": evaluated_at, "assessedByUserId": ctx.user_id, "status": status,
            "deferredUntil": deferred_until if status == "TEMPORARILY_DEFERRED" else None,
            "reason": reason, "notes": dto.get("notes") or None,
            "screeningIds": [s["id"] for s in screenings],
            "intervalCheck": {
                "ruleId": rule["id"] if rule else None,
                "intervalValue": rule["intervalValue"] if rule else None,
                "intervalUnit": rule["intervalUnit"] if rule else None,
                "donationType": donation_type,
                **{k: result[k] for k in ("lastDonationDate", "nextEligibleDate",
                                          "remainingDays", "allowed", "blockingCodes",
                                          "checks")},
                "evaluatedAt": db.iso(evaluated_at),
            },
            "consumedByCollectionId": None,
        })

        updated = repo.update_donor(conn, donor, {
            **_donor_changes(status, reason, deferred_until, result),
            "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "CREATE", "blood_bank_donor_assessment", saved["id"], None, {
            "donorId": donor["id"], "bloodBankId": bank_id, "status": status,
            "deferredUntil": saved["deferredUntil"], "screeningIds": saved["screeningIds"]})
        core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_donor", donor["id"],
                   _donor_snapshot(donor), _donor_snapshot(updated))
        return response(saved, donor["donorNumber"])
