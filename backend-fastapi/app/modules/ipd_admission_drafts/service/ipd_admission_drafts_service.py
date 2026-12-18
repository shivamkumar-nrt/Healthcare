"""Autosaved New Admission forms. Port of ipd-admission-drafts.service.ts and
ipd-admit-from-visit.ts."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request, not_found
from app.core.secret_crypto import decrypt_secret, encrypt_secret
from app.modules.ipd_admission_drafts.repository import ipd_admission_drafts_repository as repo
from app.modules.ipd_admission_drafts.entity.ipd_admission_drafts_entity import (
    ADMITTABLE, MAX_PER_USER, NOT_FOUND, PREFILL_STEP, TTL)
from app.modules.ipd_beds.service import ipd_beds_allotment_service as allotment
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service.ipd_beds_common_service import conflict, iso, now



def delete_draft_for_admission(conn: Connection, user: User, draft_id: str) -> None:
    repo.delete_own(conn, user.tenant_id, user.id, draft_id)


def _summaries(conn: Connection, user: User, drafts: list[dict]) -> list[dict]:
    wanted = list({d["patientId"] for d in drafts if d["patientId"]})
    # Only patients linked to this tenant are named.
    patients = {p["id"]: p for p in repo.named_patients(conn, user.tenant_id, wanted)
                } if wanted else {}
    beds = allotment.load_bed_locations(
        conn, user.tenant_id, [d["bedId"] for d in drafts if d["bedId"]])
    out = []
    for draft in drafts:
        patient = patients.get(draft["patientId"])
        bed = beds.get(draft["bedId"])

        def field(key):
            value = (draft["data"] or {}).get(key)
            return value.strip() or None if isinstance(value, str) else None

        ward = bed and (bed["roomName"] if bed["wardName"] is None else bed["wardName"])
        out.append({
            "id": draft["id"], "branchId": draft["branchId"], "step": draft["step"],
            "patientId": draft["patientId"] if patient else None,
            "patientName": patient["fullName"] if patient else None,
            "patientUhid": patient["patientNumber"] if patient else None,
            "bedLabel": f"{ward} / {bed['bedNumber']}" if bed else None,
            "admissionType": field("admissionType"),
            "provisionalDiagnosis": field("provisionalDiagnosis"),
            "updatedAt": iso(draft["updatedAt"]), "expiresAt": iso(draft["expiresAt"]),
        })
    return out


def _detail(conn: Connection, user: User, draft: dict) -> dict:
    number = ""
    if draft["attendantIdNumberEncrypted"]:
        try:
            number = decrypt_secret(draft["attendantIdNumberEncrypted"])
        except ValueError:
            # A key rotation since the draft was saved: the desk re-enters it.
            number = ""
    state = draft["uiState"] or {}
    reached = state.get("reachedStep")
    return {
        **_summaries(conn, user, [draft])[0],
        "reachedStep": draft["step"] if reached is None else reached,
        "completedSteps": state.get("completedSteps") or [],
        "emergencySameAsAttendant": bool(state.get("emergencySameAsAttendant")),
        "data": {**(draft["data"] or {}), **({"attendantIdNumber": number} if number else {})},
    }


def _find_own(conn: Connection, user: User, draft_id: str) -> dict:
    draft = repo.find_own(conn, user.tenant_id, user.id, draft_id)
    if not draft:
        raise not_found(NOT_FOUND)
    return draft


def list_drafts(request: Request, user: User) -> list[dict]:
    with request.app.state.engine.begin() as conn:
        repo.delete_expired(conn, user.tenant_id, user.id)
        drafts = repo.list_own(conn, user.tenant_id, user.id, MAX_PER_USER)
        return _summaries(conn, user, drafts)


def get_draft(request: Request, user: User, draft_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return _detail(conn, user, _find_own(conn, user, draft_id))


def _values(dto: dict) -> dict:
    """apply()."""
    data = dict(dto["data"]) if isinstance(dto["data"], dict) else {}
    number = (data.pop("attendantIdNumber", None) or "").strip()
    data = {k: v for k, v in data.items() if v is not None}
    patient, bed = data.get("patientId"), data.get("bedId")
    return {
        "branchId": dto.get("branchId"), "step": int(dto["step"]),
        "uiState": {
            "reachedStep": int(max(dto["reachedStep"], dto["step"])),
            "completedSteps": sorted({int(s) for s in dto["completedSteps"]}),
            "emergencySameAsAttendant": dto["emergencySameAsAttendant"],
        },
        "data": data,
        "attendantIdNumberEncrypted": encrypt_secret(number) if number else None,
        "patientId": patient if is_uuid(patient) else None,
        "bedId": bed if is_uuid(bed) else None,
        "expiresAt": now() + TTL,
    }


def _make_room(conn: Connection, user: User) -> None:
    found = repo.own_ids(conn, user.tenant_id, user.id)
    for draft in found[MAX_PER_USER - 1:]:
        delete_draft_for_admission(conn, user, draft["id"])


def create_draft(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        if dto.get("branchId"):
            common.check_branch(conn, user, dto["branchId"])
        _make_room(conn, user)
        draft = repo.insert(conn, {"tenantId": user.tenant_id, "userId": user.id,
                                   **_values(dto)})
        return _detail(conn, user, draft)


def update_draft(request: Request, user: User, draft_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        if dto.get("branchId"):
            common.check_branch(conn, user, dto["branchId"])
        draft = _find_own(conn, user, draft_id)
        draft = repo.update(conn, draft, _values(dto))
        return _detail(conn, user, draft)


def remove_draft(request: Request, user: User, draft_id: str) -> None:
    with request.app.state.engine.begin() as conn:
        _find_own(conn, user, draft_id)
        delete_draft_for_admission(conn, user, draft_id)


def _clean(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _refusal(status: str) -> str | None:
    if status in ADMITTABLE:
        return None
    if status == "cancelled":
        return "That visit was cancelled, so there is nothing to admit from."
    if status == "no_show":
        return "The patient did not attend that visit."
    return "The patient has not been checked in for that visit yet."


def _from_visit(visit: dict, diagnosis: list, patient: dict) -> dict:
    written = [d for d in map(_clean, diagnosis) if d]
    candidate = {
        "appointmentId": visit["id"], "patientId": visit["patientId"],
        "doctorId": visit["doctorId"], "departmentId": _clean(visit["departmentId"]),
        "admissionType": "Planned",
        "provisionalDiagnosis": ", ".join(written) if written else _clean(visit["reason"]),
        "chiefComplaints": _clean(visit["reason"]),
        **{k: _clean(patient.get(k)) for k in ("emergencyContact", "emergencyPhone",
                                                "relationship", "insuranceProvider",
                                                "policyNumber")},
    }
    return {k: v for k, v in candidate.items() if v}


def start_from_appointment(request: Request, user: User, appointment_id: str) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        visit = repo.find_appointment(conn, user.tenant_id, appointment_id)
        if not visit:
            raise not_found("Visit not found")
        common.check_branch(conn, user, visit["branchId"])
        if _refusal(visit["status"]):
            raise bad_request(_refusal(visit["status"]))
        active = repo.active_admission(conn, user.tenant_id, visit["patientId"])
        if active:
            raise conflict(f"This patient is already admitted as {active['admissionNumber']}.")
        prescription = repo.latest_prescription(conn, user.tenant_id, visit["id"])
        patient = repo.find_patient(conn, visit["patientId"])
    data = _from_visit(visit, (prescription or {}).get("diagnosis") or [], patient or {})

    with engine.begin() as conn:
        draft = repo.draft_for_appointment(conn, user.tenant_id, user.id, visit["id"])
        if not draft:
            _make_room(conn, user)
        old = draft or {}
        values = {
            "branchId": visit["branchId"],
            # Anything the desk has already typed is newer than the clinic's copy.
            "data": {**data, **(old.get("data") or {})},
            "step": old.get("step") or PREFILL_STEP,
            "uiState": old.get("uiState") if old else {
                "reachedStep": PREFILL_STEP, "completedSteps": [],
                "emergencySameAsAttendant": False},
            "patientId": visit["patientId"],
            "expiresAt": now() + TTL,
        }
        if draft:
            draft = repo.update(conn, draft, values)
        else:
            draft = repo.insert(conn, {"tenantId": user.tenant_id, "userId": user.id,
                                       **values})
        return _detail(conn, user, draft)
