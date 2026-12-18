"""GET /appointments/:id/summary: the consultation as the printed sheet lays it out.

Ports consultation-summary-pdf.ts (buildConsultationSummaryView and the helpers it shares with
the PDF), consultation-print-sections.ts and the loading half of appointments.service.ts.
"""

import re
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Connection

from app.core.indian_money import indian
from app.core.service_catalogue import plain_number
from app.modules.appointments.service import appointments_journey_service as journey
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.repository import appointments_repository as db
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.consultation_summary.entity.consultation_summary_entity import PRINT_TEMPLATES, PRINTABLE_SECTIONS

DEFAULT_COMPLICATION_NOTICE = (
    "Any swelling, spreading redness, blistering or new medicine reaction — call the clinic"
    " and ask for a doctor. Do not wait for the scheduled follow-up.")
_GLYPHS = [(re.compile(p), r) for p, r in (
    ("≈", "~"), ("≤", "<="), ("≥", ">="), ("≠", "!="),
    ("[←-⇿]", "->"), ("[‘’‚‛′]", "'"),
    ("[“”„‟″]", '"'), ("…", "..."), ("−", "-"),
    ("[     ]", " "), ("•", "·"))]
_NOTE_MARKERS = ("[START_CONSULTATION_SYMPTOMS]", "[START_CONSULTATION_ALLERGIES]",
                 "[START_CONSULTATION_FOLLOW_UP_NOTES]", "[START_CONSULTATION_EXAMINATION]")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_PAYMENT_LABELS = {"paid": "Paid", "partial": "Partial", "pending": "Pending",
                   "refunded_pending": "Refund Pending", "refunded": "Refunded",
                   "cancelled": "Cancelled"}
_FOLLOW_UP_UNITS = {"daily": ("day", "days"), "weekly": ("week", "weeks"),
                    "monthly": ("month", "months"), "yearly": ("year", "years")}


# -- text helpers (the file's `text`, `lines`, `uniqueCaseless`) -----------------------------

def plain(value) -> str:
    if not isinstance(value, str):
        return ""
    for pattern, replacement in _GLYPHS:
        value = pattern.sub(replacement, value)
    return value.strip().strip("﻿").strip()


def _filled(value) -> bool:
    return bool(plain(value))


def _num(value) -> str:
    """A number as a JavaScript template string writes it."""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _positive(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def _unique(values: list) -> list:
    seen, kept = set(), []
    for value in values:
        key = value.lower()
        if value and key not in seen:
            seen.add(key)
            kept.append(value)
    return kept


_BULLET = re.compile(r"^(?:[-•·*]|\d+[.)])\s+")


def _lines(value) -> list[str]:
    found = (_BULLET.sub("", line).strip() for line in re.split(r"\r?\n", plain(value)))
    return [line for line in found if line]


def _title_case(value: str) -> str:
    return re.sub(r"\b\w", lambda m: m[0].upper(), re.sub(r"[_-]+", " ", value))


def _diagnosis(line: str) -> dict:
    match = re.match(r"^(.*?)\s*\(([A-Z][0-9A-Z.-]{2,10})\)\s*$", line, re.S)
    if not match:
        return {"name": line.strip(), "code": None}
    return {"name": match[1].strip(), "code": match[2]}


def long_date(value) -> str:
    raw = plain(value)
    if not raw:
        return ""
    try:
        stamp = datetime.fromisoformat((raw + "T00:00:00+00:00") if len(raw) <= 10
                                       else raw.replace("Z", "+00:00"))
    except ValueError:
        # JavaScript rolls an over-long day ("2026-02-30") into the next month.
        match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", raw)
        if not (match and 1 <= int(match[2]) <= 12 and 1 <= int(match[3]) <= 31):
            return raw
        stamp = (datetime(int(match[1]), int(match[2]), 1, tzinfo=UTC)
                 + timedelta(days=int(match[3]) - 1))
    if stamp.tzinfo:
        stamp = stamp.astimezone(UTC)
    return f"{stamp.day:02d} {_MONTHS[stamp.month - 1]} {stamp.year}"


def clock_time(value) -> str:
    raw = plain(value)
    match = re.match(r"^(\d{1,2}):(\d{2})", raw)
    if not match:
        return raw
    hour = int(match[1])
    return f"{hour % 12 or 12}:{match[2]} {'PM' if hour >= 12 else 'AM'}"


def invoice_amount(amount, currency: str) -> str:
    """formatInvoiceAmount."""
    value = float(amount) if isinstance(amount, (int, float)) and amount == amount \
        and abs(amount) != float("inf") else 0.0
    code = (currency or "INR").upper()
    return f"{'-' if value < 0 else ''}{'Rs.' if code == 'INR' else code} {indian(value)}"


def consultation_payment(payment) -> list[str]:
    if payment is None:
        return ["No invoice raised"]
    status = plain(payment["status"]).lower()
    money = lambda amount: invoice_amount(amount, payment["currency"])
    parts = [_PAYMENT_LABELS.get(status) or _title_case(status), money(payment["total"])]
    if status == "paid":
        parts.append(plain(payment["paymentMethod"]))
    elif payment["amountDue"] > 0:
        if payment["amountPaid"] > 0:
            parts.append(f"Paid {money(payment['amountPaid'])}")
        parts.append(f"Due {money(payment['amountDue'])}")
    return [" · ".join(p for p in parts if p)]


def follow_up_interval(count, frequency) -> str:
    unit = _FOLLOW_UP_UNITS.get(plain(frequency).lower())
    try:
        amount = float(count)
    except (TypeError, ValueError):
        amount = float("nan")
    if unit and amount == amount and amount > 0:
        return f"{_num(amount)} {unit[0] if amount == 1 else unit[1]}"
    return " ".join(p for p in ("" if count is None else _num(count), plain(frequency)) if p)


def _vitals(vitals) -> str:
    if not vitals:
        return ""
    parts = [
        f"BP {plain(vitals.get('bp'))}" if _filled(vitals.get("bp")) else "",
        f"Pulse {_num(vitals['pulse'])}" if _positive(vitals.get("pulse")) else "",
        f"Temp {_num(vitals['temp'])} °F" if _positive(vitals.get("temp")) else "",
        f"SpO2 {_num(vitals['spo2'])}%" if _positive(vitals.get("spo2")) else "",
        f"Wt {_num(vitals['weight'])} kg" if _positive(vitals.get("weight")) else "",
        f"Ht {_num(vitals['height'])} cm" if _positive(vitals.get("height")) else "",
    ]
    return " · ".join(plain(p) for p in parts if p)


# -- the visit's notes, as the unprinted sections empty them ---------------------------------

def _parse(notes) -> dict:
    clinical, symptoms, allergies, follow_up, examination = journey.parse_notes(notes)
    return {"clinicalNotes": clinical, "symptoms": symptoms, "allergies": allergies,
            "followUpNotes": follow_up, "examination": examination}


def _serialize(notes: dict) -> str | None:
    clean = lambda items: [i.strip() for i in items if i.strip()]
    sections = [notes["clinicalNotes"].strip()] if notes["clinicalNotes"].strip() else []
    for marker, key in zip(_NOTE_MARKERS, ("symptoms", "allergies")):
        if clean(notes[key]):
            sections.append(f"{marker}\n" + "\n".join(clean(notes[key])))
    if notes["followUpNotes"].strip():
        sections.append(f"{_NOTE_MARKERS[2]}\n{notes['followUpNotes'].strip()}")
    if notes["examination"].strip():
        sections.append(f"{_NOTE_MARKERS[3]}\n{notes['examination'].strip()}")
    return "\n\n".join(sections) if sections else None


def omit_unprinted(detail: dict, extras: dict, hidden: set) -> tuple[dict, dict]:
    if not hidden:
        return detail, extras
    notes = _parse(detail["additionalNotes"])
    nxt = {**detail, "context": {**detail["context"]}, "patient": {**detail["patient"]}}
    more = {**extras}
    if "chiefComplaint" in hidden:
        nxt["context"]["chiefComplaint"] = None
    if "symptoms" in hidden:
        notes["symptoms"] = []
    if "diagnosis" in hidden:
        nxt["diagnosis"] = []
    if "diagnosisGrading" in hidden:
        more["severity"] = None
    if "prescriptions" in hidden:
        nxt["items"], nxt["generalInstructions"] = [], None
    if "allergies" in hidden:
        notes["allergies"], nxt["patient"]["allergies"] = [], []
    if "followUp" in hidden:
        for key in ("followUpDate", "followUpTime", "followUpCount", "followUpFrequency"):
            nxt[key] = None
        notes["followUpNotes"] = ""
    if "clinicalNotes" in hidden:
        notes["clinicalNotes"] = notes["examination"] = ""
        nxt["context"]["appointmentNotes"] = None
        nxt["advice"] = None
    if "labOrders" in hidden:
        nxt["followUpTests"], nxt["followUpMonitoring"] = [], []
    if "procedures" in hidden:
        nxt["advisedProcedures"], more["procedures"] = [], []
    nxt["additionalNotes"] = _serialize(notes)
    return nxt, more


# -- the content the sheet says --------------------------------------------------------------

def collect_content(detail: dict, extras: dict) -> dict:
    notes = _parse(detail["additionalNotes"])
    context = detail["context"]
    examination = plain(notes["examination"]) or plain(context["appointmentNotes"])
    advised = [" · ".join(p for p in (plain(i.get("name")), long_date(i.get("date")),
                                           plain(i.get("instruction"))) if p)
               for i in detail.get("advisedProcedures") or []]
    linked = [" · ".join(p for p in (plain(i.get("procedureName")),
                                          long_date(i.get("scheduledDate")),
                                          plain(i.get("status"))) if p)
              for i in extras.get("procedures") or []]
    interval = follow_up_interval(detail["followUpCount"], detail["followUpFrequency"])
    if detail["followUpDate"]:
        first = " · ".join(p for p in (long_date(detail["followUpDate"]),
                                            plain(notes["followUpNotes"])) if p)
    else:
        first = plain(notes["followUpNotes"])
    diet = [
        f"Include: {', '.join(t for t in map(plain, detail['dietInclude']) if t)}"
        if detail.get("dietInclude") else "",
        f"Avoid: {', '.join(t for t in map(plain, detail['dietAvoid']) if t)}"
        if detail.get("dietAvoid") else "",
        plain(detail.get("dietNotes"))]
    exercises = [" — ".join(p for p in (plain(e.get("activity")), plain(e.get("detail"))) if p)
                 for e in detail.get("exercises") or []]
    clinical = plain(notes["clinicalNotes"])
    return {
        "symptoms": [t for t in map(plain, notes["symptoms"]) if t],
        "examination": examination,
        "clinicalNotes": "" if clinical.lower() == examination.lower() else clinical,
        "vitals": _vitals(context["vitalsSummary"]),
        "allergies": _unique([plain(a) for a in
                              [*notes["allergies"], *(detail["patient"]["allergies"] or [])]]),
        "investigations": _unique([plain(t) for t in
                                   [*detail["followUpTests"],
                                    *(detail.get("followUpMonitoring") or [])]]),
        "procedures": [p for p in [*advised, *linked] if p],
        "followUp": [p for p in (first, interval) if p],
        "advice": _unique([line for line in [
            *_lines(detail["advice"]), *_lines(detail["generalInstructions"]),
            *map(plain, detail["precautions"]), *diet, *exercises] if line]),
        "redFlags": [t for t in map(plain, detail["redFlags"]) if t],
        "payment": [] if "payment" not in extras else consultation_payment(extras["payment"]),
    }


def _credentials(detail: dict, doctor) -> str:
    qualification = plain((doctor or {}).get("qualification"))
    specialization = plain(detail["context"]["doctorSpecialization"])
    q, sp = qualification.lower(), specialization.lower()
    if not q or q in sp:
        return specialization
    if not sp or sp in q:
        return qualification
    return f"{qualification} — {specialization}"


def _visit_line(detail: dict, doctor) -> str:
    context = detail["context"]
    registration = (doctor or {}).get("registration")
    return " · ".join(p for p in (
        plain(context["visitType"]), clock_time(context["startTime"]),
        f"Reg. {plain(registration)}" if _filled(registration) else plain(context["departmentName"]),
    ) if p)


def _sub_line(item: dict) -> str:
    return " · ".join(_unique([t for t in (plain(item["type"]), plain(item["route"]),
                                                plain(item["quantity"])) if t]))


def _printable_severity(severity, examination: str):
    if not severity:
        return None
    squash = lambda value: re.sub(r"\s+", " ", value.lower()).strip()
    measure = plain(severity["measure"])
    repeated = bool(measure) and squash(measure) in squash(examination)
    result = {"tier": plain(severity["tier"]) or None,
              "measure": None if repeated else measure or None,
              "scores": [t for t in map(plain, severity["scores"]) if t]}
    return result if result["tier"] or result["measure"] or result["scores"] else None


def build_view(detail: dict, extras: dict, template: str = "classic") -> dict:
    clinic, context, patient = extras["clinic"], detail["context"], detail["patient"]
    content = collect_content(detail, extras)
    department = plain(context["departmentName"]) or None
    severity = _printable_severity(extras.get("severity"), content["examination"])
    headline = " · ".join(p for p in (severity["tier"], severity["measure"]) if p) \
        if severity else ""
    scores = " · ".join(severity["scores"]) if severity else ""
    age = patient["patientAge"]
    return {
        "template": template,
        "title": f"{department.upper()} CONSULTATION" if department else "CONSULTATION",
        "subtitle": "CONSULTATION SUMMARY",
        "date": long_date(context["appointmentDate"]),
        "reference": plain(extras.get("reference")) if _filled(extras.get("reference")) else None,
        "branchName": plain(context["branchName"]),
        "clinic": {
            "clinicName": plain(clinic["clinicName"]),
            "tagline": plain(clinic["tagline"]) or None,
            "locality": plain(clinic["locality"]) or None,
            "website": plain(clinic["website"]) or None,
            "legalName": plain(clinic["legalName"]) or None,
            "logoUrl": clinic["logoUrl"],
            "primaryColor": clinic["primaryColor"],
            "secondaryColor": clinic["secondaryColor"],
            "accentColor": clinic["accentColor"],
            "consultantLabel": ("CONSULTANT DERMATOLOGISTS"
                                if re.search("dermatolog", department or "", re.I)
                                else "CONSULTANTS"),
            "consultants": [t for t in map(plain, clinic["consultants"]) if t],
            "addresses": [{"label": plain(a["label"]),
                           "lines": [t for t in map(plain, a["lines"]) if t]}
                          for a in clinic["addresses"][:2]],
        },
        "patient": {
            "name": plain(patient["patientName"]),
            "ageGender": " · ".join(p for p in (
                "" if age is None else f"{_num(age)} Y", plain(patient["patientGender"])) if p),
            "idLine": "  ·  ".join(p for p in (
                f"Patient ID {plain(patient['patientNumber'])}"
                if _filled(patient["patientNumber"]) else "",
                f"Blood group {plain(patient['bloodGroup'])}"
                if _filled(patient["bloodGroup"]) else "") if p),
            "vitals": _vitals(context["vitalsSummary"]),
        },
        "doctor": {
            "name": plain(context["doctorName"]),
            "credentials": _credentials(detail, extras.get("doctor")),
            "visitLine": _visit_line(detail, extras.get("doctor")),
            "signatureTitle": plain((extras.get("doctor") or {}).get("designation"))
            or plain(context["doctorSpecialization"]),
        },
        "chiefComplaint": plain(context["chiefComplaint"]),
        "diagnoses": [_diagnosis(line) for line in map(plain, detail["diagnosis"]) if line],
        "severity": {"headline": headline, "scores": scores} if headline or scores else None,
        "prescriptions": [{
            "medicine": plain(i["medication"]), "subLine": _sub_line(i), "dose": plain(i["dosage"]),
            "frequency": plain(i["frequency"]), "duration": plain(i["duration"]),
            "instructions": plain(i["instructions"])} for i in detail["items"]],
        "complicationNotice": content["redFlags"] or [DEFAULT_COMPLICATION_NOTICE],
        "content": content,
    }


# -- loading (appointments.service.ts loadConsultationSummary) -------------------------------

def _clean(value):
    return (value or "").strip() or None


def _letterhead(conn: Connection, tenant: str) -> dict:
    branding = repo.branding(conn, tenant)
    branches = repo.branches(conn, tenant)
    people = repo.consultants(conn, tenant)
    primary = branches[0] if branches else {}
    names = (" ".join(x for x in (p["firstName"], p["lastName"]) if x) for p in people)
    return {
        "clinicName": _clean(branding.get("appName")) or "Clinic",
        "tagline": _clean(branding.get("tagline")),
        "locality": " · ".join(x for x in (primary.get("city"), primary.get("state")) if x)
        or None,
        "website": _clean(branding.get("website")),
        "legalName": _clean(branding.get("metaTitle")),
        "primaryColor": _clean(branding.get("primaryColor")) or "#2596be",
        "secondaryColor": _clean(branding.get("secondaryColor")) or "#57668d",
        "accentColor": _clean(branding.get("accentColor")) or "#f59e0b",
        "consultants": [n for n in names if n][:4],
        "logoUrl": _clean(branding.get("logoUrl")),
        "addresses": [{
            "label": " · ".join(x for x in (b["city"], b["code"]) if x) or b["name"],
            "lines": [line for line in (
                ", ".join(x for x in (b["street"], b["city"]) if x),
                " ".join(x for x in (b["state"], b["zip"]) if x)) if line]} for b in branches],
    }


def _severity(conn: Connection, tenant: str, appointment: dict):
    grading = repo.diagnosis_grading(conn, tenant, appointment["id"])
    if grading and (grading["generatedText"] or grading["scores"]):
        return {
            "tier": "Severe" if grading["severeByDefinition"] else None,
            "measure": (grading["generatedText"] or "").strip() or None,
            "scores": [f"{s['field']} {_num(s['value'])}/{10 if s['kind'] == 'lesion' else 5}"
                       for s in grading["scores"] if _positive(_as_number(s.get("value")))]}
    latest = repo.latest_assessment(conn, tenant, appointment["patientId"], appointment["id"])
    if not latest:
        return None
    grade = None if latest["grade"] is None else float(latest["grade"])
    tier = latest["severityTier"][:1] + latest["severityTier"][1:].lower()
    return {"tier": tier,
            "measure": None if grade is None
            else f"{latest['gradeScale'] or 'Grade'} {_num(plain_number(grade))}".strip(),
            "scores": [latest["notes"]] if latest["notes"] else []}


def _as_number(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _doctor(conn: Connection, tenant: str, doctor_id):
    if not doctor_id:
        return None
    found = db.users(conn, [doctor_id]).get(doctor_id)
    profile = found and found["tenantId"] == tenant and found["profile"]
    if not profile:
        return None
    return {"qualification": _clean(profile["qualification"]),
            "registration": _clean(profile["licenseNo"]),
            "designation": _clean(profile["designation"])}


def _payment(conn: Connection, tenant: str, appointment_id: str):
    invoice = mapper.invoice_of(conn, tenant, appointment_id)
    if not invoice:
        return None
    number = lambda v: (lambda n: n if n == n and abs(n) != float("inf") else 0.0)(
        _as_number(v))
    return {"status": invoice["status"], "total": number(invoice["total"]),
            "amountPaid": number(invoice["amountPaid"]), "amountDue": number(invoice["amountDue"]),
            "paymentMethod": invoice["paymentMethod"], "currency": invoice["currency"] or "INR"}


def summary_view(conn: Connection, user, appointment_id: str, requested) -> dict:
    appointment = mapper.find(conn, user.tenant_id, appointment_id)
    detail = mapper.prescription_detail(appointment)
    tenant = user.tenant_id
    extras = {
        "clinic": _letterhead(conn, tenant),
        "payment": _payment(conn, tenant, appointment["id"]),
        "procedures": journey.procedures(conn, user, appointment_id),
        "reference": appointment["tokenNumber"],
        "severity": _severity(conn, tenant, appointment),
        "doctor": _doctor(conn, tenant, appointment["doctorId"]),
    }
    setting = repo.layout_setting(conn, tenant)
    stored = setting and setting["printTemplate"]
    template = requested if requested in PRINT_TEMPLATES else (
        stored if stored in PRINT_TEMPLATES else "classic")
    sections = (setting or {}).get("sections")
    hidden = {s for s in PRINTABLE_SECTIONS
              if isinstance(sections, dict) and isinstance(sections.get(s), dict)
              and sections[s].get("showInPrint") is False}
    detail, extras = omit_unprinted(detail, extras, hidden)
    return build_view(detail, extras, template)
