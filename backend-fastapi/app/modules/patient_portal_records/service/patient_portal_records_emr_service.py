"""fetchEmr: vitals and signed prescriptions of the patient's linked clinics."""

import math
import re
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.engine import Connection

from app.modules.appointments.service.appointments_journey_service import parse_notes
from app.modules.patient_portal_public.service.patient_portal_public_browse_service import number
from app.modules.patient_portal_records.repository import patient_portal_records_repository as repo
from app.modules.patient_portal_records.entity.patient_portal_records_entity import CLINIC_ZONE, DURATION, WORDS


def day_of(value) -> str:
    """toDateOnly of a Date written in local time (a string date stays itself)."""
    return value if isinstance(value, str) else value.astimezone(UTC).date().isoformat()


def person(row, prefix: str) -> str | None:
    """resolveDoctorName's user: None when that user did not load."""
    if not row[f"{prefix}id"]:
        return None
    name = " ".join(filter(None, (row[f"{prefix}first"], row[f"{prefix}last"]))).strip()
    return name or row[f"{prefix}email"]


def _duration_days(value) -> int | None:
    match = DURATION.fullmatch((value or "").strip().lower())
    if not match:
        return None
    token = match[1]
    count = WORDS.get(token)
    if count is None:
        try:
            count = float(token)
        except ValueError:
            return None
    if not math.isfinite(count) or count <= 0:
        return None
    unit = match[2] or "days"
    per = 7 if unit.startswith("w") else 30 if unit.startswith("m") else (
        365 if unit.startswith("y") else 1)
    return math.floor(count * per + 0.5)


def _start_offset(value) -> int:
    raw = (value or "").strip().lower()
    day = re.fullmatch(r"day\s*([0-9]+)", raw)
    if day:
        return max(0, int(day[1]) - 1)
    after = re.fullmatch(r"after\s+(.+)", raw)
    return (_duration_days(after[1]) or 0) if after else 0


def _current(item, prescribed_on: str, latest: bool, today: str) -> bool:
    """A fixed course until its last day; an open-ended one while on the latest prescription."""
    days = _duration_days(item["duration"])
    if days is None:
        return latest
    try:
        last = date.fromisoformat(prescribed_on) + timedelta(
            days=_start_offset(item["startFrom"]) + days - 1)
    except (ValueError, OverflowError):
        return latest
    return last.isoformat() >= today


def doctor_of(row) -> str:
    name = person(row, "u") if row["uid"] else person(row, "au")
    return "Assigned Doctor" if name is None else name


def prescribed_on(row) -> str:
    if row["prescribedAt"]:
        return day_of(row["prescribedAt"])
    # createdAt is database time (UTC).
    return row["day"] if row["day"] is not None else row["createdAt"].date().isoformat()


def build(conn: Connection, patient_id: str, tenant_ids: list[str]) -> dict:
    empty = {"vitals": [], "conditions": [], "medications": [], "immunizations": [],
             "visitNotes": [], "familyHistory": []}
    if not tenant_ids:
        return empty
    params = {"p": patient_id, "tenants": tenant_ids}
    vitals, listed = repo.vitals(conn, params), repo.prescriptions(conn, params)
    items: dict = {}
    for item in repo.prescription_items(conn, [r["id"] for r in listed]):
        items.setdefault(item["prescription"], []).append(item)

    today = datetime.now(CLINIC_ZONE).date().isoformat()
    latest: dict = {}
    for row in listed:
        latest.setdefault(row["tenant"], row["id"])
    conditions, medications, notes, seen, active_names = [], [], [], set(), set()
    for row in listed:
        diagnosis = row["diagnosis"] or []
        clinical, symptoms, allergies, follow_up, examination = parse_notes(row["additionalNotes"])
        day, doctor = prescribed_on(row), doctor_of(row)
        for condition in diagnosis:
            normalized = condition.strip().lower()
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)
            conditions.append({
                "id": "condition-" + re.sub(r"[^a-z0-9]+", "-", normalized), "name": condition,
                "status": "Active", "diagnosedDate": day, "doctor": doctor,
                "severity": "Moderate",
                "notes": clinical or follow_up or "Derived from diagnosis."})
        for item in items.get(row["id"], []):
            key = item["medication"].strip().lower()
            active = key not in active_names and _current(
                item, day, latest[row["tenant"]] == row["id"], today)
            if active:
                active_names.add(key)
            medications.append({
                "id": item["id"], "name": item["medication"],
                "dosage": "As directed" if item["dosage"] is None else item["dosage"],
                "frequency": "As directed" if item["frequency"] is None else item["frequency"],
                "prescribedBy": doctor, "startDate": day,
                "condition": diagnosis[0] if diagnosis else "General",
                "status": "Active" if active else "Completed", "refillDate": None})
        advice = (row["advice"] or "").strip()
        plan = "\n".join(filter(None, (
            clinical, f"Symptoms: {', '.join(symptoms)}" if symptoms else "",
            f"Allergies: {', '.join(allergies)}" if allergies else "",
            f"Follow-up: {follow_up}" if follow_up else "",
            f"Advice: {advice}" if advice else "")))
        notes.append({
            "id": f"visit-note-{row['id']}", "date": day, "doctor": doctor,
            "department": "General" if row["department"] is None else row["department"],
            "clinic": f"Clinic {row['tenant'][:6]}" if row["clinic"] is None else row["clinic"],
            "chiefComplaint": "Consultation follow-up" if row["reason"] is None
            else row["reason"],
            "examination": examination or row["visitNotes"]
            or "Clinical examination details not recorded.",
            "assessment": ", ".join(diagnosis) if diagnosis
            else "Clinical assessment not documented.",
            "plan": plan or "Follow prescribed treatment and monitor progress."})

    readings = []
    for row in vitals:
        height, weight = number(row["height"]), number(row["weight"])
        metres = height / 100 if height > 10 else height
        day = row["day"] if row["day"] is not None else row["createdAt"].date().isoformat()
        clinic = "Linked Clinic" if row["clinic"] is None else row["clinic"]
        doctor = person(row, "u")
        doctor = "Assigned Doctor" if doctor is None else doctor
        temp = number(row["temp"])
        readings.append({
            "id": row["id"], "date": day, "bp": row["bp"], "pulse": row["pulse"],
            "spo2": row["spo2"], "temp": temp, "weight": weight, "height": height,
            "bmi": number(f"{weight / (metres * metres):.1f}") if metres > 0 else 0,
            "sugar": None, "clinic": clinic, "doctor": doctor})
        notes.append({
            "id": f"visit-note-vital-{row['id']}", "date": day, "doctor": doctor,
            "department": "General", "clinic": clinic,
            "chiefComplaint": "Vital assessment" if row["reason"] is None else row["reason"],
            "examination": f"BP {row['bp']}, Pulse {row['pulse']}, Temp {temp},"
                           f" SpO2 {row['spo2']}",
            "assessment": "Vitals recorded." if row["notes"] is None else row["notes"],
            "plan": "Continue routine monitoring." if row["visitNotes"] is None
            else row["visitNotes"]})
    notes.sort(key=lambda note: note["date"], reverse=True)
    return {**empty, "vitals": readings, "conditions": conditions, "medications": medications,
            "visitNotes": notes}
