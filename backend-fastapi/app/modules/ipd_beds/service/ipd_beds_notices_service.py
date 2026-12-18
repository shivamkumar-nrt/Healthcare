"""Patient messages. Port of ipd-communications (the admission and discharge events).

The clinic's templates (Communication > Templates) reword each message per channel and
language, through the communication module's render and deliver_and_log.
"""

import logging
import re
from datetime import UTC, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.engine import Engine

from app.core import dispatch, mailer, staff_notice
from app.common.filters.errors import ApiError
from app.modules.communication.service import communication_sending_service as sending
from app.modules.communication.service import communication_templates_service as templates
from app.modules.ipd_beds.repository import ipd_beds_repository as repository

logger = logging.getLogger("klinivate")


def _mask_phone(value: str | None) -> str | None:
    raw = (value or "").strip()
    digits = re.sub(r"[^0-9]", "", raw)
    if not digits:
        return None
    if len(digits) <= 4:
        return "•" * 4
    code = max(0, min(3, len(digits) - 10)) if raw.startswith("+") else 0
    prefix = f"+{digits[:code]}" if raw.startswith("+") else ""
    return f"{prefix}{'•' * max(len(digits) - code - 4, 1)}{digits[-4:]}"


def patient_facts(engine: Engine, tenant_id: str, patient_id: str) -> dict | None:
    with engine.connect() as conn:
        patient = repository.patient_contact(conn, patient_id)
        if not patient:
            return None
        clinic = repository.tenant_name(conn, tenant_id)
        brand = repository.branding_timezone(conn, tenant_id)
    return {"patientName": patient["fullName"], "email": (patient["email"] or "").strip() or None,
            "phone": (patient["phone"] or "").strip() or None,
            "clinicName": clinic["name"] if clinic else "the hospital",
            "timeZone": brand["timezone"] if brand else None,
            "language": patient["preferredLanguage"] or "en"}


def message_date_time(at: str, time_zone: str | None) -> str:
    try:
        zone = ZoneInfo(time_zone or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("Asia/Kolkata")
    moment = datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone(zone)
    return (f"{moment:%a}, {moment.day} {moment:%b} {moment.year}, "
            f"{moment.hour % 12 or 12}:{moment:%M} {'am' if moment.hour < 12 else 'pm'}")


def send_to_patient(engine: Engine, tenant_id: str, event: str, title: str, message: str,
                    facts: dict, values: dict | None = None, *, entity_type: str | None = None,
                    entity_id: str | None = None) -> None:
    """sendForEvent, worded by the clinic's template for the event when it has one."""
    sending.send_for_event(
        engine, tenant_id, event, title, message, email=facts["email"], phone=facts["phone"],
        values=values, language=facts.get("language"), entity_type=entity_type,
        entity_id=entity_id, source="ipd")


def _safely(event: str, work) -> None:
    """A message that cannot be sent must not undo the clinical work."""
    try:
        work()
    except Exception as error:
        logger.warning("IPD message %s was not sent: %s", event, type(error).__name__)


def admitted(engine: Engine, tenant_id: str, admission: dict) -> None:
    def work():
        facts = patient_facts(engine, tenant_id, admission["patientId"])
        if not facts:
            return
        ward, bed = admission["ward"], admission["bedNumber"]
        where = ", ".join(filter(None, (ward, f"bed {bed}" if bed else "")))
        when = message_date_time(admission["admittedOn"], facts["timeZone"])
        send_to_patient(
            engine, tenant_id, "ipd_admission_confirmed", f"Admitted to {facts['clinicName']}",
            f"{facts['patientName']} has been admitted to {facts['clinicName']}"
            f"{f' ({where})' if where else ''} under {admission['doctorName']} on {when}. "
            f"Admission number {admission['admissionNumber']}.", facts,
            {"patientName": facts["patientName"], "clinicName": facts["clinicName"],
             "admissionNumber": admission["admissionNumber"], "admissionDate": when,
             "wardName": ward or "", "bedNumber": bed or "",
             "doctorName": admission["doctorName"]},
            entity_type="ipd_admission", entity_id=str(admission["id"]))

    _safely("ipd_admission_confirmed", work)


def discharged(engine: Engine, tenant_id: str, admission: dict) -> None:
    def work():
        outcome = admission["status"]
        if not admission["dischargedOn"] or outcome not in ("Discharged", "Transferred"):
            return
        facts = patient_facts(engine, tenant_id, admission["patientId"])
        if not facts:
            return
        when = message_date_time(admission["dischargedOn"], facts["timeZone"])
        name, clinic, number = (facts["patientName"], facts["clinicName"],
                                admission["admissionNumber"])
        if outcome == "Transferred":
            title = f"Transferred from {clinic}"
            message = f"{name} was transferred from {clinic} on {when} (admission {number})."
        else:
            title = f"Discharged from {clinic}"
            message = (f"{name} was discharged from {clinic} on {when} (admission {number})."
                       " Please follow the discharge advice and keep your follow-up visit.")
        send_to_patient(
            engine, tenant_id, "ipd_discharge_completed", title, message, facts,
            {"patientName": name, "clinicName": clinic, "admissionNumber": number,
             "dischargeDate": when,
             "dischargeType": "transferred" if outcome == "Transferred" else "discharged",
             "doctorName": admission["doctorName"]},
            entity_type="ipd_admission", entity_id=str(admission["id"]))

    _safely("ipd_discharge_completed", work)
