"""runCourseNudges (§6): a long course whose prescriber review is overdue gets one nudge.

A course is the same medicine dispensed to the same patient more than once in 180 days; the
rule is time since the last consultation, not since the course began."""

import logging
from datetime import date, timedelta

from sqlalchemy.engine import Engine

from app.core import pharmacy_notices
from app.core.jsnum import local_iso
from app.core.pharmacy_pos_price import gst_profile
from app.modules.pharmacy_automation.repository import pharmacy_automation_repository as repo

logger = logging.getLogger("klinivate")

COURSE_REVIEW_INTERVAL_DAYS = 30
COURSE_REVIEW_GRACE_DAYS = 3


def needs_course_review(started_on: str, last_reviewed_on: str | None, today: str) -> bool:
    reference = last_reviewed_on or started_on
    since = (date.fromisoformat(today[:10]) - date.fromisoformat(reference[:10])).days
    return since >= COURSE_REVIEW_INTERVAL_DAYS - COURSE_REVIEW_GRACE_DAYS


def build_course_nudge_message(patient_name, medicine_name, clinic_name,
                               language=None) -> tuple[str, str]:
    if str(language or "en").strip().lower().startswith("hi"):
        return (f"समीक्षा का समय — {medicine_name}", "\n".join([
            f"नमस्ते {patient_name},",
            f"आप {medicine_name} एक महीने से ले रहे हैं।",
            f"अगली खुराक देने से पहले {clinic_name} में डॉक्टर से मिलना ज़रूरी है — अपॉइंटमेंट"
            " के लिए इसी संदेश का उत्तर दें।"]))
    return (f"Review due — {medicine_name}", "\n".join([
        f"Hello {patient_name},",
        f"You have been on {medicine_name} for about a month.",
        "Your prescriber needs to review you before the next month is dispensed — reply to this"
        f" message to book a visit at {clinic_name}."]))


def list_course_reviews_due(engine: Engine, tenant: str, today: str) -> list[dict]:
    since = (date.fromisoformat(today[:10]) - timedelta(days=180)).isoformat()
    with engine.connect() as conn:
        dispenses = repo.course_dispenses(conn, tenant, since)
        courses: dict = {}
        for tx in dispenses:
            if not tx["referenceId"]:
                continue
            rx = repo.prescription_patient(conn, tenant, str(tx["referenceId"]))
            if not rx or not rx["patientId"]:
                continue
            key = f"{rx['patientId']}|{tx['medicineId']}"
            entry = courses.setdefault(key, {
                "patientId": str(rx["patientId"]),
                "medicineName": tx["medicineName"] or "your medicine", "dates": []})
            entry["dates"].append(local_iso(tx["transactionDate"])[:10])
        due = []
        for entry in courses.values():
            if len(entry["dates"]) < 2:
                continue
            latest = repo.latest_prescribed_visit(conn, tenant, entry["patientId"])
            last = str(latest["d"])[:10] if latest and latest["d"] else None
            if needs_course_review(entry["dates"][0], last, today):
                due.append({"patientId": entry["patientId"],
                            "medicineName": entry["medicineName"],
                            "startedOn": entry["dates"][0]})
        return due


def send_course_nudge(engine: Engine, tenant: str, patient_id: str, medicine: str) -> bool:
    """Consent-gated like the invoice; True when a message actually went out."""
    from app.modules.pharmacy_pos_invoice.service.pharmacy_pos_invoice_send_service import plan
    with engine.connect() as conn:
        patient = repo.find_patient(conn, patient_id)
        if not patient:
            return False
        profile = gst_profile(conn, tenant, None) or {}
    clinic = profile.get("tradeName")
    if clinic is None:
        clinic = profile.get("legalName")
    title, message = build_course_nudge_message(
        patient["fullName"] if patient["fullName"] is not None else "there", medicine,
        "the clinic" if clinic is None else clinic, patient.get("preferredLanguage") or "en")
    candidates, _ = plan(True, patient["phone"], patient["email"],
                         bool(patient.get("whatsappConsent")), patient.get("preferredChannel"),
                         None)
    for channel, address in candidates:
        status = pharmacy_notices.deliver(
            engine, tenant, "pharmacy_course_review", channel, address, title, message,
            template_key="course_review", log_type="patient", log_id=None,
            patient_id=patient["id"], entity_type="pharmacy_course_review",
            entity_id=f"{patient_id}:{medicine}", source="pharmacy")
        if status == "SENT":
            pharmacy_notices.log_patient_message(
                engine, tenant, patient["id"], channel, title,
                f"Review nudge for the ongoing {medicine} course.", "pharmacy_course_review")
            return True
    pharmacy_notices.escalate_to_call_list(
        engine, tenant, patient["fullName"], patient["phone"], "Pharmacy course review due",
        f"Ongoing {medicine} course needs a prescriber review; no message could be delivered.")
    return False


def run_course_nudges(engine: Engine, tenant: str, today: str):
    due = list_course_reviews_due(engine, tenant, today)
    sent = sum(1 for row in due
               if send_course_nudge(engine, tenant, row["patientId"], row["medicineName"]))
    return f"{sent} of {len(due)} long-course review nudge(s) sent.", sent
