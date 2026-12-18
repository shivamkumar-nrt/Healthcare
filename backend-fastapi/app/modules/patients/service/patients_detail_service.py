"""The patient detail's clinical history (buildPatientDetailOverrides) and visit rules."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy.engine import Connection

from app.modules.patients.repository import patients_detail_repository as repo
from app.modules.patients.entity.patients_entity import ACTIVE, COUNTED, LAST_VISIT, UPCOMING


def clinic_today(conn: Connection, tenant_id: str) -> str:
    zone = repo.clinic_timezone(conn, tenant_id)
    try:
        info = ZoneInfo((zone or "").strip() or "Asia/Kolkata")
    except (KeyError, ValueError, OSError):
        info = ZoneInfo("Asia/Kolkata")
    return datetime.now(info).date().isoformat()


def _trim(value) -> str:
    return (value or "").strip()


def _join(values, separator: str = ", ") -> str:
    return separator.join(v for v in values if v)


def _number(value):
    """A numeric column as JavaScript prints a number."""
    value = float(value or 0)
    return int(value) if value.is_integer() else value


def _doctor(row) -> str:
    return _join((_trim(row["firstName"]), _trim(row["lastName"])), " ").strip() or "Unknown Doctor"


def _clock(value: str) -> str:
    try:
        hours, minutes = (int(part) for part in value.split(":")[:2])
    except ValueError:
        return value
    return f"{hours % 12 or 12:02d}:{minutes:02d} {'PM' if hours >= 12 else 'AM'}"


def _visit_type(row) -> str:
    if row["visitType"] == "Teleconsultation":
        return "Teleconsultation"
    words = f"{row['reason'] or ''} {row['notes'] or ''}".lower().strip()
    if "follow-up" in words or "follow up" in words:
        return "Follow-up"
    if "emergency" in words or "urgent" in words:
        return "Emergency"
    if "walk-in" in words or "walk in" in words:
        return "Walk-in"
    return "Consultation" if row["visitType"] == "OPD" else row["visitType"]


def _by(rows, key: str) -> dict:
    grouped: dict = {}
    for row in rows:
        grouped.setdefault(row[key], []).append(row)
    return grouped


def overrides(conn: Connection, patient, tenant_id: str) -> dict:
    who = {"p": str(patient["id"]), "t": tenant_id}
    today = clinic_today(conn, tenant_id)
    appointments = repo.appointments(conn, **who)
    items = _by(repo.prescription_items(conn, **who), "prescriptionId")

    order = lambda a: (a["date"], a["startTime"])
    active = [a for a in appointments if a["status"] in ACTIVE]
    counted = sorted((a for a in appointments if a["status"] in COUNTED), key=order, reverse=True)
    upcoming = sorted(
        (a for a in appointments if a["status"] in UPCOMING and a["date"] >= today), key=order)
    latest = active[0] if active else None
    utc_today = datetime.now(UTC).date().isoformat()

    invoices = repo.invoices(conn, **who)
    lines = _by(repo.invoice_lines(conn, **who), "invoiceId")
    orders = repo.lab_orders(conn, **who)
    tests = _by(repo.lab_tests(conn, **who), "orderId")
    results = _by(repo.lab_results(conn, **who), "orderItemId")

    labels = {"refunded_pending": "Refund Pending", "refunded": "Refunded", "paid": "Paid",
              "cancelled": "Cancelled"}
    doctor_known = latest and latest["profileId"]
    branch = latest["branchName"] if latest else None
    return {
        "primaryDoctor": _doctor(latest) if doctor_known else patient["primaryDoctor"],
        "branch": patient["branch"] if branch is None else branch,
        "lastVisit": next((a["date"] for a in counted if a["status"] in LAST_VISIT), None),
        "nextAppointment": upcoming[0]["date"] if upcoming else None,
        "totalVisits": len(counted),
        "visitHistory": [
            {"date": a["date"], "doctor": _doctor(a), "type": _visit_type(a),
             "notes": _trim(a["notes"]) or _trim(a["reason"]) or "No consultation notes recorded."}
            for a in counted[:10]],
        "vitalsHistory": [
            {"date": a["date"], "time": _clock(a["startTime"]),
             "recordedBy": _join((_trim(a["recFirst"]), _trim(a["recLast"])), " ") or "N/A",
             "bp": a["bp"], "pulse": a["pulse"], "temp": _number(a["temp"]), "spo2": a["spo2"],
             "weight": _number(a["weight"]), "height": _number(a["height"]),
             "respiratoryRate": a["respiratoryRate"], "painScore": a["painScore"]}
            for a in [a for a in appointments if a["vitalId"]][:10]],
        "prescriptions": [
            {"id": str(a["rxId"]), "date": a["date"], "doctor": _doctor(a),
             "medications": _join(
                 _join((_trim(i["medication"]), _trim(i["dosage"])), " ")
                 for i in items[a["rxId"]]) or "N/A",
             "status": "Expired" if (a["followUp"] or a["date"]) < utc_today else "Active"}
            for a in [a for a in appointments if a["rxId"] in items][:10]],
        "invoices": [
            {"id": i["invoiceNumber"], "date": i["invoiceDate"].astimezone(UTC).date().isoformat(),
             "amount": _number(i["total"]), "status": labels.get(i["status"], "Pending"),
             "description": _join(_trim(x["description"]) for x in lines.get(i["id"], []))
             or _trim(i["notes"]) or "Invoice"}
            for i in invoices],
        "labReports": [
            {"id": o["id"], "date": o["date"],
             "test": _join(_trim(i["testName"]) for i in tests.get(o["id"], [])) or "Lab order",
             "result": _join(
                 _join((_trim(r["paramName"]), _trim(r["value"])), ": ")
                 for i in tests.get(o["id"], []) for r in results.get(i["id"], [])) or o["status"],
             "status": o["status"], "lab": _trim(o["collectedBy"]) or "In-house Lab"}
            for o in orders],
    }
