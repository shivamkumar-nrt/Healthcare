"""Referrals: create, update, status, with the staff notices, the in-app message to the
referred patient (notifyPatientOfReferral) and the e-mail to an outside doctor
(emailExternalReferralDoctor)."""

import logging
import re
import threading

from fastapi import Request

from app.core import mail, staff_notify
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_referrals_repository as repo
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_notices_service as notices
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.appointments.service.appointments_referrals_service import find, responses

logger = logging.getLogger("klinivate")
_HONORIFICS = re.compile(r"^(mr|mrs|ms|miss|mx|dr|master|baby|smt|shri|sri)\.?$", re.IGNORECASE)
_TRANSITIONS = {"Pending": ("Accepted", "Declined", "Cancelled"),
                "Accepted": ("Completed", "Cancelled", "No Show")}
_TEXTS = ("targetDoctorName", "targetDepartmentName", "targetHospitalName", "targetDoctorEmail",
          "targetDoctorPhone", "diagnosis", "reason", "notes")


def _clean(value):
    return (value or "").strip() or None


def _relations(conn, tenant: str, dto: dict) -> None:
    if dto.get("patientId") and not repo.linked_patient(conn, dto["patientId"], tenant):
        raise not_found("Patient not found")
    if dto.get("sourceAppointmentId"):
        mapper.find(conn, tenant, dto["sourceAppointmentId"])
    if dto.get("sourceDoctorId"):
        slots.resolve_doctor(conn, tenant, dto["sourceDoctorId"])
    if dto.get("sourceDepartmentId"):
        slots.resolve_active(conn, tenant, "departments", dto["sourceDepartmentId"], "Department")
    if dto.get("sourceBranchId"):
        slots.resolve_active(conn, tenant, "branches", dto["sourceBranchId"], "Branch")
    if dto.get("targetDoctorId"):
        slots.resolve_doctor(conn, tenant, dto["targetDoctorId"])
    if dto.get("targetDepartmentId"):
        slots.resolve_active(conn, tenant, "departments", dto["targetDepartmentId"], "Department")


def _differ(source, target) -> None:
    if source and target and source == target:
        raise bad_request("Referring and target doctor must be different.")


def _not_past(conn, tenant: str, day) -> None:
    if day and day[:10] < db.zoned_now(db.time_zone(conn, tenant))[0]:
        raise bad_request("The referral appointment date cannot be in the past.")


def _source_appointment(conn, tenant: str, kind, patient_id: str, source_doctor,
                        appointment_id, target_doctor) -> str:
    if appointment_id:
        row = repo.source_visit(conn, tenant, appointment_id)
        if not row:
            raise not_found("Source appointment not found")
        if row["patientId"] != patient_id:
            raise bad_request("The source appointment belongs to a different patient.")
        if row["status"] in ("cancelled", "no_show"):
            raise bad_request("A referral cannot be made from a cancelled or no-show appointment.")
        return row["id"]
    external = kind == "External-In"
    preferred = (target_doctor or source_doctor) if external else source_doctor
    latest = repo.latest_visit(conn, tenant, patient_id, preferred)
    if not latest:
        raise bad_request(
            "This patient has no appointment yet. Book an appointment for the patient before"
            " recording a referral from another hospital." if external else
            "This patient has no appointment yet. Book a visit before creating a referral.")
    return latest["id"]


def _tell(engine, user: User, referral: dict, step: str, previous: str | None = None) -> None:
    """notifyReferralStep."""
    with engine.connect() as conn:
        patient = db.keyed(conn, "patients", [referral["patientId"]]).get(referral["patientId"])
        doctors = db.users(conn, [referral["sourceDoctorId"], referral["targetDoctorId"]])
    patient_name = ((patient or {}).get("fullName") or "").strip() or "A patient"
    source = notices.staff_name(doctors.get(referral["sourceDoctorId"]))
    target_user = doctors.get(referral["targetDoctorId"])
    target = (notices.staff_name(target_user) if target_user
              else (referral["targetDoctorName"] or "").strip() or "the receiving doctor")
    number = referral["referralNumber"]

    def send(event, users, title, message, entity_type, kind="info", include_actor=False):
        staff_notify.notify_staff(
            engine, user.tenant_id, event, title=title, message=message,
            entity_type=entity_type, entity_id=referral["id"], user_ids=[u for u in users if u],
            actor_user_id=user.id, include_actor=include_actor, action_label="View referral",
            action_url="/opd/referrals", kind=kind)

    if step in ("created", "reassigned"):
        urgency = referral["urgency"]
        reason = (referral["reason"] or "").strip()
        send("staff_referral_received", [referral["targetDoctorId"]],
             f"New {'' if urgency == 'Routine' else urgency.lower() + ' '}referral",
             f"{source} referred {patient_name} to you ({number})."
             + (f" Reason: {reason}." if reason else ""),
             "referral_received", "info" if urgency == "Routine" else "warning")
        if step == "reassigned" and previous and previous != referral["targetDoctorId"]:
            send("staff_referral_updated", [previous], "Referral reassigned",
                 f"{patient_name}'s referral {number} from {source} was moved to {target}.",
                 "referral_updated")
        if step == "created":
            hospital = (referral["targetHospitalName"] or "").strip()
            place = f" ({hospital})" if hospital else ""
            way = "from" if referral["referralType"] == "External-In" else "to"
            send("staff_referral_updated", [referral["sourceDoctorId"]], "Referral recorded",
                 f"{patient_name}'s referral {number} {way} {target}{place} was recorded under"
                 " your name.", "referral_updated",
                 include_actor=not referral["targetDoctorId"])
        return
    status = referral["status"]
    feedback = (referral["feedbackNotes"] or "").strip()
    feedback = f" Feedback: {feedback}" if feedback else ""
    messages = {
        "Accepted": f"{target} accepted the referral of {patient_name} ({number}).",
        "Declined": f"{target} declined the referral of {patient_name} ({number}).{feedback}",
        "Completed": f"{target} completed the referral of {patient_name} ({number}).{feedback}",
        "No Show": f"{patient_name} did not attend the referral {number} to {target}.",
        "Cancelled": f"The referral of {patient_name} ({number}) from {source} was cancelled.",
    }
    send("staff_referral_updated", [referral["sourceDoctorId"], referral["targetDoctorId"]],
         f"Referral {status.lower()}", messages[status], "referral_updated",
         "warning" if status in ("Declined", "Cancelled", "No Show") else "info",
         include_actor=not referral["targetDoctorId"])


def patient_first_name(full_name) -> str:
    """The first given name, skipping a leading title. Never the full name."""
    parts = (full_name or "").split()
    return next((p for p in parts if not _HONORIFICS.match(p)), "") or "your patient"


def _tell_patient(engine, user: User, referral: dict) -> None:
    """notifyPatientOfReferral: the patient being sent on hears of it. A referral in from
    outside is the patient arriving, so it is left out. Never raises."""
    if referral["referralType"] == "External-In":
        return
    try:
        with engine.connect() as conn:
            doctors = db.users(conn, [referral["sourceDoctorId"], referral["targetDoctorId"]])
        source = notices.staff_name(doctors.get(referral["sourceDoctorId"]))
        target = (notices.staff_name(doctors[referral["targetDoctorId"]])
                  if doctors.get(referral["targetDoctorId"])
                  else (referral["targetDoctorName"] or "").strip() or "another doctor")
        hospital = (referral["targetHospitalName"] or "").strip()
        routine = referral["urgency"] == "Routine"
        values = {
            "patient": referral["patientId"], "tenant": user.tenant_id,
            "title": "You have been referred" if routine
            else f"You have an {referral['urgency'].lower()} referral",
            "message": f"{source} has referred you to {target}"
                       f"{f' ({hospital})' if hospital else ''} ({referral['referralNumber']})."
                       " The clinic will contact you about the next step.",
            "kind": "info" if routine else "warning", "type": "patient_referral_created",
            "entity": referral["id"]}
        with engine.begin() as conn:
            found = repo.patient_notification_id(conn, values)
            if found:
                repo.update_patient_notification(conn, {**values, "id": found})
                saved = found
            else:
                saved = repo.insert_patient_notification(conn, values)
        from app.modules.patient_portal_notifications.service.patient_portal_notifications_service import _publish
        _publish(referral["patientId"], "updated" if found else "created", user.tenant_id, saved)
    except Exception as error:
        logger.warning("Patient referral message for %s was not sent: %s", referral["id"],
                       type(error).__name__)


def _email_outside_doctor(engine, user: User, referral: dict) -> None:
    """emailExternalReferralDoctor: an External-Out referral with an e-mail address. Best
    effort, queued on a thread; only the patient's first name leaves the clinic."""
    address = (referral["targetDoctorEmail"] or "").strip()
    if referral["referralType"] != "External-Out" or not address:
        return
    try:
        with engine.connect() as conn:
            tenant = repo.tenant_name(conn, user.tenant_id)
            patient = db.keyed(conn, "patients", [referral["patientId"]]).get(referral["patientId"])
            doctor = db.users(conn, [referral["sourceDoctorId"]]).get(referral["sourceDoctorId"])
            branch = (db.keyed(conn, "branches", [referral["sourceBranchId"]]).get(
                referral["sourceBranchId"]) if referral["sourceBranchId"] else None)
        profile = (doctor or {}).get("profile") or {}
        referring = f"{(profile.get('firstName') or '').strip()} " \
                    f"{(profile.get('lastName') or '').strip()}".strip() or "Doctor"
        contact = " / ".join(p for p in ((branch or {}).get("phone", "") or "",
                                         (branch or {}).get("email", "") or "") if p.strip())
        context = {
            "doctorName": ((referral["targetDoctorName"] or "").strip() or "Doctor")[:160],
            "clinicName": ((tenant or {}).get("name") or "").strip()[:160] or "our clinic",
            "referringDoctorName": referring[:160],
            "patientFirstName": patient_first_name((patient or {}).get("fullName"))[:80],
            "referralNumber": referral["referralNumber"][:64], "urgency": referral["urgency"][:20],
            "reason": (referral["reason"] or "")[:2000], "notes": (referral["notes"] or "")[:2000],
            "clinicContact": contact.strip()[:400]}
    except Exception as error:
        logger.warning("External referral email for %s was not sent: %s", referral["id"],
                       type(error).__name__)
        return

    def run():
        try:
            mail.send_template(engine, address, "external_referral_notification", context,
                               user.tenant_id)
        except Exception as error:
            logger.warning("External referral email for %s was not sent: %s", referral["id"],
                           type(error).__name__)

    threading.Thread(target=run, daemon=True).start()


def _response(engine, referral_id: str) -> tuple[dict, dict]:
    with engine.connect() as conn:
        row = repo.referral_by_id(conn, referral_id)
        return row, responses(conn, [row])[0]


def create(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        _relations(conn, tenant, dto)
        _differ(dto["sourceDoctorId"], dto.get("targetDoctorId"))
        _not_past(conn, tenant, dto.get("targetAppointmentDate"))
        appointment_id = _source_appointment(
            conn, tenant, dto["referralType"], dto["patientId"], dto["sourceDoctorId"],
            dto.get("sourceAppointmentId"), dto.get("targetDoctorId"))
        prefix = f"REF-{db.today_utc()[:4]}-"
        latest = repo.latest_number(conn, tenant, f"{prefix}%")
        tail = latest["referralNumber"].replace(prefix, "").strip() if latest else "0"
        values = {
            **{k: dto[k] for k in ("patientId", "sourceDoctorId", "sourceDepartmentId",
                                   "sourceBranchId", "referralType")},
            **{k: _clean(dto.get(k)) for k in _TEXTS},
            "tenantId": tenant,
            "referralNumber": f"{prefix}{(int(tail) if tail.isdigit() else 0) + 1:04d}",
            "sourceAppointmentId": appointment_id,
            "targetDoctorId": dto.get("targetDoctorId"),
            "targetDepartmentId": dto.get("targetDepartmentId"),
            "urgency": dto.get("urgency") or "Routine", "status": "Pending",
            "referralDate": (dto.get("referralDate") or db.today_utc())[:10],
            "targetAppointmentDate": dto.get("targetAppointmentDate"),
            "createdByUserId": user.id, "updatedByUserId": user.id,
        }
        referral_id = repo.insert_referral(conn, values)
    row, response = _response(engine, referral_id)
    _tell(engine, user, row, "created")
    _tell_patient(engine, user, row)
    _email_outside_doctor(engine, user, row)
    return response


def create_for_appointment(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    if dto["referralType"] == "External-In":
        raise bad_request("A consultation can refer a patient to another doctor or hospital,"
                          " not receive one.")
    with request.app.state.engine.connect() as conn:
        visit = repo.live_visit(conn, appointment_id, user.tenant_id)
    if not visit:
        raise not_found("Appointment not found")
    return create(request, user, {
        **dto, "patientId": visit["patientId"], "sourceAppointmentId": visit["id"],
        "sourceDoctorId": visit["doctorId"], "sourceDepartmentId": visit["departmentId"],
        "sourceBranchId": visit["branchId"]})


def _save(conn, row: dict, values: dict) -> None:
    changed = {k: v for k, v in values.items() if v != row[k]}
    if changed:
        repo.update_referral(conn, changed, row["id"])


def update(request: Request, user: User, referral_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        _relations(conn, tenant, dto)
        row = find(conn, user, referral_id)
        day = dto.get("targetAppointmentDate")
        if day and day != row["targetAppointmentDate"]:
            _not_past(conn, tenant, day)
        kind = dto.get("referralType") or row["referralType"]
        source = dto.get("sourceDoctorId") or row["sourceDoctorId"]
        target = dto["targetDoctorId"] if "targetDoctorId" in dto else row["targetDoctorId"]
        _differ(source, target)
        values: dict = {}
        patient = dto.get("patientId")
        if (patient and patient != row["patientId"]) or dto.get("sourceAppointmentId"):
            values["sourceAppointmentId"] = _source_appointment(
                conn, tenant, kind, patient or row["patientId"], source,
                dto.get("sourceAppointmentId"), target)
        for key in ("patientId", "sourceDoctorId", "sourceDepartmentId", "sourceBranchId",
                    "referralType", "urgency", "referralDate"):
            if dto.get(key):
                values[key] = dto[key]
        for key in ("targetDoctorId", "targetDepartmentId", "targetAppointmentDate"):
            if key in dto:
                values[key] = dto[key]
        # As in NestJS, where the loaded relation wins on save: a patient, doctor, department or
        # branch already set stays as it is.
        for key in ("patientId", "sourceDoctorId", "sourceDepartmentId", "sourceBranchId",
                    "targetDoctorId", "targetDepartmentId"):
            if row[key]:
                values.pop(key, None)
        for key in _TEXTS:
            if key in dto:
                values[key] = _clean(dto[key])
        values["updatedByUserId"] = user.id
        previous = row["targetDoctorId"]
        _save(conn, row, values)
    saved, response = _response(engine, row["id"])
    if saved["targetDoctorId"] != previous:
        _tell(engine, user, saved, "reassigned", previous)
    return response


def set_status(request: Request, user: User, referral_id: str, dto: dict) -> dict:
    engine, status = request.app.state.engine, dto["status"]
    with engine.begin() as conn:
        row = find(conn, user, referral_id)
        current = row["status"]
        if current == status:
            return responses(conn, [row])[0]
        if status not in _TRANSITIONS.get(current, ()):
            raise bad_request(f"Invalid referral status transition from {current} to {status}.")
        if (status in ("Accepted", "Declined") and row["targetDoctorId"]
                and row["sourceDoctorId"] == user.id):
            raise forbidden(
                "You referred this patient — the receiving doctor accepts or declines it.")
        values = {"status": status, "updatedByUserId": user.id}
        if status == "Completed":
            values["completedDate"] = db.today_utc()
        elif current != "Completed":
            values["completedDate"] = None
        if "feedbackNotes" in dto:
            values["feedbackNotes"] = _clean(dto["feedbackNotes"])
        _save(conn, row, values)
    saved, response = _response(engine, row["id"])
    _tell(engine, user, saved, "status")
    return response
