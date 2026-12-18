"""Patient insurance links: CRUD, eligibility checks and the PM-JAY consent / e-KYC steps."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_gateway as gateway
from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import ApiError, bad_request
from app.core.insurance import attach, branch_scope, clean, find, iso, journal, load, plain
from app.modules.insurance_patient_links.repository import insurance_patient_links_repository as repo
from app.modules.insurance_patient_links.service import insurance_patient_links_pmjay_service as pmjay
from app.modules.insurance_patient_links.entity.insurance_patient_links_entity import (
    ENTITY, FROM_ROW, INSTANTS, MISSING, OTP_MAX_ATTEMPTS, OTP_TTL, RELATIONS, TABLE)

def _get(entity: dict, relation: str, key: str = "name"):
    related = entity.get(relation)
    return None if related is None else related[key]


def _response(entity: dict) -> dict:
    """toResponse, with Dates still as dates (the journal turns them into {})."""
    insurer = entity.get("insurer") or {}
    return {
        "id": entity["id"], **{name: entity[name] for name in FROM_ROW},
        "branchName": _get(entity, "branch"),
        "patientName": _get(entity, "patient", "fullName"),
        "patientNumber": _get(entity, "patient", "patientNumber"),
        "policyPlanName": _get(entity, "policy", "planName"),
        "insurerName": insurer.get("name"),
        "insurerIntegrationStatus": insurer.get("integrationStatus"),
        "insurerProviderTypeCode": (insurer.get("providerType") or {}).get("code"),
        "tpaName": _get(entity, "tpa"), "claimTypeName": _get(entity, "claimType"),
        "admissionNumber": _get(entity, "admission", "admissionNumber"),
    }


def _out(response: dict) -> dict:
    return {**response, **{name: iso(response[name]) for name in INSTANTS}}


def _strip(entity: dict) -> dict:
    # Never selected by the entity, so never journaled.
    for name in workflow.LINK_SECRETS:
        entity.pop(name, None)
    return entity


def _find(conn: Connection, user: User, row_id: str) -> dict:
    return _strip(find(conn, user, TABLE, row_id, MISSING, RELATIONS))


def _save(conn: Connection, user: User, row_id: str, values: dict) -> None:
    """Write what differs; updatedAt moves only when something does."""
    row = load(conn, TABLE, row_id, user.tenant_id)
    changed = {k: v for k, v in values.items() if row[k] != v}
    if changed:
        repo.update_changed(conn, row_id, user.tenant_id, changed)


def _save_and_journal(conn: Connection, request: Request, user: User, entity: dict, old: dict,
                      values: dict) -> dict:
    _save(conn, user, entity["id"], values)
    hydrated = _find(conn, user, entity["id"])
    journal(conn, request, user, "UPDATE", ENTITY, entity["id"], old, hydrated)
    return _out(_response(hydrated))


# --- reads -----------------------------------------------------------------

def list_links(engine: Engine, user: User, request: Request, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        branch_scope(conn, request, user, 't."branchId"', where, params)
        rows, meta, links = repo.paginate_links(conn, query, where, params)
        data = [_out(_response(attach(conn, load(conn, TABLE, row["id"]), RELATIONS)))
                for row in rows]
    return data, meta, links


def get_link(engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        return _out(_response(_find(conn, user, row_id)))


# --- create / update / delete ----------------------------------------------

def _load_patient(conn: Connection, tenant_id: str, patient_id: str) -> dict:
    row = repo.tenant_patient(conn, tenant_id, patient_id)
    if row is None:
        raise bad_request("Selected patient does not belong to the authenticated tenant.")
    return {k: plain(v) for k, v in row.items()}


def _in_branch(conn: Connection, table: str, row_id: str, tenant_id: str, branch_id: str,
               message: str) -> dict:
    row = load(conn, table, row_id, tenant_id)
    if row is None or row["branchId"] != branch_id:
        raise bad_request(message)
    return row


def _resolve(conn: Connection, user: User, dto_: dict, existing: dict | None) -> dict:
    """The checks create and update share, in their order; returns the columns to store."""
    tenant = user.tenant_id
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    patient_id = dto_["patientId"]
    if not repo.patient_in_tenant(conn, patient_id, tenant):
        raise bad_request("Selected patient does not belong to the authenticated tenant.")
    appointment_id = dto_.get("appointmentId")
    if appointment_id and not repo.appointment_matches(
            conn, appointment_id, tenant, branch_id, patient_id):
        raise bad_request("Selected appointment does not belong to this patient and branch.")
    policy = _in_branch(conn, "policies", dto_["policyId"], tenant, branch_id,
                        "Selected policy does not belong to this branch.")
    if dto_.get("tpaId"):
        _in_branch(conn, "insurance_tpas", dto_["tpaId"], tenant, branch_id,
                   "Selected TPA does not belong to this branch.")
    _in_branch(conn, "insurance_claim_types", dto_["claimTypeId"], tenant, branch_id,
               "Selected claim type does not belong to this branch.")

    exclude = None if existing is None else existing["id"]

    def assert_unused(column: str, value, what: str) -> None:
        if not value:
            return
        if repo.value_in_use(conn, tenant, column, value, exclude):
            raise bad_request(f"An insurance link already exists for this {what}.")

    assert_unused("appointmentId", appointment_id, "appointment")
    admission_id = workflow.admission_id(
        conn, dto_.get("admissionId"), tenant, branch_id, patient_id)
    assert_unused("admissionId", admission_id, "admission")

    insurer = load(conn, "insurance_providers", policy["insurerId"], tenant)
    snapshot = pmjay.snapshot(insurer, dto_, existing,
                              lambda: _load_patient(conn, tenant, patient_id))
    return {
        **snapshot, "branchId": branch_id, "patientId": patient_id,
        "appointmentId": appointment_id, "admissionId": admission_id, "policyId": policy["id"],
        "insurerId": policy["insurerId"], "policyNumberSnapshot": policy["policyNumber"],
        "tpaId": dto_.get("tpaId"), "claimTypeId": dto_["claimTypeId"],
        "memberId": dto_["memberId"].strip(), "cardReference": clean(dto_.get("cardReference")),
        "isActive": True if dto_.get("isActive") is None else dto_["isActive"],
    }


def create_link(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        columns = _resolve(conn, user, dto_, None)
        columns["verificationStatus"] = ("PENDING" if columns["pmjayBeneficiaryName"]
                                         else dto_.get("verificationStatus") or "PENDING")
        values = {"tenantId": user.tenant_id, **columns}
        row_id = repo.insert(conn, values)
        hydrated = _find(conn, user, row_id)
        journal(conn, request, user, "CREATE", ENTITY, row_id, None, hydrated)
        return _out(_response(hydrated))


def update_link(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        old = _response(entity)
        values = _resolve(conn, user, dto_, entity)
        identity_changed = (entity["memberId"] != values["memberId"]
                            or entity["patientId"] != values["patientId"]
                            or entity["insurerId"] != values["insurerId"])
        status = entity["verificationStatus"]
        if identity_changed:
            status = "PENDING"
            values.update(
                verificationRemarks=None, verifiedAt=None, kycStatus="NOT_STARTED",
                kycVerifiedAt=None, kycOtpHash=None, kycOtpExpiresAt=None, kycOtpAttempts=0,
                consentGiven=False, consentMode=None, consentCapturedAt=None,
                consentCapturedByUserId=None)
        # A PM-JAY link is only ever VERIFIED by the verification checks, never by the client.
        if not values["pmjayBeneficiaryName"] and dto_.get("verificationStatus"):
            status = dto_["verificationStatus"]
        values["verificationStatus"] = status
        # TypeORM: a relation that was loaded wins over its changed foreign key.
        for relation, (column, _, _) in RELATIONS.items():
            if entity.get(relation) is not None:
                values.pop(column, None)
        return _save_and_journal(conn, request, user, entity, old, values)


def delete_link(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        old = _response(_find(conn, user, row_id))
        repo.soft_delete(conn, old["id"], user.tenant_id)
        journal(conn, request, user, "DELETE", ENTITY, old["id"], old, None)
        return _out(old)


# --- eligibility -----------------------------------------------------------

def _empanelled(conn: Connection, entity: dict, today: str, any_tpa: bool) -> bool:
    return repo.is_empanelled(conn, entity, today, any_tpa)


def _verdict(reasons: list, success: str) -> dict:
    return {"verificationStatus": "REJECTED" if reasons else "VERIFIED",
            "verificationRemarks": " ".join(reasons) if reasons else success,
            "verifiedAt": datetime.now(UTC)}


def _policy_verdict(conn: Connection, entity: dict) -> dict:
    policy, reasons = entity["policy"], []
    if not policy["isActive"]:
        reasons.append("Policy is marked inactive.")
    # Local midnight against new Date('YYYY-MM-DD'), which is UTC midnight.
    today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).astimezone()
    start, end = (datetime.fromisoformat(policy[k]).replace(tzinfo=UTC)
                  for k in ("startDate", "endDate"))
    if today < start:
        reasons.append(f"Policy does not start until {policy['startDate']}.")
    elif today > end:
        reasons.append(f"Policy expired on {policy['endDate']}.")
    if not _empanelled(conn, entity, today.astimezone(UTC).date().isoformat(), any_tpa=False):
        reasons.append("This branch is not empanelled (Hospital-Insurance Mapping) with this"
                       " insurer/TPA.")
    return _verdict(reasons, "Eligibility verified: policy active and hospital in-network.")


def _pmjay_verdict(conn: Connection, entity: dict, use_bis: bool) -> dict:
    reasons, today = [], pmjay.utc_today()
    kyc_done = entity["kycStatus"] == "VERIFIED"
    if not entity["pmjayBeneficiaryName"]:
        reasons.append("No PM-JAY beneficiary is attached. Search the BIS and re-link the member.")
    else:
        if entity["pmjayValidTill"] and entity["pmjayValidTill"] < today:
            reasons.append(f"PM-JAY card validity ended on {entity['pmjayValidTill']}.")
        if entity["pmjayCardStatus"] == "PENDING_EKYC" and not kyc_done:
            reasons.append("The card is pending e-KYC. Complete Aadhaar e-KYC before"
                           " verification.")
        if not entity["consentGiven"]:
            reasons.append("Patient consent to share data with PM-JAY is not recorded.")
    if not _empanelled(conn, entity, today, any_tpa=True):
        reasons.append("This branch is not empanelled (Hospital-Insurance Mapping) for Ayushman"
                       " Bharat (PM-JAY).")
    reference = ""
    if use_bis and not reasons:
        result = gateway.pmjay_search(
            conn, entity["tenantId"], entity["branchId"],
            {"searchType": "PMJAY_ID", "searchValue": entity["memberId"],
             "state": entity["pmjayState"]})
        current = next((b for b in result["beneficiaries"]
                        if b["pmjayId"] == entity["memberId"]), None)
        if not result["found"] or current is None:
            reasons.append("The PMJAY ID could not be resolved in the BIS.")
        elif current["cardStatus"] == "PENDING_EKYC" and not kyc_done:
            reasons.append("BIS reports the card as pending e-KYC.")
        reference = f" (BIS checked {iso(result['checkedAt'])})"
    return _verdict(reasons, "PM-JAY eligibility verified: card valid, consent recorded, hospital"
                             f" empanelled{reference}.")


def _integration_verdict(conn: Connection, entity: dict) -> dict:
    tpa, insurer = entity["tpa"], entity["insurer"]
    if tpa and (tpa["code"] == "VIDAL" or "vidal" in tpa["name"].lower()):
        result = gateway.vings(
            conn, entity["tenantId"], entity["branchId"], "eligibility",
            {"memberId": entity["memberId"], "policyNumber": entity["policyNumberSnapshot"],
             "patientName": (entity["patient"] or {}).get("fullName"),
             "insurerName": (insurer or {}).get("name")})
        return {
            "verificationStatus": "VERIFIED" if result["eligible"] else "REJECTED",
            "verificationRemarks": f"[VINGS ({result['mode']})]: {result['remarks']}"
                                   f" (ref: {result['referenceNumber']})",
            "verifiedAt": result["checkedAt"],
        }
    if insurer["integrationStatus"] != "MOCK_INTEGRATION":
        raise bad_request(f"{insurer['name']} does not have an active direct integration. Use"
                          " manual eligibility verification instead.")
    result = gateway.mock_insurer_eligibility(
        entity["memberId"], entity["policyNumberSnapshot"], insurer["name"],
        None if tpa is None else tpa["name"])
    return {"verificationStatus": "VERIFIED" if result["eligible"] else "REJECTED",
            "verificationRemarks": f"{result['remarks']} (ref: {result['externalReference']})",
            "verifiedAt": result["checkedAt"]}


def verify(engine: Engine, user: User, request: Request, row_id: str, auto: bool) -> dict:
    """verifyEligibility (local rules) or, with `auto`, the insurer's integration."""
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        old = _response(entity)
        if pmjay.is_pmjay(entity["insurer"]):
            values = _pmjay_verdict(conn, entity, auto)
        elif not auto:
            values = _policy_verdict(conn, entity)
        else:
            values = _integration_verdict(conn, entity)
        return _save_and_journal(conn, request, user, entity, old, values)


# --- PM-JAY ----------------------------------------------------------------

def search_beneficiary(engine: Engine, user: User, dto_: dict) -> dict:
    with engine.connect() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        result = gateway.pmjay_search(
            conn, user.tenant_id, branch_id,
            {"searchType": dto_["searchType"], "searchValue": dto_["searchValue"],
             "state": dto_.get("state")})
    return {"mode": result["mode"], "found": result["found"],
            "beneficiaries": result["beneficiaries"], "remarks": result["remarks"],
            "checkedAt": iso(result["checkedAt"])}


def match_patient(engine: Engine, user: User, dto_: dict) -> dict:
    with engine.connect() as conn:
        patient = _load_patient(conn, user.tenant_id, dto_["patientId"])
    # An absent or list-shaped beneficiary passes validation and fails here, as in NestJS.
    return pmjay.match_patient(patient, dto_.get("beneficiary"))


def _pmjay_link(conn: Connection, user: User, row_id: str) -> dict:
    entity = _find(conn, user, row_id)
    if not pmjay.is_pmjay(entity["insurer"]) or not entity["pmjayBeneficiaryName"]:
        raise bad_request("This action applies only to a PM-JAY link that has a BIS beneficiary"
                          " attached.")
    return entity


def record_consent(engine: Engine, user: User, request: Request, row_id: str,
                   dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _pmjay_link(conn, user, row_id)
        if not dto_["accepted"]:
            raise bad_request("Consent must be accepted by the patient (or guardian) to proceed"
                              " with PM-JAY.")
        return _save_and_journal(
            conn, request, user, entity, _response(entity),
            {"consentGiven": True, "consentMode": dto_["mode"],
             "consentCapturedAt": datetime.now(UTC), "consentCapturedByUserId": user.id})


def _hash_otp(link_id: str, otp: str) -> str:
    return hashlib.sha256(f"{link_id}:{otp}".encode()).hexdigest()


def send_otp(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _pmjay_link(conn, user, row_id)
        if not entity["consentGiven"]:
            raise bad_request("Capture the patient's consent before starting Aadhaar e-KYC.")
        if entity["kycStatus"] == "VERIFIED":
            raise bad_request("e-KYC is already verified for this link.")
        config = gateway.pmjay_config(conn, entity["tenantId"], entity["branchId"])
        if config["mode"] != "SIMULATION":
            raise ApiError(503, "Aadhaar e-KYC gateway is not configured for this branch.")
        otp = str(100000 + secrets.randbelow(900000))
        expires = datetime.now(UTC) + OTP_TTL
        _save(conn, user, entity["id"], {
            "kycStatus": "OTP_SENT", "kycOtpHash": _hash_otp(entity["id"], otp),
            "kycOtpExpiresAt": expires, "kycOtpAttempts": 0})
        journal(conn, request, user, "UPDATE", ENTITY, entity["id"], None,
                {"id": entity["id"], "kycStatus": "OTP_SENT"})
    return {"kycStatus": "OTP_SENT", "expiresAt": iso(expires),
            "message": "[PM-JAY Simulation] OTP generated for the Aadhaar-linked mobile number."
                       " No SMS is sent in simulation mode.",
            "simulatedOtp": otp}


def verify_otp(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _pmjay_link(conn, user, row_id)
        secret = load(conn, TABLE, entity["id"], lock=True)
        if (entity["kycStatus"] != "OTP_SENT" or not secret["kycOtpHash"]
                or not secret["kycOtpExpiresAt"]):
            raise bad_request("No e-KYC OTP is pending. Request a new OTP.")
        if secret["kycOtpExpiresAt"] < datetime.now(UTC):
            raise bad_request("The OTP has expired. Request a new OTP.")
        if hmac.compare_digest(secret["kycOtpHash"],
                               _hash_otp(entity["id"], dto_["otp"].strip())):
            return _save_and_journal(
                conn, request, user, entity, _response(entity),
                {"kycStatus": "VERIFIED", "kycVerifiedAt": datetime.now(UTC),
                 "kycOtpHash": None, "kycOtpExpiresAt": None, "kycOtpAttempts": 0})
        attempts = (secret["kycOtpAttempts"] or 0) + 1
        values = {"kycOtpAttempts": attempts}
        if attempts >= OTP_MAX_ATTEMPTS:
            values.update(kycStatus="FAILED", kycOtpHash=None, kycOtpExpiresAt=None)
        _save(conn, user, entity["id"], values)
    # Raised outside the transaction so the attempt is counted.
    if attempts >= OTP_MAX_ATTEMPTS:
        raise bad_request("Too many incorrect OTP attempts. Request a new OTP.")
    raise bad_request(f"Incorrect OTP. {OTP_MAX_ATTEMPTS - attempts} attempt(s) left.")
