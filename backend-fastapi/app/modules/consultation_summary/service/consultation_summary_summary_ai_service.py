"""The model side of the clinical summaries and the dosing suggestion: the prompts, the Anthropic
then Gemini calls with their usage metering, and the replies turned into the response shapes.

Ports clinical-summary.format.ts, patient-journey-summary.prompts.ts, medicine-dosing.format.ts
and the provider halves of appointment-clinical-summary / appointment-medicine-dosing.
"""

import json
import logging
import re
from datetime import UTC, datetime


from app.modules.ai_usage.service.ai_usage_record_service import record_usage
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.ipd_ai.service.ipd_ai_providers_service import HttpFailure

logger = logging.getLogger("klinivate")
DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-5"
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
GEMINI_URL = "https://generativelanguage.googleapis.com/{version}/models/{model}:generateContent"
DOSING_TOKENS = 600

SUMMARY_TITLES = ("Problems & diagnoses", "Medications", "Lab findings", "Procedures",
                  "Follow-up & plan")
LAB_TITLES = ("Abnormal results", "Trends", "Normal results", "Awaiting results")
PROCEDURE_TITLES = ("Done", "Upcoming", "Cancelled or not done", "Outcomes & notes")
INVOICE_TITLES = ("Outstanding", "Paid", "Waived or refunded", "What was billed")
STRUCTURED = {"lab-orders": LAB_TITLES, "procedures": PROCEDURE_TITLES,
              "invoices": INVOICE_TITLES}


# -- small helpers -------------------------------------------------------------------------

def _s(value) -> str:
    """A template-literal read of a value: null and undefined print as their names."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _text(value) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _day(value) -> str:
    return _text(value)[:10] if value else "undated"


def _joined(parts) -> str:
    return " ".join(_s(p) for p in parts if p)


def _titles(values) -> str:
    return ", ".join(f'"{title}"' for title in values)


# -- clinical summary prompt ---------------------------------------------------------------

_CONSULT_PREFIX = re.compile(r"^\s*Consult type:\s*[^•\n]*(?:•\s*)?", re.IGNORECASE)


def _clean_note(value) -> str:
    return _CONSULT_PREFIX.sub("", _text(value), count=1).strip()


def clinical_summary_prompt(patient: dict | None, prescriptions: list, notes: list,
                            lab_orders: list, procedures: list, procedure_notes: list) -> tuple:
    system = "\n".join([
        "You are a clinical assistant preparing a doctor for a consultation.",
        "Summarise the patient's record below. Use only what is given: never invent a diagnosis,"
        " result, dose or advice, and never recommend treatment.",
        "Reply with JSON only, no prose around it and no code fence, in exactly this shape:",
        '{"overview": string, "alerts": string[], "sections": [{"title": string, "points":'
        " string[]}]}",
        '"overview": one or two sentences — who the patient is and what they are being seen for.',
        '"alerts": what must not be missed — allergies, abnormal lab results with their values,'
        " and red flags. Empty array when there are none.",
        f'"sections": use only these titles, in this order, and leave out any with nothing to say:'
        f" {_titles(SUMMARY_TITLES)}.",
        "Each point is one short, specific line: name the medicine with its dose and frequency, the"
        " test with its value, the date where it matters. Merge repeats across visits into one"
        ' point (for example "AZR TAB 500 mg OD — prescribed on 3 visits since 08 Oct 2026").',
        "Say when a prescription was a draft that was never signed. Say when lab results are still"
        " pending; do not call a pending result normal.",
        "Plain clinical English. No markdown inside the strings.",
    ])
    lines: list[str] = []
    if patient:
        who = ", ".join(_s(p) for p in (
            f"{patient['age']} years" if patient.get("age") is not None else None,
            patient.get("gender")) if p)
        lines.append("PATIENT:")
        if who:
            lines.append(f"- {who}")
        if (patient.get("importantNotes") or "").strip():
            lines.append(f"- Important notes on file: {patient['importantNotes'].strip()}")
        lines.append("")
    if notes:
        lines.append("VISITS (newest first):")
        for note in notes:
            parts = [
                f"Complaint: {note['chiefComplaint']}" if note.get("chiefComplaint") else None,
                f"Symptoms: {'; '.join(note['symptoms'])}" if note.get("symptoms") else None,
                f"Allergies: {', '.join(note['allergies'])}" if note.get("allergies") else None,
                f"Examination: {note['examination']}" if note.get("examination") else None,
                f"Diagnosis: {', '.join(note['diagnosis'])}" if note.get("diagnosis") else None,
                f"Doctor's notes: {_clean_note(note.get('clinicalNotes'))}"
                if _clean_note(note.get("clinicalNotes")) else None,
                f"Follow-up: {note['followUpNotes']}" if note.get("followUpNotes") else None,
            ]
            parts = [p for p in parts if p]
            if parts:
                lines.append(f"- {_day(note.get('appointmentDate'))} with"
                             f" {_s(note.get('doctorName'))} | {' | '.join(parts)}")
        lines.append("")
    if prescriptions:
        lines.append("PRESCRIPTIONS (newest first):")
        for rx in prescriptions:
            date = _day(rx.get("visitDate") or rx.get("prescribedAt"))
            meds = "; ".join(m for m in (
                _joined([med.get("medication"), med.get("dosage"), med.get("frequency"),
                         med.get("duration"), med.get("route"),
                         f"({med['instructions']})" if med.get("instructions") else None])
                for med in rx.get("medications") or []) if m)
            advice = f" | Advice: {rx['advice']}" if rx.get("advice") else ""
            draft = "" if rx.get("isSigned") else " [DRAFT, not signed]"
            lines.append(f"- {date} by {_s(rx.get('doctorName'))}{draft} | Medications:"
                         f" {meds or 'none'}{advice}")
        lines.append("")
    if lab_orders:
        lines.append("LAB REPORTS:")
        for order in lab_orders:
            tests = order.get("tests") or []
            names = ", ".join(t["testName"] for t in tests if t.get("testName"))
            abnormal = [
                f"{t.get('testName')}/{r.get('paramName')}: {_s(r.get('value'))}"
                f" {_s(r.get('unit'))} ({r.get('flag')}, ref {_s(r.get('refRange'))})"
                for t in tests for r in t.get("results") or []
                if r.get("flag") and str(r["flag"]).lower() != "normal"]
            has_results = any(t.get("results") for t in tests)
            if abnormal:
                result = f" | ABNORMAL: {'; '.join(abnormal)}"
            elif has_results:
                result = " | all results normal"
            else:
                result = f" | status: {order.get('status') or 'pending'} (results pending)"
            lines.append(f"- {_day(order.get('orderDate'))} | Tests: {names or 'n/a'}{result}")
        lines.append("")
    if procedures:
        lines.append("PROCEDURES:")
        for procedure in procedures:
            cases = ", ".join(f"{c.get('procedureName')} ({c.get('status')})".strip()
                              for c in procedure.get("scheduledCases") or [])
            lines.append(f"- {_day(procedure.get('scheduledDate'))}"
                         f" {_s(procedure.get('displayName'))}{' — ' + cases if cases else ''}")
        lines.append("")
    if procedure_notes:
        lines.append("PROCEDURES / INSTRUCTIONS NOTED BY THE DOCTOR:")
        for note in procedure_notes:
            planned = (f" | Procedures: {', '.join(note['plannedProcedures'])}"
                       if note.get("plannedProcedures") else "")
            instructions = ((note.get("procedureInstructions") or "").strip())
            instructions = f" | Instructions: {instructions}" if instructions else ""
            lines.append(f"- {_day(note.get('consultationDate'))} by"
                         f" {_s(note.get('doctorName'))}{planned}{instructions}")
    return system, "\n".join(lines).strip()


# -- section prompts -----------------------------------------------------------------------

SHARED_RULES = ("Do not invent data, diagnoses, or advice beyond what is provided. Use plain"
                " clinical language. Output plain text only (no markdown headings or bullet"
                " symbols).")
_SHAPE = ('{"overview": string, "alerts": string[], "sections": [{"title": string, "points":'
          " string[]}]}")


def _rx_prompt(items: list) -> tuple:
    system = " ".join([
        "You are a clinical assistant helping a doctor during a consultation.",
        "Write a concise, factual narrative (4-8 sentences) of this patient's prescribing history.",
        "Highlight medications taken repeatedly or long-term, dose changes over time, and any drug"
        " that was started and then stopped.", SHARED_RULES])
    lines = ["PRESCRIPTIONS (most recent first):"]
    for rx in items:
        diagnosis = f" | Diagnosis: {', '.join(rx['diagnosis'])}" if rx.get("diagnosis") else ""
        meds = "; ".join(m for m in (
            " ".join(_s(p) for p in (med.get("medication"), med.get("dosage"),
                                     med.get("frequency"), med.get("duration")) if p)
            for med in rx.get("medications") or []) if m)
        lines.append(f"- {_day(rx.get('prescribedAt'))} by {_s(rx.get('doctorName'))}{diagnosis}"
                     f" | Medications: {meds or 'none recorded'}")
    return system, "\n".join(lines).strip()


def _doctors_prompt(items: list) -> tuple:
    system = " ".join([
        "You are a clinical assistant helping a doctor during a consultation.",
        "Write a concise, factual narrative (3-6 sentences) of this patient's care team over time.",
        "Note which clinicians and specialities the patient sees most, whether care is continuous"
        " with one doctor or spread across many, and any speciality seen only once.",
        SHARED_RULES])
    lines = ["TREATING DOCTORS:"]
    for doctor in items:
        speciality = ", ".join(_s(p) for p in (doctor.get("designation"),
                                               doctor.get("specialization")) if p)
        departments = (f" | Departments: {', '.join(doctor['departments'])}"
                       if doctor.get("departments") else "")
        lines.append(f"- {_s(doctor.get('doctorName'))}{f' ({speciality})' if speciality else ''}"
                     f"{departments} | Visits: {_s(doctor.get('visitCount'))} | First:"
                     f" {_day(doctor.get('firstVisit'))} | Last: {_day(doctor.get('lastVisit'))}")
    return system, "\n".join(lines).strip()


def _notes_prompt(items: list) -> tuple:
    system = " ".join([
        "You are a clinical assistant helping a doctor during a consultation.",
        "Write a concise, factual narrative (5-10 sentences) of this patient's consultation"
        " history from the visit notes.",
        "Trace how the presenting complaints evolved across visits, carry forward any recorded"
        " allergies, and group recurring symptoms or diagnoses.", SHARED_RULES])
    lines = ["CONSULTATION NOTES (most recent first):"]
    for note in items:
        parts = [f"- {_day(note.get('appointmentDate'))} by {_s(note.get('doctorName'))}"
                 f" ({_s(note.get('departmentName'))})"]
        if note.get("chiefComplaint"):
            parts.append(f"Chief complaint: {note['chiefComplaint']}")
        if note.get("symptoms"):
            parts.append(f"Symptoms: {', '.join(note['symptoms'])}")
        if note.get("diagnosis"):
            parts.append(f"Diagnosis: {', '.join(note['diagnosis'])}")
        if note.get("allergies"):
            parts.append(f"Allergies: {', '.join(note['allergies'])}")
        if note.get("clinicalNotes"):
            parts.append(f"Clinical notes: {note['clinicalNotes']}")
        if note.get("followUpNotes"):
            parts.append(f"Follow-up: {note['followUpNotes']}")
        lines.append(" | ".join(parts))
    return system, "\n".join(lines).strip()


def _tidy(line: str) -> str:
    return re.sub(r"\s+\|", " |", line)


def _lab_prompt(items: list) -> tuple:
    system = "\n".join([
        "You are a clinical assistant reading a patient's laboratory history for the doctor in"
        " front of them.",
        "Use only the results given. Never invent a value, never interpret beyond what the flag and"
        " reference range say, and never call a result normal when it is still awaited.",
        "Reply with JSON only, no prose around it and no code fence, in exactly this shape:",
        _SHAPE,
        '"overview": one or two sentences — how many reports, over what period, and the headline'
        " finding.",
        '"alerts": results flagged High, Low or Critical, each as "Parameter value unit (flag, ref'
        ' range) — test, date". Empty array when there are none.',
        f'"sections": use only these titles, in this order, and leave out any with nothing to say:'
        f" {_titles(LAB_TITLES)}.",
        '"Abnormal results": every out-of-range result with its value, unit, flag, reference range,'
        " test and date.",
        '"Trends": a parameter measured more than once — its values in date order and whether it'
        " is rising, falling or steady. Leave out when nothing was repeated.",
        '"Normal results": the tests that came back within range, grouped by test, one line each'
        " — not every parameter.",
        '"Awaiting results": orders or tests with no results yet, and their status.',
        "Plain clinical English. No markdown inside the strings.",
    ])
    lines = ["LAB REPORTS (most recent first):"]
    for order in items:
        priority = (f" | Priority: {order['priority']}"
                    if order.get("priority") and order["priority"] != "Routine" else "")
        doctor = f" | Ordered by {order['doctorName']}" if order.get("doctorName") else ""
        lines.append(f"- Order {_s(order.get('id'))} | {_day(order.get('orderDate'))} | Status:"
                     f" {_s(order.get('status'))}{priority}{doctor}")
        for test in order.get("tests") or []:
            results = test.get("results") or []
            if not results:
                lines.append(f"  - {_s(test.get('testName'))}: no results yet"
                             f" ({_s(test.get('status'))})")
                continue
            lines.append(f"  - {_s(test.get('testName'))}:")
            for result in results:
                unit = result.get("unit")
                lines.append(_tidy(
                    f"    - {_s(result.get('paramName'))}: {result.get('value') or chr(0x2014)}"
                    f" {'' if unit is None else unit} | flag {result.get('flag') or 'not set'}"
                    f" | ref {result.get('refRange') or 'not given'}"))
        if (order.get("clinicalNotes") or "").strip():
            lines.append(f"  - Clinical notes: {order['clinicalNotes'].strip()}")
    return system, "\n".join(lines).strip()


def _procedures_prompt(items: list) -> tuple:
    system = "\n".join([
        "You are a clinical assistant reading a patient's procedure history for the doctor in"
        " front of them.",
        "Use only what is given. Never invent a procedure, a result or a complication, and never"
        " recommend treatment.",
        "Reply with JSON only, no prose around it and no code fence, in exactly this shape:",
        _SHAPE,
        '"overview": one or two sentences — which procedures, how many sittings, over what'
        " period.",
        '"alerts": complications, and anything noted as needing attention. Empty array when there'
        " are none.",
        f'"sections": use only these titles, in this order, and leave out any with nothing to say:'
        f" {_titles(PROCEDURE_TITLES)}.",
        '"Done": sittings checked out — the procedure, the date, the room. Merge repeats'
        ' ("Chemical Peel — 3 sittings, 01 Sep to 10 Oct").',
        '"Upcoming": sittings still scheduled or in progress, with their date and time.',
        '"Cancelled or not done": cancelled and not-available sittings, with the date.',
        '"Outcomes & notes": what was recorded after a sitting — outcome, post-procedure notes'
        " — with the date.",
        "Plain clinical English. No markdown inside the strings.",
    ])
    lines = ["PROCEDURE SITTINGS (most recent first):"]
    for p in items:
        facts = [f"{label}: {p[key]}" for label, key in (
            ("Category", "category"), ("Package", "packageName"), ("Room", "roomLabel"),
            ("Doctor", "doctorName"), ("Consent", "consentStatus"), ("Outcome", "outcome"),
            ("Complications", "complications"), ("Post-op", "postOpNotes"),
            ("Notes", "procedureNotes")) if p.get(key)]
        cases = p.get("scheduledCases") or []
        status = p.get("status") or (cases[0].get("status") if cases else None) or "unknown"
        tail = f" | {' | '.join(facts)}" if facts else ""
        lines.append(_tidy(f"- {_day(p.get('scheduledDate'))} {p.get('scheduledTime') or ''}"
                           f" | {_s(p.get('displayName'))} | Status: {status}{tail}"))
    return system, "\n".join(lines).strip()


def _line_item(line: dict) -> str:
    qty = f" x{line['qty']}" if line.get("qty") and line["qty"] != 1 else ""
    kind = f" ({line['serviceType']})" if line.get("serviceType") else ""
    return f"{_s(line.get('description'))}{qty} = {_s(line.get('amount'))}{kind}"


def _payment(pay: dict) -> str:
    state = f" [{pay['status']}]" if pay.get("status") and pay["status"] != "success" else ""
    return (f"{_s(pay.get('amount'))} by {_s(pay.get('method'))} on"
            f" {_day(pay.get('paidAt'))}{state}")


def _invoices_prompt(items: list) -> tuple:
    system = "\n".join([
        "You are a billing assistant reviewing a patient's account for a clinic user.",
        "Use only the figures given; never invent an amount or a payment. This is a financial"
        " summary — no clinical interpretation.",
        "Reply with JSON only, no prose around it and no code fence, in exactly this shape:",
        _SHAPE,
        '"overview": one or two sentences — how many invoices, the total billed, paid and still'
        " due.",
        '"alerts": amounts still due, overdue invoices (due date passed) and partly paid ones, each'
        " with the invoice number and amount. Empty array when there are none.",
        f'"sections": use only these titles, in this order, and leave out any with nothing to say:'
        f" {_titles(INVOICE_TITLES)}.",
        '"Outstanding": each invoice with money due — number, date, amount due, due date.',
        '"Paid": paid invoices — number, date, amount, and how it was paid (split across modes'
        " when it was).",
        '"Waived or refunded": waivers with their reason, and refunds.',
        '"What was billed": the services billed, grouped (consultations, procedures, lab,'
        " medicines), with amounts.",
        'Write amounts with the currency, e.g. "INR 1,200". Plain English. No markdown inside the'
        " strings.",
    ])
    lines = ["INVOICES (most recent first):"]
    for inv in items:
        items_text = "; ".join(_line_item(line) for line in inv.get("lineItems") or [])
        payments = "; ".join(_payment(pay) for pay in inv.get("payments") or [])
        subtotal = inv.get("subtotal") if inv.get("subtotal") is not None else inv.get("total")
        discount = inv.get("discount") if inv.get("discount") is not None else 0
        tax = inv.get("tax") if inv.get("tax") is not None else 0
        if items_text:
            items_part = f"Items: {items_text}"
        elif inv.get("itemNames"):
            items_part = f"Items: {', '.join(inv['itemNames'])}"
        else:
            items_part = None
        refund = inv.get("refundStatus")
        parts = [
            f"{_day(inv.get('invoiceDate'))} | {_s(inv.get('invoiceNumber'))} | Status:"
            f" {_s(inv.get('status'))}",
            f"Total: {_s(inv.get('currency'))} {_s(inv.get('total'))} (subtotal {_s(subtotal)},"
            f" discount {_s(discount)}, tax {_s(tax)})",
            f"Paid: {_s(inv.get('amountPaid'))} | Due: {_s(inv.get('amountDue'))}",
            f"Due date: {_day(inv['dueDate'])}" if inv.get("dueDate") else None,
            (f"WAIVED{': ' + inv['waivedReason'] if inv.get('waivedReason') else ''}"
             if inv.get("waived") else None),
            f"Refund: {refund}" if refund and refund != "none" else None,
            items_part,
            f"Payments: {payments}" if payments else None,
        ]
        lines.append(f"- {' | '.join(p for p in parts if p)}")
    return system, "\n".join(lines).strip()


def section_prompt(section: str, items: list) -> tuple:
    return {"prescriptions": _rx_prompt, "doctors": _doctors_prompt, "notes": _notes_prompt,
            "lab-orders": _lab_prompt, "procedures": _procedures_prompt,
            "invoices": _invoices_prompt}[section](items)


# -- summary reply -------------------------------------------------------------------------

def _strings(value) -> list[str]:
    if not isinstance(value, list):
        return []
    return [s for s in ((item.strip() if isinstance(item, str) else "") for item in value) if s]


def _plain(overview: str, alerts: list, sections: list) -> str:
    blocks = []
    if overview:
        blocks.append(overview)
    if alerts:
        blocks.append("\n".join(["Alerts:", *[f"- {a}" for a in alerts]]))
    for section in sections:
        blocks.append("\n".join([f"{section['title']}:", *[f"- {p}" for p in section["points"]]]))
    return "\n\n".join(blocks)


def parse_summary(reply: str, titles=SUMMARY_TITLES) -> dict:
    """parseClinicalSummaryResponse: the sectioned summary, or the text as the overview."""
    raw = reply.strip()
    body = re.sub(r"\s*```$", "", re.sub(r"^```(?:json)?\s*", "", raw, flags=re.IGNORECASE)).strip()
    start, end = body.find("{"), body.rfind("}")
    if start >= 0 and end > start:
        try:
            data = json.loads(body[start:end + 1])
            if not isinstance(data, dict):
                raise ValueError
            order = {title.lower(): i for i, title in enumerate(titles)}
            sections = []
            for section in data.get("sections") if isinstance(data.get("sections"), list) else []:
                section = section if isinstance(section, dict) else {}
                title = section["title"].strip() if isinstance(section.get("title"), str) else ""
                points = _strings(section.get("points"))
                if title and points:
                    sections.append({"title": title, "points": points})
            sections.sort(key=lambda s: order.get(s["title"].lower(), 99))
            overview = data["overview"].strip() if isinstance(data.get("overview"), str) else ""
            alerts = _strings(data.get("alerts"))
            if overview or alerts or sections:
                return {"overview": overview, "alerts": alerts, "sections": sections,
                        "summary": _plain(overview, alerts, sections)}
        except ValueError:
            pass
    return {"overview": raw, "alerts": [], "sections": [], "summary": raw}


# -- providers -----------------------------------------------------------------------------

def _gemini_report_model(engine) -> str:
    with engine.connect() as conn:
        stored = repo.gemini_report_model(conn)
    return (stored or "").strip() or providers._env("GEMINI_REPORT_MODEL") or DEFAULT_GEMINI_MODEL


class Meter:
    """One usage event per provider attempt, as the NestJS services' `meter` writes it."""

    def __init__(self, engine, user, request_id, feature: str, purpose: str, appointment_id: str,
                 patient_id: str | None):
        self.engine = engine
        self.common = {
            "tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
            "requestId": request_id, "feature": feature, "purpose": purpose,
            "sourceModule": "appointments", "sourceEntityType": "appointment",
            "sourceEntityId": appointment_id, "appointmentId": appointment_id,
            "patientId": patient_id}

    def __call__(self, started: datetime, **fields) -> None:
        record_usage(self.engine, {**self.common, "startedAt": started,
                                   "completedAt": datetime.now(UTC), **fields})


def try_anthropic(engine, config: dict, meter: Meter, system: str, prompt: str,
                  max_tokens: int | None = None) -> dict | None:
    if not config["anthropicKey"]:
        return None
    model = config["anthropicModel"] or DEFAULT_ANTHROPIC_MODEL
    tokens = max_tokens or max(1024, providers._leading_int(config["maxTokens"] or "4096", 4096))
    started = datetime.now(UTC)
    base = {"provider": "anthropic", "model": model, "operation": "messages.create"}
    try:
        reply = json.loads(providers.post(
            "https://api.anthropic.com/v1/messages",
            {"x-api-key": config["anthropicKey"], "anthropic-version": "2023-06-01"},
            {"model": model, "max_tokens": tokens, "system": system,
             "messages": [{"role": "user", "content": [{"type": "text", "text": prompt}]}]}))
        words = "\n".join(
            b["text"] if isinstance(b, dict) and b.get("type") == "text"
            and isinstance(b.get("text"), str) else "" for b in reply.get("content") or []).strip()
        used = reply.get("usage") or {}
        inputs, outputs = used.get("input_tokens") or 0, used.get("output_tokens") or 0
        meter(started, **base, inputTokens=inputs, outputTokens=outputs,
              totalTokens=inputs + outputs, status="success" if words else "failed")
        return {"text": words, "model": model, "provider": "anthropic"} if words else None
    except (HttpFailure, OSError, ValueError, AttributeError) as error:
        logger.warning("Anthropic call failed: %s", type(error).__name__)
        meter(started, **base, status="failed", errorCategory="provider_error")
        return None


def try_gemini(engine, config: dict, meter: Meter, system: str, prompt: str,
               mime: str) -> dict | None:
    if not config["geminiKey"]:
        return None
    model = _gemini_report_model(engine)
    version = config["geminiVersion"] or "v1beta"
    started = datetime.now(UTC)
    base = {"provider": "gemini", "model": model, "operation": "generateContent",
            "apiVersion": version}
    try:
        reply = json.loads(providers.post(
            GEMINI_URL.format(version=version, model=model),
            {"x-goog-api-key": config["geminiKey"]},
            {"contents": [{"role": "user", "parts": [{"text": f"{system}\n\n{prompt}"}]}],
             "generationConfig": {"temperature": 0.2, "responseMimeType": mime}}))
        words = "".join(
            part["text"] if isinstance(part.get("text"), str) else ""
            for candidate in reply.get("candidates") or []
            for part in (candidate.get("content") or {}).get("parts") or []).strip()
        usage = reply.get("usageMetadata") or {}
        meter(started, **base, inputTokens=usage.get("promptTokenCount") or 0,
              outputTokens=usage.get("candidatesTokenCount") or 0,
              totalTokens=usage.get("totalTokenCount") or 0,
              status="success" if words else "failed")
        return {"text": words, "model": model, "provider": "gemini"} if words else None
    except (HttpFailure, OSError, ValueError, AttributeError) as error:
        logger.warning("Gemini call failed: %s", type(error).__name__)
        meter(started, **base, status="failed", errorCategory="provider_error")
        return None


def summarise(engine, meter: Meter, system: str, prompt: str) -> dict | None:
    """Anthropic first, Gemini when it gave nothing; {summary, model, provider} or None."""
    with engine.connect() as conn:
        config = providers.config(conn)
    reply = (try_anthropic(engine, config, meter, system, prompt)
             or try_gemini(engine, config, meter, system, prompt, "text/plain"))
    if not reply:
        return None
    return {"summary": reply["text"], "model": reply["model"], "provider": reply["provider"]}


# -- dosing --------------------------------------------------------------------------------

FREQUENCIES = ("1-0-1", "1-1-1", "1-0-0", "0-0-1", "1-1-0", "0-1-1", "0-1-0", "1-0-0-1",
               "1-1-1-1", "1/2-0-1/2", "1/2-1/2-1/2", "1/2-0-0", "0-0-1/2", "OD", "BD", "TDS",
               "QID", "SOS", "Q4H", "Q6H", "Q8H", "HS", "STAT", "Alternate day", "Twice a week",
               "Once a week")
TIMINGS = ("After Meal", "Before Meal", "Empty Stomach", "With Food", "At Bedtime")
ALIASES = {"once daily": "OD", "once a day": "OD", "twice daily": "BD", "twice a day": "BD",
           "bid": "BD", "thrice daily": "TDS", "three times a day": "TDS",
           "three times daily": "TDS", "tid": "TDS", "four times a day": "QID",
           "four times daily": "QID", "as needed": "SOS", "prn": "SOS", "at bedtime": "HS",
           "alternate days": "Alternate day", "twice weekly": "Twice a week",
           "once weekly": "Once a week", "weekly": "Once a week"}
FORM_WORDS = re.compile(
    r"\b(tab|tablet|cap|capsule|softgel|syrup|suspension|elixir|drops?|injection|inj|ampoule|vial"
    r"|cream|ointment|gel|lotion|solution|serum|face\s*wash|wash|sunscreen|shampoo|soap|foam"
    r"|powder|sachet|granules?|spray|inhaler|rotacap|respule|suppository|patch|lozenge|mouthwash"
    r"|paste)s?\b", re.IGNORECASE)


def pharmacy_form(medicine: dict) -> str | None:
    form = (medicine.get("dosageForm") or "").strip()
    if form:
        return form
    category = (medicine.get("category") or "").strip()
    return category if category and FORM_WORDS.search(category) else None


STOCKED = " (as stocked in this clinic's pharmacy)"


def _one_line(value) -> str:
    return re.sub(r"\s+", " ", value or "").strip()[:200]


def dosing_prompt(medicine: str, generic, strength, form, from_pharmacy: bool, diagnoses,
                  age, gender) -> tuple:
    system = "\n".join([
        "You are a prescribing assistant inside an Indian OPD EMR. A doctor has just added one"
        " medicine to a prescription.",
        "Suggest the usual dose, frequency, timing and duration for THIS medicine in THIS dosage"
        " form, for this patient.",
        "The doctor reviews and edits every value, so give the common standard regimen, not an"
        " exhaustive one.",
        "",
        "Rules:",
        '- The dose unit must match the form: tablets/capsules by count ("1 tablet"),'
        ' syrups/suspensions/solutions in ml ("5 ml"), drops by count ("2 drops"), inhalers in'
        " puffs, sachets by count, injections by count or as written,"
        " creams/gels/ointments/lotions/shampoos/face washes as an application"
        ' ("Thin layer", "Apply on affected area", "1 application").',
        f"- frequency must be exactly one of: {', '.join(FREQUENCIES)}.",
        f'- timing must be one of: {", ".join(TIMINGS)} - or "" when meals do not matter'
        " (topicals, shampoos, eye/ear drops, inhalers).",
        '- duration is "<number> Days", "<number> Weeks" or "<number> Months" (singular for 1,'
        ' e.g. "1 Week").',
        '- instructions: one short practical line for this form (e.g. "Shake well before use",'
        ' "Leave on scalp for 5 minutes, then rinse"), or "".',
        "- Child doses depend on age; when the age is unknown, assume an adult.",
        "- When the form is marked as stocked in the pharmacy, it is how this clinic dispenses the"
        " item: dose it in that form even if the name suggests another.",
        "- If the name is not a recognisable medicine, still answer from the form alone.",
        "- alternatives: up to 3 other sensible values per field, most likely first, never"
        " repeating the main value.",
        "",
        "Reply with ONLY this JSON, no prose and no code fence:",
        '{"dosage":"","frequency":"","timing":"","duration":"","instructions":"","alternatives":'
        '{"dosage":[],"frequency":[],"timing":[],"duration":[]}}',
    ])
    lines = [
        f"Medicine: {_one_line(medicine)}",
        f"Generic: {_one_line(generic)}" if generic else None,
        f"Strength: {_one_line(strength)}" if strength else None,
        (f"Form: {_one_line(form)}{STOCKED if from_pharmacy else ''}"
         if _one_line(form) else "Form: not stated - infer it from the name"),
        f"Patient age: {age} years" if age is not None else None,
        f"Patient gender: {_one_line(gender)}" if gender else None,
        (f"Diagnoses this visit: {'; '.join(d for d in map(_one_line, diagnoses) if d)}"
         if diagnoses else None),
    ]
    return system, "\n".join(line for line in lines if line)


def _field(value, limit: int = 120) -> str:
    return re.sub(r"\s+", " ", value).strip()[:limit] if isinstance(value, str) else ""


def normalise_frequency(value: str) -> str:
    key = value.strip().lower()
    if not key:
        return ""
    known = next((c for c in FREQUENCIES if c.lower() == key), None)
    return known or ALIASES.get(key) or value.strip()


def normalise_timing(value: str) -> str:
    key = value.strip().lower()
    return next((c for c in TIMINGS if c.lower() == key), "")


def normalise_duration(value: str) -> str:
    found = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(day|days|week|weeks|month|months)",
                         value.strip(), re.IGNORECASE)
    if not found:
        return value.strip()
    amount = found[1]
    unit = re.sub(r"s$", "", found[2].lower()).capitalize()
    return f"{amount} {unit if float(amount) == 1 else unit + 's'}"


def _alternatives(value, normalise, main: str) -> list[str]:
    if not isinstance(value, list):
        return []
    seen, result = {main.lower()}, []
    for item in value:
        nxt = normalise(_field(item))
        if not nxt or nxt.lower() in seen:
            continue
        seen.add(nxt.lower())
        result.append(nxt)
        if len(result) >= 3:
            break
    return result


def parse_dosing(reply: str) -> dict | None:
    start, end = reply.find("{"), reply.rfind("}")
    if not (start >= 0 and end > start):
        return None
    try:
        data = json.loads(reply[start:end + 1])
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    alt = data.get("alternatives") if isinstance(data.get("alternatives"), dict) else {}
    dosage = _field(data.get("dosage"))
    frequency = normalise_frequency(_field(data.get("frequency")))
    timing = normalise_timing(_field(data.get("timing")))
    duration = normalise_duration(_field(data.get("duration")))
    suggestion = {
        "dosage": dosage, "frequency": frequency, "timing": timing, "duration": duration,
        "instructions": _field(data.get("instructions"), 200),
        "alternatives": {
            "dosage": _alternatives(alt.get("dosage"), lambda v: v, dosage),
            "frequency": _alternatives(alt.get("frequency"), normalise_frequency, frequency),
            "timing": _alternatives(alt.get("timing"), normalise_timing, timing),
            "duration": _alternatives(alt.get("duration"), normalise_duration, duration)}}
    return suggestion if dosage or frequency or duration else None


def dosing(engine, meter: Meter, system: str, prompt: str) -> dict | None:
    """Each provider in turn until one gives a usable suggestion."""
    with engine.connect() as conn:
        config = providers.config(conn)
    for attempt in (
            lambda: try_anthropic(engine, config, meter, system, prompt, DOSING_TOKENS),
            lambda: try_gemini(engine, config, meter, system, prompt, "application/json")):
        reply = attempt()
        suggestion = parse_dosing(reply["text"]) if reply else None
        if reply and suggestion:
            return {**suggestion, "provider": reply["provider"], "model": reply["model"]}
    return None
