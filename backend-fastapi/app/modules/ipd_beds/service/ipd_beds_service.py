"""IPD bed board and ward moves. Port of ipd-beds.service.ts."""

from datetime import date

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.modules.ipd_beds.repository import ipd_beds_repository as repository
from app.modules.ipd_beds.service import ipd_beds_allotment_service as allotment
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.entity.ipd_beds_entity import ALLOWED_FROM as _ALLOWED_FROM
from app.modules.ipd_beds.entity.ipd_beds_entity import BED_SCOPE
from app.modules.ipd_beds.entity.ipd_beds_entity import KEYS as _KEYS
from app.modules.ipd_beds.entity.ipd_beds_entity import MAX_BEDS  # noqa: F401
from app.modules.ipd_beds.entity.ipd_beds_entity import SUMMARY as _SUMMARY
from app.modules.ipd_beds.service.ipd_beds_common_service import conflict, iso, now, trimmed


def _find_beds(conn: Connection, request: Request, user: User, branch_id=None, building_id=None,
               ward_id=None, status=None, bed_id=None) -> list[dict]:
    where = list(BED_SCOPE)
    params = {"tenant": user.tenant_id}
    common.branch_condition(conn, request, user, 'b."branchId"', where, params, branch_id)
    for value, column, name in ((bed_id, "b.id", "bed"), (building_id, "bl.id", "building"),
                                (ward_id, "w.id", "ward"), (status, "b.status", "status")):
        if value:
            where.append(f"{column} = :{name}")
            params[name] = value
    return repository.find_beds(conn, where, params)


def _responses(conn: Connection, beds: list[dict]) -> list[dict]:
    if not beds:
        return []
    counts = {r["roomId"]: r["count"] for r in repository.room_bed_counts(
        conn, list({b["roomId"] for b in beds}))}
    reserved = list({b["reservedForPatientId"] for b in beds if b["reservedForPatientId"]})
    names = ({r["id"]: r["fullName"] for r in repository.patient_full_names(conn, reserved)}
             if reserved else {})
    out = []
    for bed in beds:
        place = allotment.location(bed)
        out.append({
            "id": bed["id"], "branchId": bed["branchId"], "bedNumber": bed["bedNumber"],
            "category": bed["category"], "features": bed["features"] or [],
            "status": bed["status"], "statusNote": bed["statusNote"],
            "statusChangedAt": iso(bed["statusChangedAt"]), "roomId": bed["roomId"],
            "roomName": place["roomName"], "roomType": place["roomType"],
            "roomBedCount": counts.get(bed["roomId"], 1), "wardId": place["wardId"],
            "wardName": place["wardName"] or "", "wardType": place["wardType"],
            "ratePerDay": place["ratePerDay"], "floorId": place["floorId"],
            "floorName": place["floorName"] or "", "floorNumber": place["floorNumber"] or 0,
            "buildingId": place["buildingId"], "buildingName": place["buildingName"] or "",
            "currentAdmissionId": bed["currentAdmissionId"],
            "reservedForPatientId": bed["reservedForPatientId"],
            "reservedForPatientName": names.get(bed["reservedForPatientId"]),
        })
    return out


def list_beds(request: Request, user: User, query: dict) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        return _responses(conn, _find_beds(
            conn, request, user, query.get("branchId"), query.get("buildingId"),
            query.get("wardId"), query.get("status")))


def age_in_years(born: date | None) -> int | None:
    if not born:
        return None
    today = date.today()
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def doctor_name(first: str | None, last: str | None) -> str:
    name = f"{first or ''} {last or ''}".strip()
    if not name:
        return "Doctor"
    lowered = name.lower()
    titled = lowered.startswith("dr") and (
        lowered[2:3].isspace() or (lowered[2:3] == "." and lowered[3:4].isspace()))
    return name if titled else f"Dr. {name}"


def _occupants(conn: Connection, tenant_id: str, admission_ids: list) -> dict:
    if not admission_ids:
        return {}
    admissions = repository.active_admissions_by_ids(conn, tenant_id, admission_ids)
    patients = {p["id"]: p for p in repository.occupant_patients(
        conn, [a["patientId"] for a in admissions])}
    doctors = {p["userId"]: doctor_name(p["firstName"], p["lastName"])
               for p in repository.profile_names(conn, [a["doctorId"] for a in admissions])}
    isolation = allotment.load_active_isolation(conn, tenant_id, [a["id"] for a in admissions])
    found = {}
    for admission in admissions:
        patient = patients.get(admission["patientId"]) or {}
        expected = admission["expectedDischarge"]
        found[admission["id"]] = {
            "admissionId": admission["id"], "admissionNumber": admission["admissionNumber"],
            "patientId": admission["patientId"],
            "patientName": patient.get("fullName") or "Patient",
            "patientUhid": patient.get("patientNumber"), "patientGender": patient.get("gender"),
            "patientAge": age_in_years(patient.get("dateOfBirth")),
            "doctorName": doctors.get(admission["doctorId"], "Doctor"),
            "provisionalDiagnosis": admission["provisionalDiagnosis"],
            "admittedOn": iso(admission["admittedOn"]),
            "expectedDischarge": expected.isoformat() if expected else None,
            "isMlc": admission["isMlc"], "isolation": isolation.get(admission["id"], []),
        }
    return found


def bed_board(request: Request, user: User, query: dict) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        beds = _find_beds(conn, request, user, query.get("branchId"), query.get("buildingId"))
        responses = _responses(conn, beds)
        occupants = _occupants(conn, user.tenant_id, [
            b["currentAdmissionId"] for b in beds if b["currentAdmissionId"]])
    return [{**bed, "occupant": occupants.get(bed["currentAdmissionId"])
             if bed["status"] == "Occupied" and bed["currentAdmissionId"] else None}
            for bed in responses]


def occupancy_summary(request: Request, user: User, branch_id) -> dict:
    with request.app.state.engine.connect() as conn:
        beds = _find_beds(conn, request, user, branch_id)
    wards: dict = {}
    totals = dict.fromkeys(_KEYS, 0)
    for bed in beds:
        place = allotment.location(bed)
        ward = wards.get(place["wardId"])
        if not ward:
            ward = wards[place["wardId"]] = {
                "wardId": place["wardId"], "wardName": place["wardName"] or "",
                "wardType": place["wardType"], "buildingName": place["buildingName"] or "",
                "floorName": place["floorName"] or "", "ratePerDay": place["ratePerDay"],
                "total": 0, **dict.fromkeys(_KEYS, 0)}
        key = _SUMMARY.get(bed["status"], "vacant")
        ward["total"] += 1
        ward[key] += 1
        totals[key] += 1
    in_service = len(beds) - totals["outOfService"]
    return {"totalBeds": len(beds), **totals,
            "occupancyRate": int(totals["occupied"] / in_service * 100 + 0.5) if in_service else 0,
            "wards": list(wards.values())}


def _locked(conn: Connection, user: User, bed_id: str) -> dict:
    bed = allotment.lock_bed(conn, user.tenant_id, bed_id)
    if not bed:
        raise not_found("Bed not found")
    common.check_branch(conn, user, bed["branchId"])
    return bed


def _get_bed(request: Request, user: User, bed_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        beds = _find_beds(conn, request, user, bed_id=bed_id)
        if not beds:
            raise not_found("Bed not found")
        return _responses(conn, beds[:1])[0]


def reserve_bed(request: Request, user: User, bed_id: str, dto: dict) -> dict:
    patient = dto["patientId"]
    with request.app.state.engine.begin() as conn:
        bed = _locked(conn, user, bed_id)
        if not bed["isActive"]:
            raise conflict("Bed is inactive")
        if bed["status"] != "Vacant":
            raise conflict(f"Only a vacant bed can be reserved; this one is {bed['status']}")
        params = {"t": user.tenant_id, "p": patient}
        if not repository.patient_link(conn, **params):
            raise not_found("Patient not found")
        if repository.active_admission_of(conn, **params):
            raise conflict("Patient is already admitted")
        held = repository.reserved_bed_of(conn, **params)
        if held:
            raise conflict(f"Patient already has bed {held['bedNumber']} reserved")
        repository.update(conn, "hospital_beds", bed, {
            "status": "Reserved", "reservedForPatientId": patient, "reservedByUserId": user.id,
            "statusNote": trimmed(dto.get("note")), "statusChangedAt": now()})
        common.audit(conn, request, user, "STATUS_CHANGE", "hospital_bed", bed["id"],
                     old={"status": "Vacant"},
                     new={"event": "reserve", "status": "Reserved", "patientId": patient})
    return _get_bed(request, user, bed_id)


def cancel_reservation(request: Request, user: User, bed_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        bed = _locked(conn, user, bed_id)
        if bed["status"] != "Reserved":
            raise conflict("Bed is not reserved")
        repository.update(conn, "hospital_beds", bed, {
            "status": "Vacant", "reservedForPatientId": None, "reservedByUserId": None,
            "statusNote": None, "statusChangedAt": now()})
        common.audit(conn, request, user, "STATUS_CHANGE", "hospital_bed", bed["id"],
                     old={"status": "Reserved"},
                     new={"event": "cancel-reservation", "status": "Vacant"})
    return _get_bed(request, user, bed_id)


def update_status(request: Request, user: User, bed_id: str, dto: dict) -> dict:
    status = dto["status"]
    with request.app.state.engine.begin() as conn:
        bed = _locked(conn, user, bed_id)
        if bed["status"] not in _ALLOWED_FROM[status]:
            raise conflict(f"A bed that is {bed['status']} cannot be set to {status}")
        note = trimmed(dto.get("note")) if status == "Out of Service" else None
        if status == "Out of Service" and not note:
            raise bad_request("A reason is required")
        repository.update(conn, "hospital_beds", bed, {
            "status": status, "statusNote": note, "statusChangedAt": now()})
        common.audit(conn, request, user, "STATUS_CHANGE", "hospital_bed", bed["id"],
                     old={"status": bed["status"]},
                     new={"event": "status", "status": status, "reason": note})
    return _get_bed(request, user, bed_id)
