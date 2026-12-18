"""Admissions. Port of ipd-admissions.service.ts and the parts of ipd-audit it uses."""

import math
import re

from fastapi import Request
from sqlalchemy import exc
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.iso_dates import parse
from app.core.secret_crypto import encrypt_secret
from app.modules.ipd_admissions.repository import ipd_admissions_repository as repo
from app.modules.ipd_admissions.service import ipd_admissions_clearance_service as clearance
from app.modules.ipd_admissions.entity.ipd_admissions_entity import EDIT_FIELDS, ID_PATTERNS, OPEN_STAY_INDEXES, REDACTED
from app.modules.ipd_beds.service import ipd_beds_allotment_service as allotment
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_notices_service as notices
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_beds.service.ipd_beds_common_service import conflict, iso, naive_utc, now, plain_number
from app.modules.ipd_beds.service.ipd_beds_service import age_in_years

ACTIVE_CONFLICT = "Patient already has an active admission"
BED_TAKEN = "Bed is no longer free, pick another bed"


def _unprocessable(message: str) -> ApiError:
    return ApiError(422, message)


def _doctor_title(conn: Connection, doctor_id: str) -> str:
    name = people.full_name(people.profile(conn, doctor_id))
    if not name:
        return "Doctor"
    return name if re.match(r"dr\.?\s", name, re.IGNORECASE) else f"Dr. {name}"


def _attendant_response(row: dict) -> dict:
    last4 = row["idNumberLast4"]
    return {
        "id": row["id"], "name": row["name"], "phone": row["phone"],
        "relationship": row["relationship"], "gender": row["gender"], "age": row["age"],
        "idProofType": row["idProofType"],
        "idNumberMasked": f"XXXX XXXX {last4}" if row["idProofType"] == "Aadhaar"
        else f"XXXXXX{last4}",
        "address": row["address"], "status": row["status"], "validFrom": iso(row["validFrom"]),
    }


def _attendants(conn: Connection, tenant_id: str, admission_ids: list) -> dict:
    if not admission_ids:
        return {}
    return {a["admissionId"]: _attendant_response(a)
            for a in repo.primary_attendants(conn, tenant_id, admission_ids)}


def _day(value):
    return value if value is None or isinstance(value, str) else value.isoformat()


def _response(admission: dict, patient: dict, doctor_name: str, department: dict | None,
              location: dict | None, attendant: dict | None) -> dict:
    place = location or {}

    def get(key, default=None):
        value = place.get(key)
        return default if value is None else value

    return {
        "id": admission["id"], "admissionNumber": admission["admissionNumber"],
        "patientId": admission["patientId"], "patientName": patient["fullName"],
        "patientUhid": patient["patientNumber"], "patientPhone": patient["phone"],
        "patientAge": age_in_years(patient["dateOfBirth"]), "patientGender": patient["gender"],
        "patientBloodGroup": patient["bloodGroup"], "patientAllergies": patient["allergies"],
        "doctorId": admission["doctorId"], "doctorName": doctor_name,
        "departmentId": admission["departmentId"],
        "departmentName": department["name"] if department else None,
        "branchId": admission["branchId"], "bedId": admission["bedId"],
        "bedNumber": get("bedNumber", ""), "ward": get("wardName", ""),
        "bedType": get("category", ""), "wardId": get("wardId"), "roomName": get("roomName"),
        "floorName": get("floorName"), "buildingName": get("buildingName"),
        "ratePerDay": get("ratePerDay", 0), "admissionType": admission["admissionType"],
        "status": admission["status"], "admittedOn": iso(admission["admittedOn"]),
        "expectedDischarge": _day(admission["expectedDischarge"]),
        "dischargedOn": iso(admission["dischargedOn"]),
        "timeOfDeath": iso(admission["timeOfDeath"]), "causeOfDeath": admission["causeOfDeath"],
        "deathCertificateRef": admission["deathCertificateRef"],
        "dischargeOverrideReason": admission["dischargeOverrideReason"],
        "provisionalDiagnosis": admission["provisionalDiagnosis"], "icdCode": admission["icdCode"],
        "chiefComplaints": admission["chiefComplaints"],
        "referralSource": admission["referralSource"],
        "appointmentId": admission["appointmentId"], "paymentMode": admission["paymentMode"],
        "insuranceProvider": admission["insuranceProvider"],
        "policyNumber": admission["policyNumber"],
        "advanceDeposit": plain_number(admission["advanceDeposit"]),
        "totalCharges": plain_number(admission["totalCharges"]),
        "emergencyContact": admission["emergencyContact"],
        "emergencyPhone": admission["emergencyPhone"], "relationship": admission["relationship"],
        "notes": admission["notes"], "consentObtained": admission["consentObtained"],
        "consentGivenBy": admission["consentGivenBy"],
        "consentSignerName": admission["consentSignerName"],
        "consentRecordedAt": iso(admission["consentRecordedAt"]), "isMlc": admission["isMlc"],
        "mlcNumber": admission["mlcNumber"], "mlcPoliceStation": admission["mlcPoliceStation"],
        "mlcInformedOn": iso(admission["mlcInformedOn"]),
        "mlcOfficerName": admission["mlcOfficerName"], "createdAt": iso(admission["createdAt"]),
        "attendant": attendant,
    }


def _responses(conn: Connection, tenant_id: str, admissions: list[dict]) -> list[dict]:
    if not admissions:
        return []
    patients = {p["id"]: p for p in repo.patients_by_ids(
        conn, [a["patientId"] for a in admissions])}
    departments = {d["id"]: d for d in repo.departments_by_ids(
        conn, [a["departmentId"] for a in admissions if a["departmentId"]])}
    doctors = {i: _doctor_title(conn, i) for i in {a["doctorId"] for a in admissions}}
    attendants = _attendants(conn, tenant_id, [a["id"] for a in admissions])
    locations = allotment.load_bed_locations(conn, tenant_id, [a["bedId"] for a in admissions])
    return [_response(a, patients[a["patientId"]], doctors[a["doctorId"]],
                      departments.get(a["departmentId"]), locations.get(a["bedId"]),
                      attendants.get(a["id"])) for a in admissions]


def _scoped(conn: Connection, request: Request, user: User, requested=None):
    where, params = repo.scope_conditions(user.tenant_id)
    common.branch_condition(conn, request, user, 'a."branchId"', where, params, requested)
    return where, params


def find_admission(conn: Connection, request: Request, user: User, admission_id: str,
                   lock: bool = False) -> dict:
    """The admission, provided it is in this tenant and the caller's branches."""
    where, params = _scoped(conn, request, user)
    row = repo.find_scoped(conn, where, params, admission_id, lock)
    if not row:
        raise not_found("Admission not found")
    return row


def list_admissions(request: Request, user: User, filters: dict) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        where, params = _scoped(conn, request, user, filters.get("branchId"))
        if filters.get("status"):
            where.append("a.status = :status")
            params["status"] = filters["status"]
        ward, ward_id = filters.get("ward"), filters.get("wardId")
        take = None
        limit = filters.get("limit")
        if limit:
            try:
                value = float(limit.strip() or 0)
            except ValueError:
                value = math.nan
            if value and not math.isnan(value):
                take = value
        found = repo.list_scoped(conn, where, params, ward, ward_id, take)
        return _responses(conn, user.tenant_id, found)


def get_admission(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = find_admission(conn, request, user, admission_id)
        return _responses(conn, user.tenant_id, [admission])[0]


def _violates(error: exc.IntegrityError, constraints) -> bool:
    diag = getattr(error.orig, "diag", None)
    return getattr(diag, "constraint_name", None) in constraints


def _assert_doctor_in_branch(conn: Connection, user: User, doctor: dict, branch_id: str) -> None:
    """resolveBranchForWrite with a doctorId."""
    resolve_branch_for_write(conn, user, branch_id)
    if not people.is_doctor_role(doctor["roleName"]):
        return
    assigned = repo.doctor_branch_assignment(conn, user.tenant_id, doctor["id"], branch_id)
    own = people.profile(conn, doctor["id"])
    if not assigned and (own or {}).get("branchId") != branch_id:
        raise forbidden("Doctor is not assigned to this branch")


def _doctor(conn: Connection, user: User, doctor_id) -> dict:
    doctor = people.find_user(conn, user.tenant_id, doctor_id)
    if not doctor or not doctor["isActive"] or not people.is_doctor_role(doctor["roleName"]):
        raise not_found("Doctor not found")
    return doctor


def _department(conn: Connection, user: User, department_id) -> dict:
    found = repo.find_department(conn, user.tenant_id, department_id)
    if not found:
        raise not_found("Department not found")
    return found


def _date(value: str | None):
    found = parse(value) if value else None
    return naive_utc(found) if found else None


def _admission_number(conn: Connection, tenant_id: str, branch_id: str, admitted_on) -> str:
    year = admitted_on.year
    sequence = repo.next_admission_sequence(conn, tenant_id, branch_id, year)
    code = repo.branch_code(conn, branch_id)
    code = re.sub(r"[^A-Z0-9]", "", (code or "").upper())
    return f"IPD-{code}-{year}-{sequence:06d}" if code else f"IPD-{year}-{sequence:06d}"


def next_billing_number(conn: Connection, tenant_id: str, kind: str) -> str:
    year = now().astimezone().year
    sequence = repo.next_billing_sequence(conn, tenant_id, kind, year)
    return f"{kind}-{year}-{sequence:06d}"


def _trim(value):
    return None if value is None else value.strip()


def _insert_admission(conn: Connection, request: Request, user: User, dto: dict) -> dict:
    from app.modules.ipd_admission_drafts.service.ipd_admission_drafts_service import _refusal, delete_draft_for_admission

    t = user.tenant_id
    given = dto["attendant"]
    number = re.sub(r"[\s-]", "", given["idNumber"]).upper()
    if not re.fullmatch(ID_PATTERNS[given["idProofType"]], number):
        raise bad_request(f"Attendant idNumber is not a valid {given['idProofType']} number")
    # Before branch resolution, whose doctor check waves through non-doctors.
    doctor = _doctor(conn, user, dto["doctorId"])
    branch_id = dto["branchId"]
    _assert_doctor_in_branch(conn, user, doctor, branch_id)
    # Patients are global; only a tenant link makes one this tenant's.
    patient = repo.find_tenant_patient(conn, dto["patientId"], t)
    if not patient:
        raise not_found("Patient not found")
    if repo.find_active_for_patient(conn, t, patient["id"]):
        raise conflict(ACTIVE_CONFLICT)
    bed, location = allotment.lock_bed_for_allotment(conn, t, branch_id, dto["bedId"],
                                                     patient["id"])
    department = (_department(conn, user, dto["departmentId"])
                  if dto.get("departmentId") else None)
    visit = None
    if dto.get("appointmentId"):
        visit = repo.find_appointment(conn, dto["appointmentId"], t)
        if not visit:
            raise not_found("Visit not found")
        if visit["patientId"] != patient["id"]:
            raise bad_request("That visit belongs to a different patient than this admission.")
        if visit["branchId"] != branch_id:
            raise bad_request("That visit is in another branch than this admission.")
        if _refusal(visit["status"]):
            raise bad_request(_refusal(visit["status"]))
    admitted_on = _date(dto.get("admittedOn")) or now()
    mlc = dto.get("isMlc") is True
    advance = dto.get("advanceDeposit")
    saved = repo.insert_admission(conn, {
        "tenantId": t,
        "admissionNumber": _admission_number(conn, t, branch_id, admitted_on),
        "branchId": branch_id, "patientId": patient["id"], "doctorId": doctor["id"],
        "departmentId": department["id"] if department else None, "bedId": bed["id"],
        "admissionType": dto["admissionType"], "status": "Active", "admittedOn": admitted_on,
        "expectedDischarge": dto.get("expectedDischarge"),
        "provisionalDiagnosis": dto["provisionalDiagnosis"], "icdCode": dto.get("icdCode"),
        "chiefComplaints": dto.get("chiefComplaints"),
        "referralSource": dto.get("referralSource"),
        "appointmentId": visit["id"] if visit else None, "paymentMode": dto["paymentMode"],
        "insuranceProvider": dto.get("insuranceProvider"),
        "policyNumber": dto.get("policyNumber"),
        "advanceDeposit": str(plain_number(advance or 0)),
        "totalCharges": str(plain_number(dto.get("totalCharges") or 0)),
        "emergencyContact": dto["emergencyContact"], "emergencyPhone": dto["emergencyPhone"],
        "relationship": dto.get("relationship"), "notes": dto.get("notes"),
        "consentObtained": dto["consentObtained"], "consentGivenBy": dto["consentGivenBy"],
        "consentSignerName": dto["consentSignerName"].strip(), "consentRecordedAt": now(),
        "isMlc": mlc,
        # Details of a case that isn't MLC would only be stale form input.
        "mlcNumber": _trim(dto.get("mlcNumber")) if mlc else None,
        "mlcPoliceStation": _trim(dto.get("mlcPoliceStation")) if mlc else None,
        "mlcInformedOn": _date(dto.get("mlcInformedOn")) if mlc else None,
        "mlcOfficerName": common.trimmed(dto.get("mlcOfficerName")) if mlc else None,
        "createdByUserId": user.id,
    })
    if (advance or 0) > 0:
        received = now()
        repo.insert_deposit(conn, {
            "tenantId": t, "branchId": branch_id, "admissionId": saved["id"],
            "patientId": patient["id"], "kind": "Deposit",
            "amount": str(plain_number(advance)), "method": "Cash",
            "receiptNumber": next_billing_number(conn, t, "RCT"), "receivedByUserId": user.id,
            "receivedAt": received, "createdAt": received, "note": "Advance taken at admission"})
    allotment.occupy_bed(conn, tenant_id=t, branch_id=branch_id, admission_id=saved["id"],
                         bed=bed, location=location, reason="Admission", at=admitted_on,
                         user_id=user.id)
    # Any other bed held for this patient is no longer needed.
    repo.release_reserved_beds(conn, now(), t, patient["id"], bed["id"])
    attendant = repo.insert_attendant(conn, {
        "tenantId": t, "branchId": branch_id, "admissionId": saved["id"],
        "name": given["name"].strip(), "phone": given["phone"].strip(),
        "relationship": given["relationship"], "gender": given["gender"],
        "age": int(given["age"]), "idProofType": given["idProofType"],
        "idNumberEncrypted": encrypt_secret(number), "idNumberLast4": number[-4:],
        "address": given["address"].strip(), "isPrimary": True, "status": "Active",
        "validFrom": admitted_on, "createdByUserId": user.id})
    common.audit(conn, request, user, "CREATE", "ipd_admission", saved["id"], new={
        k: saved[k] for k in ("admissionNumber", "patientId", "doctorId", "bedId",
                              "admissionType", "isMlc")})
    if dto.get("draftId"):
        delete_draft_for_admission(conn, user, dto["draftId"])
    # The response carries the date as it was sent.
    return _response({**saved, "expectedDischarge": dto.get("expectedDischarge")}, patient,
                     _doctor_title(conn, doctor["id"]), department, location,
                     _attendant_response(attendant))


def create_admission(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    try:
        with engine.begin() as conn:
            admission = _insert_admission(conn, request, user, dto)
    except exc.IntegrityError as error:
        # Two concurrent admissions for one patient both pass the check; the index settles it.
        if _violates(error, ("UQ_ipd_admissions_active_patient",)):
            raise conflict(ACTIVE_CONFLICT) from None
        if _violates(error, OPEN_STAY_INDEXES):
            raise conflict(BED_TAKEN) from None
        raise
    notices.admitted(engine, user.tenant_id, admission)
    return admission


def lock_active(conn: Connection, request: Request, user: User, admission_id: str,
                ended: str = "This admission has already ended") -> dict:
    admission = find_admission(conn, request, user, admission_id, lock=True)
    if admission["status"] != "Active":
        raise conflict(ended)
    return admission


def _current_stay(conn: Connection, user: User, admission: dict):
    for stay in allotment.load_stays(conn, user.tenant_id, [admission["id"]]):
        if stay["releasedAt"] is None:
            return stay
    return None


def transfer(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    t, to_id = user.tenant_id, dto["toBedId"]
    try:
        with request.app.state.engine.begin() as conn:
            admission = lock_active(conn, request, user, admission_id)
            if to_id == admission["bedId"]:
                raise bad_request("Bed is the one the patient is already on")
            to_bed = from_bed = None
            # Both beds are locked in id order, so two crossing transfers cannot deadlock.
            for bed_id in sorted((admission["bedId"], to_id)):
                if bed_id == to_id:
                    to_bed, _ = allotment.lock_bed_for_allotment(
                        conn, t, admission["branchId"], bed_id, admission["patientId"])
                else:
                    from_bed = allotment.lock_bed(conn, t, bed_id)
            location = allotment.load_bed_locations(conn, t, [to_bed["id"]]).get(to_bed["id"])
            if not location:
                raise not_found("Bed not found")
            stay = _current_stay(conn, user, admission)
            at = allotment.resolve_movement_time(
                dto.get("transferredAt"),
                stay["allocatedAt"] if stay else admission["admittedOn"], "Transfer time")
            reason = dto["reason"].strip()
            allotment.vacate_bed(conn, tenant_id=t, admission_id=admission["id"], bed=from_bed,
                                 reason="Transfer", at=at, user_id=user.id)
            allotment.occupy_bed(conn, tenant_id=t, branch_id=admission["branchId"],
                                 admission_id=admission["id"], bed=to_bed, location=location,
                                 reason="Transfer", at=at, user_id=user.id, notes=reason)
            repo.update_admission(conn, admission, {"bedId": to_bed["id"]})
            common.audit(conn, request, user, "UPDATE", "ipd_admission", admission["id"],
                         old={"bedId": admission["bedId"]},
                         new={"event": "transfer", "bedId": to_bed["id"], "reason": reason,
                              "transferredAt": iso(at)})
    except exc.IntegrityError as error:
        if _violates(error, OPEN_STAY_INDEXES):
            raise conflict(BED_TAKEN) from None
        raise
    return get_admission(request, user, admission_id)


def discharge(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    t, outcome = user.tenant_id, dto["outcome"]
    with request.app.state.engine.begin() as conn:
        admission = lock_active(conn, request, user, admission_id)
        bed = allotment.lock_bed(conn, t, admission["bedId"])
        stay = _current_stay(conn, user, admission)
        at = allotment.resolve_movement_time(
            dto.get("dischargedOn"), stay["allocatedAt"] if stay else admission["admittedOn"],
            "Discharge time")
        death = None
        if outcome == "Expired":
            if not dto.get("timeOfDeath"):
                raise _unprocessable("Enter the time of death")
            death = _date(dto["timeOfDeath"])
            if death is None or (death - now()).total_seconds() > 300:
                raise _unprocessable("The time of death cannot be in the future")
            if death < admission["admittedOn"]:
                raise _unprocessable("The time of death is before the admission")
            if at < death:
                raise _unprocessable("The discharge time cannot be before the time of death")
            if len((dto.get("causeOfDeath") or "").strip()) < 3:
                raise _unprocessable("Enter the cause of death")
        override = clearance.assert_can_discharge(conn, admission, outcome,
                                                  dto.get("overrideReason"))
        allotment.vacate_bed(conn, tenant_id=t, admission_id=admission["id"], bed=bed,
                             reason=outcome, at=at, user_id=user.id)
        expired = outcome == "Expired"
        repo.update_admission(conn, admission, {
            "status": outcome, "dischargedOn": at, "timeOfDeath": death,
            "causeOfDeath": _trim(dto.get("causeOfDeath")) if expired else None,
            "deathCertificateRef": common.trimmed(dto.get("deathCertificateRef"))
            if expired else None,
            "dischargeOverrideReason": override})
        closed = clearance.close_out(conn, admission, user.id, at)
        common.audit(conn, request, user, "STATUS_CHANGE", "ipd_admission", admission["id"],
                     old={"status": "Active"},
                     new={"event": "discharge", "status": outcome, "dischargedOn": iso(at),
                          "overridden": override is not None, **closed})
    result = get_admission(request, user, admission_id)
    notices.discharged(request.app.state.engine, t, result)
    return result


def bed_stays(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = find_admission(conn, request, user, admission_id)
        stays = allotment.load_stays(conn, user.tenant_id, [admission["id"]])
        locations = allotment.load_bed_locations(conn, user.tenant_id,
                                                 [s["bedId"] for s in stays])
        brand = repo.branding_timezone(conn, user.tenant_id)
    # A closed admission is never charged past its discharge.
    charges, days, amount = allotment.compute_bed_charges(
        [(s["allocatedAt"], s["releasedAt"] or admission["dischargedOn"], float(s["ratePerDay"]))
         for s in stays], (brand or {}).get("timezone"))
    out = []
    for stay, (count, total) in zip(stays, charges):
        place = locations.get(stay["bedId"]) or {}
        ward = stay["wardName"] if stay["wardName"] is not None else place.get("wardName")
        out.append({
            "id": stay["id"], "bedId": stay["bedId"], "bedNumber": place.get("bedNumber") or "",
            "roomName": place.get("roomName"), "wardName": ward,
            "floorName": place.get("floorName"), "buildingName": place.get("buildingName"),
            "startReason": stay["startReason"], "allocatedAt": iso(stay["allocatedAt"]),
            "releasedAt": iso(stay["releasedAt"]), "releaseReason": stay["releaseReason"],
            "notes": stay["notes"], "ratePerDay": plain_number(stay["ratePerDay"]),
            "days": count, "amount": total})
    return {"stays": out, "totalDays": days, "totalAmount": amount}


def _snapshot(admission: dict) -> dict:
    out = {}
    for field in EDIT_FIELDS:
        value = admission[field]
        if field == "mlcInformedOn":
            value = iso(value)
        elif field == "expectedDischarge":
            value = _day(value)
        elif field in ("advanceDeposit", "totalCharges"):
            value = str(value)
        out[field] = value
    return out


def update_admission(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = lock_active(conn, request, user, admission_id,
                                "Only an active admission can be edited")
        before = _snapshot(admission)
        changes: dict = {}
        if "doctorId" in dto and dto["doctorId"] != admission["doctorId"]:
            doctor = _doctor(conn, user, dto["doctorId"])
            _assert_doctor_in_branch(conn, user, doctor, admission["branchId"])
            changes["doctorId"] = doctor["id"]
        if "departmentId" in dto:
            changes["departmentId"] = (None if dto["departmentId"] is None
                                       else _department(conn, user, dto["departmentId"])["id"])
        for key in ("admissionType", "expectedDischarge", "icdCode", "chiefComplaints",
                    "referralSource", "paymentMode", "insuranceProvider", "policyNumber",
                    "relationship", "notes"):
            if key in dto:
                changes[key] = dto[key]
        for key in ("provisionalDiagnosis", "emergencyContact", "emergencyPhone"):
            if key in dto:
                changes[key] = dto[key].strip()
        if "advanceDeposit" in dto and float(dto["advanceDeposit"] or 0) != float(
                admission["advanceDeposit"]):
            raise _unprocessable(
                "Deposits are recorded in the Billing tab, where each one gets a receipt")
        if "totalCharges" in dto:
            total = dto["totalCharges"]
            changes["totalCharges"] = "null" if total is None else str(plain_number(total))
        if "isMlc" in dto:
            changes["isMlc"] = dto["isMlc"]
        if changes.get("isMlc", admission["isMlc"]):
            for key in ("mlcNumber", "mlcPoliceStation"):
                if key in dto:
                    changes[key] = dto[key].strip()
            if "mlcInformedOn" in dto:
                changes["mlcInformedOn"] = _date(dto["mlcInformedOn"])
            if "mlcOfficerName" in dto:
                changes["mlcOfficerName"] = common.trimmed(dto["mlcOfficerName"])
            # An admission flagged MLC afterwards must still carry its details.
            merged = {**admission, **changes}
            if not (merged["mlcNumber"] and merged["mlcPoliceStation"]):
                raise bad_request(
                    "mlcNumber and mlcPoliceStation are required for an MLC admission")
        else:
            changes.update(mlcNumber=None, mlcPoliceStation=None, mlcInformedOn=None,
                           mlcOfficerName=None)
        repo.update_admission(conn, admission, changes)
        after = _snapshot({**admission, **changes})
        changed = [f for f in EDIT_FIELDS if before[f] != after[f]]
        if changed:
            logged = [f for f in changed if f not in REDACTED]
            common.audit(conn, request, user, "UPDATE", "ipd_admission", admission["id"],
                         old={f: before[f] for f in logged},
                         new={**{f: after[f] for f in logged}, "changedFields": changed})
    return get_admission(request, user, admission_id)
