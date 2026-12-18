"""AiSearchService: the model turns a sentence into an intent; every figure comes from the
same branch- and doctor-scoped reads the screens use."""

import json
import logging
import re
from datetime import UTC, datetime
from urllib.parse import quote

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError
from app.modules.ai_search.entity.ai_search_entity import DEFAULT_MODEL, MAX_ROWS, TOOLS
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.billing.service import billing_dashboard_service as billing
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers

logger = logging.getLogger("klinivate")


def _failure(status: int | None, model: str) -> str:
    if status in (401, 403):
        return ("AI search could not authenticate with Anthropic. The API key is missing, expired,"
                " or was saved on a different environment — re-save it in Settings → AI"
                " Providers.")
    if status == 429:
        return "AI search is rate limited right now. Try again in a moment."
    if status == 404:
        return (f"The configured AI model ({model}) is not available on this key. Pick another"
                " model in Settings → AI Providers.")
    return "The AI service is unavailable right now. Keyword search still works."


def _call(key: str, body: dict) -> list:
    """The reply's content blocks."""
    try:
        reply = json.loads(providers.post(
            "https://api.anthropic.com/v1/messages",
            {"x-api-key": key, "anthropic-version": "2023-06-01"}, body))
        return reply["content"]
    except Exception as error:
        status = getattr(error, "status", None)
        logger.error("AI search call failed (status %s)", status or "unknown")
        raise ApiError(503, _failure(status, body["model"])) from None


def _answer(content: list) -> str:
    said = (b["text"].strip() for b in content if b.get("type") == "text")
    return "\n".join(s for s in said if s).strip()


def _text(value) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def _date(value) -> str | None:
    raw = _text(value)
    return raw if raw and re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw, re.ASCII) else None


def _tally(values) -> dict:
    counts: dict = {}
    for value in values:
        key = "unknown" if value is None else str(value)
        counts[key] = counts.get(key, 0) + 1
    return counts


def _joined(*parts) -> str:
    return " · ".join(str(p) for p in parts if p)


def _row(row_id, group: str, title, subtitle: str, url: str, badge=None) -> dict:
    row = {"id": row_id, "group": group, "title": title, "subtitle": subtitle}
    if badge is not None:
        row["badge"] = badge
    return {**row, "url": url}


def _appointments(request: Request, user: User, given: dict) -> tuple[dict, list]:
    start = _date(given.get("dateFrom"))
    end = _date(given.get("dateTo")) or start
    if not start or not end:
        return {"error": "no date range resolved"}, []
    filters = {"appointmentDate": [f"$gte:{start}", f"$lte:{end}"]}
    status = _text(given.get("status"))
    if status:
        filters["status"] = f"$eq:{status}"
    query = {"page": 1, "limit": 100, "sortBy": None, "searchBy": None, "search": None,
             "filter": filters, "path": ""}
    with request.app.state.engine.connect() as conn:
        # Every doctor's bookings, as on the shared calendar.
        items, meta, _ = reads.list_appointments(conn, request, user, query, None, True)
    doctor = (_text(given.get("doctorName")) or "").lower()
    matched = [i for i in items if doctor in (i["doctorName"] or "").lower()] if doctor else items
    total = meta.get("totalItems")
    return ({
        "intent": "appointments_lookup", "dateFrom": start, "dateTo": end,
        "doctor": _text(given.get("doctorName")), "status": status,
        # A doctor is matched within the one page, so say when that may be short.
        "count": len(matched) if doctor or total is None else total,
        "countIsExact": len(items) < 100 if doctor else True,
        "byStatus": _tally(i["status"] for i in matched),
        "byDoctor": _tally(i["doctorName"] for i in matched),
    }, [_row(i["id"], "appointments", i["patientName"],
             _joined(i["appointmentDate"], i["startTime"], i["doctorName"]),
             f"/opd/appointments?date={i['appointmentDate']}&appointmentId={i['id']}",
             i["status"]) for i in matched[:MAX_ROWS]])


def _queue(request: Request, user: User, given: dict) -> tuple[dict, list]:
    day = _date(given.get("date")) or datetime.now(UTC).date().isoformat()
    with request.app.state.engine.connect() as conn:
        queue = reads.queue(conn, request, user, {"appointmentDate": day})
    entries = queue.get("items") or []
    return ({"intent": "queue_status", "date": day, "waiting": len(entries),
             "byStatus": _tally(_text(e.get("status")) for e in entries)},
            [_row(_text(e.get("id")) or f"queue-{i}", "queue",
                  _text(e.get("patientName")) or "Patient",
                  _joined(_text(e.get("tokenNumber")), _text(e.get("doctorName"))),
                  "/opd/queue", _text(e.get("status")))
             for i, e in enumerate(entries[:MAX_ROWS])])


def _patients(request: Request, user: User, given: dict) -> tuple[dict, list]:
    search = _text(given.get("search")) or ""
    with request.app.state.engine.connect() as conn:
        found = reads.meta_patients(conn, user, {"q": search, "limit": MAX_ROWS})
    return ({"intent": "patients_lookup", "search": search, "count": len(found),
             "names": [p["fullName"] for p in found]},
            [_row(str(p["id"]), "patients", p["fullName"],
                  _joined(p["patientNumber"], p["phone"]),
                  "/patients/all-patients?search="
                  + quote(p["patientNumber"] or p["fullName"], safe="-_.!~*'()"))
             for p in found])


def _billing(request: Request, user: User, given: dict) -> tuple[dict, list]:
    figures = billing.dashboard(request.app.state.engine, user,
                                request.headers.get("x-active-branch-id"))
    return ({"intent": "billing_summary", **figures},
            [_row("billing-invoices", "invoices", "Open invoices", "Billing → Invoices",
                  "/billing/invoices")])


_INTENTS = {"appointments_lookup": _appointments, "queue_status": _queue,
            "patients_lookup": _patients, "billing_summary": _billing}


def search(request: Request, user: User, query: str) -> dict:
    question = query.strip()
    if not question:
        return {"answer": "", "intent": None, "results": []}
    with request.app.state.engine.connect() as conn:
        config = providers.config(conn)
    if not config["anthropicKey"]:
        raise ApiError(503, "AI search is not configured. Add an Anthropic API key in Settings"
                            " → AI Providers.")
    today = datetime.now(UTC).date().isoformat()
    system = "\n".join((
        "You answer questions about a clinic's own records inside its EMR.",
        f'Today is {today}. Resolve relative dates ("today", "aaj", "kal", "this week") against'
        " it.",
        "Pick exactly one tool when the question is about appointments, the live queue, patients,"
        " or billing. Do not guess numbers — every figure you state must come from a tool"
        " result.",
        "When a tool result arrives, answer in one or two short sentences, leading with the number"
        " the person asked for. A list of matching records is shown to them below your answer, so"
        " do not repeat the rows — just say what they are.",
        "Answer in the language the question was asked in: Hindi in Devanagari for Hindi,"
        " Hinglish for Hinglish, English for English.",
        "If the question is not about clinic records, say briefly what you can answer instead."
        " Never invent a figure.",
    ))
    base = {"model": config["anthropicModel"] or DEFAULT_MODEL, "system": system, "tools": TOOLS}
    asked = {"role": "user", "content": question}
    first = _call(config["anthropicKey"], {**base, "max_tokens": 2048, "messages": [asked]})
    use = next((b for b in first if b.get("type") == "tool_use"), None)
    if not use:
        return {"answer": _answer(first), "intent": None, "results": []}
    lookup = _INTENTS.get(use["name"])
    summary, rows = (lookup(request, user, use.get("input") or {}) if lookup
                     else ({"error": "unsupported question"}, []))
    second = _call(config["anthropicKey"], {**base, "max_tokens": 1024, "messages": [
        asked, {"role": "assistant", "content": first},
        {"role": "user", "content": [{
            "type": "tool_result", "tool_use_id": use["id"],
            "content": json.dumps(summary, ensure_ascii=False, separators=(",", ":"),
                                  default=str)}]}]})
    return {"answer": _answer(second), "intent": use["name"], "results": rows}
