"""The journey page payload. Port of PatientJourneyService."""

import math
import re
import time
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import ApiError
from app.common.guards.permissions import assert_any_permission
from app.modules.patient_journey.repository import patient_journey_journey_repository as repo
from app.modules.patient_journey.entity.patient_journey_entity import BILLING, CLINIC_ZONE, MARKERS, MONITORING
from app.modules.patient_journey.service.patient_journey_common_service import (
    day,
    instant,
    iso,
    moment,
    num,
    patient_or_404,
    utc,
)


def can_view_billing(conn: Connection, user: User) -> bool:
    try:
        assert_any_permission(conn, user, (BILLING,))
    except ApiError:
        return False
    return True


def _note_section(notes: str | None, marker: str) -> list[str]:
    """One marked list from a prescription's additional notes."""
    value = (notes or "").strip()
    found = sorted((value.find(m), m) for m in MARKERS if m in value)
    for index, (at, name) in enumerate(found):
        if name == marker:
            end = found[index + 1][0] if index + 1 < len(found) else len(value)
            return [s.strip() for s in value[at + len(name):end].split("\n") if s.strip()]
    return []


def _unique(values) -> list[str]:
    seen, kept = set(), []
    for value in values:
        if value and value.lower() not in seen:
            seen.add(value.lower())
            kept.append(value)
    return kept


def _clock(value: str | None) -> str | None:
    match = re.match(r"(\d{1,2}):(\d{2})", value or "")
    return f"{match[1].zfill(2)}:{match[2]}" if match else None


def _same_day(on: str, written: datetime | None) -> str | None:
    at = moment(written)
    return at[1] if at[0] == on else None


def _age(born: date | None) -> int | None:
    if not born:
        return None
    today = datetime.now(UTC).date()
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return age if age >= 0 else None


def _by(items: list[dict], key: str) -> dict:
    grouped: dict = {}
    for item in items:
        grouped.setdefault(item[key], []).append(item)
    return grouped


def load(conn: Connection, patient_id: str, tenant_id: str) -> dict:
    """Every source the page is assembled from."""
    params = {"patient": patient_id, "tenant": tenant_id}

    def of(table: str, order: str) -> list[dict]:
        return repo.of_table(conn, table, order, **params)

    def children(fetch, parents: list[dict], key: str) -> dict:
        ids = [str(p["id"]) for p in parents]
        return _by(fetch(conn, ids), key) if ids else {}

    data = {
        "appointments": repo.appointments(conn, **params),
        "prescriptions": of("appointment_prescriptions", '"createdAt" DESC'),
        "procedures": of("procedure_records", '"recordDate" DESC'),
        "labs": repo.labs(conn, **params),
        "communications": of("patient_communications", '"occurredAt" DESC'),
        "invoices": of("patient_invoices", '"invoiceDate" DESC'),
        "packages": of("patient_packages", '"purchaseDate" DESC'),
        "assessments": of("patient_diagnosis_assessments", '"assessedAt" ASC'),
        "vitals": of("appointment_vitals", '"createdAt" DESC LIMIT 2'),
        "ipdVitals": of("ipd_vital_records", '"recordedAt" DESC LIMIT 2'),
    }
    data["prescriptionItems"] = children(
        repo.prescription_items, data["prescriptions"], "prescriptionId")
    ids = [o["id"] for o in data["labs"]]
    items = repo.lab_items(conn, ids)
    data["labItems"] = _by(items, "orderId")
    data["labResults"] = children(repo.lab_results, items, "orderItemId")
    data["escalations"] = children(
        repo.escalations, data["communications"], "communicationId")
    data["invoiceItems"] = children(repo.invoice_items, data["invoices"], "invoiceId")
    ids = [str(i["id"]) for i in data["invoices"]]
    data["payments"] = repo.payments(conn, tenant_id, ids) if ids else []
    return data


def _doctor(row: dict) -> str | None:
    return " ".join(v for v in (row["doctorFirst"], row["doctorLast"]) if v) or None


def _invoice_lines(items: list[dict]) -> list[dict]:
    return [{"description": i["description"], "serviceType": i["serviceType"],
             "amount": num(i["amount"])} for i in items]


def register(data: dict, billing: bool) -> list[dict]:
    """Every source flattened into one list, newest first."""
    records: list[dict] = []

    def add(row_id, category, on, at, title, marker, detail):
        records.append({"id": str(row_id), "category": category, "date": on, "time": at,
                        "title": title, "statusMarker": marker, "detail": detail})

    by_appointment = {p["appointmentId"]: p for p in data["prescriptions"]}
    deltas, previous = {}, {}
    for reading in data["assessments"]:
        if reading["grade"] is None:
            continue
        grade, name = float(reading["grade"]), reading["diagnosisName"]
        if name in previous and reading["appointmentId"]:
            deltas[reading["appointmentId"]] = grade - previous[name]
        previous[name] = grade

    for visit in data["appointments"]:
        rx = by_appointment.get(visit["id"])
        diagnosis = ", ".join(rx["diagnosis"]) if rx and rx["diagnosis"] else None
        delta = deltas.get(visit["id"])
        add(visit["id"], "CONSULT", day(visit["appointmentDate"]) or "", _clock(visit["startTime"]),
            f"{visit['visitType']} — {diagnosis}" if diagnosis
            else f"{visit['visitType']} consultation",
            None if delta is None else f"GRADE:{'+' if delta > 0 else ''}{num(delta)}",
            {"doctorName": _doctor(visit), "departmentName": visit["departmentName"],
             "status": visit["status"], "startTime": visit["startTime"], "reason": visit["reason"],
             "notes": visit["notes"], "diagnosis": (rx["diagnosis"] or []) if rx else [],
             "medications": [
                 {k: i[k] for k in ("medication", "dosage", "frequency", "duration")}
                 for i in (data["prescriptionItems"].get(rx["id"], []) if rx else [])],
             "followUpDate": day(rx["followUpDate"]) if rx else None})

    visits = {v["id"]: v for v in data["appointments"]}
    for rx in data["prescriptions"]:
        visit = visits.get(rx["appointmentId"])
        lines = sorted(data["prescriptionItems"].get(rx["id"], []), key=lambda i: i["sortOrder"])
        medications = [{k: i[k] for k in ("medication", "dosage", "frequency", "route", "duration",
                                          "instructions")} for i in lines]
        names = [m["medication"] for m in medications if m["medication"]]
        if rx["prescribedAt"]:
            on, at = moment(rx["prescribedAt"])
        elif visit and visit["appointmentDate"]:
            on, at = day(visit["appointmentDate"]), _clock(visit["startTime"])
        else:
            on, at = moment(utc(rx["createdAt"]))
        count = len(medications)
        add(rx["id"], "PRESCRIPTION", on, at, ", ".join(names) if names else "Prescription",
            f"{count} medicine{'' if count == 1 else 's'}" if count else None,
            {"doctorName": _doctor(visit) if visit else None,
             "departmentName": visit["departmentName"] if visit else None,
             "visitType": visit["visitType"] if visit else None,
             "appointmentDate": day(visit["appointmentDate"]) if visit else None,
             "diagnosis": rx["diagnosis"] or [], "medications": medications,
             "generalInstructions": rx["generalInstructions"], "advice": rx["advice"],
             "precautions": rx["precautions"] or [], "redFlags": rx["redFlags"] or [],
             "followUpDate": day(rx["followUpDate"])})

    for record in data["procedures"]:
        on = day(record["recordDate"]) or ""
        add(record["id"], "PROCEDURE", on, _same_day(on, utc(record["createdAt"])),
            record["procedureCategory"], record["status"],
            {k: record[k] for k in ("diagnosis", "areaTreated", "preNotes", "postNotes",
                                    "followUpPlan", "status")})

    for order in data["labs"]:
        items = data["labItems"].get(order["id"], [])
        tests = [i["testName"] for i in items if i["testName"]]
        on = day(order["orderDate"]) or ""
        add(order["id"], "LAB", on, _same_day(on, instant(order["createdAt"])),
            ", ".join(tests) if tests else "Lab order", order["status"],
            {"status": order["status"], "priority": order["priority"], "tests": tests,
             "completedDate": day(order["completedDate"]), "clinicalNotes": order["clinicalNotes"],
             "results": [
                 {"testName": i["testName"], "status": i["status"], "values": [
                     {k: r[k] for k in ("paramName", "value", "unit", "refRange", "flag")}
                     for r in data["labResults"].get(i["id"], [])
                     if str(r["value"] or "").strip()]}
                 for i in items],
             "reportFileUrl": order["reportFileUrl"], "reportFileName": order["reportFileName"]})

    for message in data["communications"]:
        on, at = moment(instant(message["occurredAt"]))
        hops = sorted(data["escalations"].get(message["id"], []), key=lambda e: e["step"])
        add(message["id"], "COMMUNICATION", on, at, message["title"],
            "ESCALATED" if message["complicationFlagged"] else message["deliveryStatus"],
            {**{k: message[k] for k in ("channel", "direction", "purpose", "deliveryStatus", "body",
                                        "conversionTag", "complicationFlagged",
                                        "complicationKeywords", "staffName")},
             "escalations": [
                 {"step": e["step"], "stage": e["stage"], "actorName": e["actorName"],
                  "note": e["note"], "occurredAt": iso(instant(e["occurredAt"]))} for e in hops]})

    if billing:
        _money_records(data, add)

    records.sort(key=lambda r: f"{r['date']}T{r['time'] or '00:00'}", reverse=True)
    return records


def _money_records(data: dict, add) -> None:
    invoices = {i["id"]: i for i in data["invoices"]}
    today = datetime.now(CLINIC_ZONE).date()
    for payment in data["payments"]:
        invoice = invoices.get(payment["invoiceId"])
        amount = num(payment["amount"])
        number = invoice["invoiceNumber"] if invoice else None
        on, at = moment(payment["paidAt"])
        add(payment["id"], "PAYMENT", on, at, f"Payment — {number}" if number else "Payment",
            f"AMOUNT:{amount}",
            {"amount": amount, "method": payment["method"], "status": payment["status"],
             "paymentState": "failed" if payment["status"] == "failed" else "received",
             "note": (payment["notes"] or "").strip() or None,
             "currency": invoice["currency"] if invoice else "INR", "invoiceNumber": number,
             "items": _invoice_lines(data["invoiceItems"].get(payment["invoiceId"], []))})

    # What is still owed has no payment row, so the bill itself stands for it.
    for invoice in data["invoices"]:
        due = num(invoice["amountDue"])
        if invoice["status"] not in ("pending", "partial") or not due > 0:
            continue
        overdue = invoice["dueDate"] is not None and invoice["dueDate"] < today
        on, at = moment(invoice["invoiceDate"])
        add(invoice["id"], "PAYMENT", on, at, f"Due — {invoice['invoiceNumber']}", f"AMOUNT:{due}",
            {"amount": due, "method": None, "status": invoice["status"],
             "paymentState": "overdue" if overdue else "pending",
             "dueDate": day(invoice["dueDate"]), "currency": invoice["currency"],
             "invoiceNumber": invoice["invoiceNumber"],
             "items": _invoice_lines(data["invoiceItems"].get(invoice["id"], []))})


def _parse_float(value: str | None) -> float | None:
    match = re.match(r"\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?", value or "")
    return float(match[0]) if match else None


def _vitals(data: dict) -> dict | None:
    def text_of(value):
        return None if value is None else str(value)

    readings = [(utc(v["createdAt"]), {
        "bp": v["bp"] or None, "pulse": v["pulse"], "temp": text_of(v["temp"]),
        "weight": text_of(v["weight"]), "height": text_of(v["height"]),
        "respiratoryRate": v["respiratoryRate"]}) for v in data["vitals"]]
    readings += [(instant(v["recordedAt"]), {
        "bp": f"{v['systolic']}/{v['diastolic']}"
        if v["systolic"] is not None and v["diastolic"] is not None else None,
        "pulse": v["pulse"], "temp": text_of(v["temperature"]),
        "weight": text_of(v["weightKg"]), "height": None,
        "respiratoryRate": v["respiratoryRate"]}) for v in data["ipdVitals"]]
    readings.sort(key=lambda r: r[0], reverse=True)
    if not readings:
        return None
    at, latest = readings[0]
    previous = readings[1][1] if len(readings) > 1 else {}
    now, before = _parse_float(latest["weight"]), _parse_float(previous.get("weight"))
    delta = None if now is None or before is None else num(
        math.floor((now - before) * 10 + 0.5) / 10)
    return {"recordedAt": iso(at), **latest, "weightDelta": delta,
            "previousBp": previous.get("bp") or None}


def _abnormal(data: dict) -> list[dict]:
    found = [
        {**{k: r[k] for k in ("paramName", "value", "unit", "refRange", "flag")},
         "reportedAt": day(order["orderDate"])}
        for order in data["labs"]
        for item in data["labItems"].get(order["id"], [])
        for r in data["labResults"].get(item["id"], [])
        if r["flag"] and r["flag"] != "Normal"]
    found.sort(key=lambda r: r["flag"] != "Critical")
    return found[:8]


def _diagnoses(assessments: list[dict]) -> list[dict]:
    result = []
    for name, readings in _by(assessments, "diagnosisName").items():
        latest = readings[-1]
        if latest["status"] == "RESOLVED":
            continue
        trend = [{"assessedAt": day(r["assessedAt"]),
                  "grade": None if r["grade"] is None else num(r["grade"])} for r in readings]
        graded = [p["grade"] for p in trend if p["grade"] is not None]
        result.append({"name": name, "code": latest["diagnosisCode"],
                       "severityTier": latest["severityTier"], "gradeScale": latest["gradeScale"],
                       "gradeTrend": trend,
                       "gradeDelta": num(graded[-1] - graded[-2]) if len(graded) >= 2 else None})
    return result


def _package(packages: list[dict]) -> dict | None:
    active = next((p for p in packages if p["status"] == "active"), None)
    if not active:
        return None
    last = active["lastSittingDate"]
    return {"id": str(active["id"]), "packageName": active["packageName"],
            "sittingsPurchased": active["sittingsPurchased"],
            "sittingsCompleted": active["sittingsCompleted"], "lastSittingDate": day(last),
            "nextDueDate": day(last + timedelta(days=active["gapDays"]))
            if last and active["gapDays"] > 0 else None,
            "expiryDate": day(active["expiryDate"]), "status": active["status"]}


def _medications(current: list[str], data: dict) -> list[dict]:
    regimens: dict = {}
    for rx in data["prescriptions"]:
        for item in data["prescriptionItems"].get(rx["id"], []):
            key = (item["medication"] or "").strip().lower()
            if not key or key in regimens:
                continue
            parts = (item[k] for k in ("dosage", "frequency", "duration"))
            regimen = " · ".join(p.strip() for p in parts if isinstance(p, str) and p.strip())
            if regimen:
                regimens[key] = regimen
    since = None
    if data["labs"] and data["labs"][0]["orderDate"]:
        start = datetime.combine(data["labs"][0]["orderDate"], datetime.min.time(), UTC)
        since = math.floor((time.time() - start.timestamp()) / 86400)
    result = []
    for name in current:
        rule = next((r for r in MONITORING if r[0] in name.lower()), None)
        overdue = rule and (since is None or since > rule[1])
        result.append({"name": name, "safetyFlags": ["LAB_DUE"] if overdue else [],
                       "regimen": regimens.get(name.lower()),
                       "monitoringLabs": rule[2] if rule else None, "daysSinceLastLab": since})
    return result


def _sidebar(patient: dict, data: dict, relations: list, billing: bool) -> dict:
    allergies = [a.strip() for a in patient["allergies"] or []]
    symptoms = []
    for rx in data["prescriptions"]:
        allergies += _note_section(rx["additionalNotes"], MARKERS[1])
        symptoms += _note_section(rx["additionalNotes"], MARKERS[0])
    symptoms += [v["reason"] for v in data["appointments"]]
    complaints = _unique(
        re.sub(r"(?i)^follow[\s-]?up\s*:\s*", "", (s or "").strip()) for s in symptoms)
    visits = data["appointments"]
    return {
        "allergies": _unique(allergies),
        "medicalHistory": list(dict.fromkeys(
            e.strip() for e in patient["medicalHistory"] or [] if e and e.strip())),
        "vitals": _vitals(data),
        "abnormalLabs": _abnormal(data),
        "totalVisits": sum(v["status"] not in ("no_show", "cancelled") for v in visits),
        "noShowCount": sum(v["status"] == "no_show" for v in visits),
        "chiefComplaints": complaints[:12],
        "procedures": [{"name": p["procedureCategory"] or "Procedure",
                        "date": day(p["recordDate"]), "status": p["status"]}
                       for p in data["procedures"][:8]],
        "diagnoses": _diagnoses(data["assessments"]),
        "activePackage": _package(data["packages"]),
        "medications": _medications(patient["currentMedications"] or [], data),
        "relations": relations,
        "canViewBilling": billing,
    }


def _siblings(conn: Connection, patient: dict, tenant_id: str) -> list[dict]:
    """Others registered in this clinic on the same phone number."""
    if not patient["normalizedPhone"]:
        return []
    return repo.siblings(conn, tenant_id, patient["normalizedPhone"], patient["id"])


def assemble(conn: Connection, patient_id: str, tenant_id: str, billing: bool,
             include_relations: bool = True) -> dict:
    """The whole page. The patient portal passes billing on and relations off."""
    patient = patient_or_404(conn, patient_id, tenant_id)
    data = load(conn, patient_id, tenant_id)
    siblings = _siblings(conn, patient, tenant_id) if include_relations else []
    records = register(data, billing)
    params = {"patient": patient_id, "tenant": tenant_id}
    cached = repo.cached_summary(conn, **params)
    history = None
    if cached:
        history = {"points": cached[0]["points"],
                   "generatedAt": iso(instant(cached[0]["generatedAt"])),
                   "stale": len(records) != cached[0]["sourceRecordCount"],
                   "provider": cached[0]["provider"], "model": cached[0]["model"]}
    chat = repo.last_chat(conn, **params)
    contacts = [r["date"] for r in records if r["category"] == "COMMUNICATION"]
    contacts += [moment(instant(chat[0]["lastMessageAt"]))[0]] if chat else []
    captured = patient["consentCapturedAt"]
    categories = {"consultations": "CONSULT", "prescriptions": "PRESCRIPTION",
                  "procedures": "PROCEDURE", "communications": "COMMUNICATION", "labs": "LAB",
                  "payments": "PAYMENT"}
    return {
        "header": {
            "id": str(patient["id"]), "uhid": patient["patientNumber"],
            "fullName": patient["fullName"], "avatar": patient["avatar"],
            "age": _age(patient["dateOfBirth"]), "gender": patient["gender"],
            "phone": patient["phone"], "phoneFamilyShared": bool(siblings),
            "consent": {"whatsapp": patient["whatsappConsent"],
                        "promotional": patient["promotionalConsent"],
                        "capturedAt": iso(instant(captured))},
            "preferredChannel": patient["preferredChannel"],
            "preferredLanguage": patient["preferredLanguage"],
            "registeredSince": iso(utc(patient["createdAt"]))[:10],
        },
        "sidebar": _sidebar(patient, data, [
            {"patientId": str(s["id"]), "uhid": s["patientNumber"], "fullName": s["fullName"],
             "relationship": s["familyRelation"]} for s in siblings], billing),
        "aiHistory": history,
        "records": records,
        "counts": {"all": len(records), **{
            key: sum(r["category"] == value for r in records)
            for key, value in categories.items()}},
        "lastContactDate": max(filter(None, contacts), default=None),
    }
