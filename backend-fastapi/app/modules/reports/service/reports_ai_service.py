"""AiReportsService: report chat threads answered from pseudonymised report data.

Patient names and references never leave the server: the model sees PATIENT_1 and the
like, and they are put back into its tables afterwards.
"""

import json
import logging
import re
import time
from datetime import UTC, datetime

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.modules.ai_usage.service.ai_usage_record_service import record_usage
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.reports.repository import reports_ai_repository as repo
from app.modules.reports.service import reports_service as service
from app.modules.reports.entity.reports_entity import PERIODS, REPORT_TYPES
from app.modules.settings.service.ai import SCOPES, reporting_row

logger = logging.getLogger("klinivate")

NEW_TITLE = "New AI report chat"
NOT_GENERATED = "Unable to generate AI report response"
TOOL = "get_report_context"
TOOL_ROUNDS = 2
KEYWORDS = {
    "overview": ("overview", "summary", "overall", "kpi", "performance"),
    "revenue": ("revenue", "billing", "invoice", "payment", "collection", "refund"),
    "patients": ("patient", "registration", "demographic", "returning"),
    "appointments": ("appointment", "booking", "no-show", "cancelled", "doctor"),
    "lab": ("lab", "test", "sample", "tat", "diagnostic"),
    "pharmacy": ("pharmacy", "medicine", "pos", "stock", "sale"),
    "procedures": ("procedure", "surgery", "room", "case"),
    "communications": ("call", "ticket", "communication", "support"),
    "audit": ("audit", "activity", "login", "change", "event"),
}
_SENSITIVE = re.compile(
    "(patient|name|email|phone|mobile|address|dob|birth|document|note|id|identifier|avatar"
    "|contact|policy|code|number|reference|token|sample|ip)", re.I)
_MASKS = tuple(re.compile(pattern, flags) for pattern, flags in (
    (r"\b[^\s@]+@[^\s@]+\.[^\s@]+\b", re.ASCII),
    (r"\b(?:\+?\d[\d\s().-]{7,}\d)\b", re.ASCII),
    (r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.ASCII | re.I),
    (r"\b[A-Z]{2,}[A-Z0-9]*-[A-Z0-9-]*\d[A-Z0-9-]*\b", re.ASCII),
))
_REWORDS = tuple((re.compile(rf"\b{old}\b", re.I | re.ASCII), new) for old, new in (
    (r"IP\s+addresses", "network labels"), (r"IP\s+address", "network label"),
    ("addresses", "locations"), ("address", "location")))
_REF_KEY = re.compile("patientRef|appointmentRef|bookingRef")
_REF_VALUE = re.compile(r"(?:PATIENT|APPT|BOOKING)_[0-9]+")
_REVEALS = (("patientRef", ("patientName", "patientNumber")),
            ("appointmentRef", ("appointmentReference",)),
            ("bookingRef", ("bookingReference",)))
_REVEAL_COLUMNS = (("patientName", "Patient"), ("patientNumber", "Patient No."),
                   ("appointmentReference", "Appointment"), ("bookingReference", "Booking"))


# Threads

def _summary(row) -> dict:
    return {"id": str(row["id"]), "title": row["title"], "filters": row["filters"],
            "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"])}


def _message(row) -> dict:
    thread = str(row["threadId"])
    return {"id": str(row["id"]), "threadId": thread,
            **{key: row[key] for key in ("role", "content", "blocks", "citations",
                                         "followUpSuggestions", "metadata", "status")},
            "createdAt": iso_utc(row["createdAt"])}


def normalize_filters(given: dict) -> dict:
    report, period = given.get("report"), given.get("period")
    filters = {"report": report} if report in REPORT_TYPES else {}
    filters["period"] = period if period in PERIODS else "monthly"
    for key in ("dateFrom", "dateTo", "branchId", "departmentId", "doctorId", "status",
                "paymentMethod", "search"):
        if isinstance(given.get(key), str):
            filters[key] = given[key]
    return filters


def _title(value: str) -> str:
    return (re.sub(r"\s+", " ", value).strip() or NEW_TITLE)[:160]


def _find(conn, tenant_id: str, thread_id: str):
    found = repo.find_thread(conn, tenant_id, thread_id)
    if not found:
        raise not_found("AI report thread not found")
    return found


def list_threads(engine, user: User) -> list:
    with engine.connect() as conn:
        rows = repo.list_threads(conn, user.tenant_id)
    return [_summary(row) for row in rows]


def create_thread(engine, user: User, dto: dict) -> dict:
    title = dto.get("title")
    filters = dto.get("filters")
    with engine.begin() as conn:
        row = repo.insert_thread(conn, {
            "t": user.tenant_id, "u": user.id,
            "title": _title(NEW_TITLE if title is None else title),
            "filters": json.dumps(normalize_filters(filters or {}))})
    return {**_summary(row), "messages": []}


def get_thread(engine, user: User, thread_id: str) -> dict:
    with engine.connect() as conn:
        thread = _find(conn, user.tenant_id, thread_id)
        rows = repo.list_messages(conn, user.tenant_id, thread_id)
    return {**_summary(thread), "messages": [_message(row) for row in rows]}


def delete_thread(engine, user: User, thread_id: str) -> dict:
    with engine.begin() as conn:
        _find(conn, user.tenant_id, thread_id)
        repo.soft_delete_thread(conn, thread_id)
    return {"id": thread_id, "deleted": True}


def _save_message(conn, user: User, thread_id, author, role: str, content: str, blocks: list,
                  citations: list, suggestions: list, metadata: dict):
    return repo.insert_message(conn, {
        "t": user.tenant_id, "thread": thread_id, "author": author, "role": role,
        "content": content, "blocks": json.dumps(blocks), "citations": json.dumps(citations),
        "suggestions": json.dumps(suggestions),
        "metadata": json.dumps(metadata)})


# What the model is shown

def mask(value: str) -> str:
    for pattern in _MASKS:
        value = pattern.sub("[masked]", value)
    for pattern, replacement in _REWORDS:
        value = pattern.sub(replacement, value)
    return value


def _scrub(value):
    if isinstance(value, list):
        return [_scrub(item) for item in value[:40]]
    if isinstance(value, str):
        return mask(value)
    if isinstance(value, dict):
        return {key: _scrub(item) for key, item in value.items() if not _SENSITIVE.search(key)}
    return value


def _reveal_string(value) -> str | None:
    if isinstance(value, str):
        value = value.strip()
        return mask(value) if value and value != "--" else None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return None


def _new_ref(reveals: dict, prefix: str, shown: dict) -> str:
    ref = f"{prefix}_{sum(1 for key in reveals if key.startswith(prefix + '_')) + 1}"
    reveals[ref] = shown
    return ref


def _pseudonymise_row(row: dict, reveals: dict) -> dict:
    output = {}
    name = _reveal_string(row.get("patient") if row.get("patient") is not None
                          else row.get("customer"))
    number = _reveal_string(row.get("patientNumber"))
    if name or number:
        output["patientRef"] = _new_ref(reveals, "PATIENT", {
            "patientName": name if name is not None else "Unknown patient",
            "patientNumber": number if number is not None else "--"})
    for prefix, source, key in (("APPT", "appointmentRef", "appointmentReference"),
                                ("BOOKING", "bookingRef", "bookingReference")):
        shown = _reveal_string(row.get(source))
        if shown:
            output[source] = _new_ref(reveals, prefix, {key: shown})
    hidden = ("patient", "customer", "patientName", "patientNumber", "appointmentReference",
              "bookingReference")
    for key, value in row.items():
        if _REF_KEY.fullmatch(key) or key in hidden or _SENSITIVE.search(key):
            continue
        output[key] = _scrub(value)
    return output


def _pseudonymise(details: dict, reveals: dict) -> dict:
    return {**_scrub(details),
            "data": [_pseudonymise_row(row, reveals) for row in details["data"][:40]]}


def _lookback(filters: dict) -> dict:
    if filters.get("dateFrom") and filters.get("dateTo"):
        return {**filters, "period": "custom"}
    today = datetime.now(UTC).date()
    index = today.year * 12 + today.month - 6
    return {**filters, "period": "custom",
            "dateFrom": f"{index // 12:04d}-{index % 12 + 1:02d}-01",
            "dateTo": today.isoformat()}


def _context(engine, tenant_id: str, filters: dict, scopes: list, reveals: dict) -> list:
    items = []
    for scope in scopes:
        scoped = {**filters, "report": scope}
        earlier = _lookback(scoped)
        analytics = service.analytics(engine, tenant_id, scoped)
        details = service.details(engine, tenant_id, {**scoped, "page": 1, "limit": 10})
        past = service.analytics(engine, tenant_id, earlier)
        past_details = service.details(engine, tenant_id, {**earlier, "page": 1, "limit": 40})
        items.append({"scope": scope, "analytics": _scrub(analytics),
                      "details": _pseudonymise(details, reveals),
                      "lookbackAnalytics": _scrub(past),
                      "lookbackDetails": _pseudonymise(past_details, reveals)})
    return items


def _compact(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


_SHAPE = {
    "answer": "string",
    "blocks": [
        {"type": "stat_cards", "title": "string",
         "cards": [{"label": "string", "value": "string", "trend": "neutral"}]},
        {"type": "bar_chart", "title": "string", "xKey": "month", "yKeys": ["revenue"],
         "data": [{"month": "Jan", "revenue": 100}]},
        {"type": "table", "title": "string",
         "columns": [{"key": "patientRef", "label": "Patient Ref"},
                     {"key": "appointmentRef", "label": "Appointment Ref"},
                     {"key": "label", "label": "Label"}],
         "rows": [{"patientRef": "PATIENT_1", "appointmentRef": "APPT_1",
                   "label": "Aggregate or row detail"}]},
    ],
    "citations": [{"label": "Revenue analytics", "source": "reports:revenue"}],
    "followUpSuggestions": ["string"],
}


def build_prompt(question: str, items: list) -> str:
    return "\n".join((
        "You are an AI reporting assistant for a healthcare EMR.",
        "Answer only from the provided tenant-scoped report context.",
        "Rows can include pseudonymous patientRef, appointmentRef, and bookingRef values such as"
        " PATIENT_1, APPT_1, and BOOKING_1.",
        "When patient-level detail is requested, answer with table rows that use only the"
        " provided pseudonymous refs. Never invent refs.",
        "Do not refuse patient-level detail solely because names or identifiers are sensitive;"
        " the server will reveal authorized display fields after refs are returned.",
        "Never output real patient names, patient numbers, emails, phone numbers, addresses, DOB,"
        " notes, documents, raw IDs, UUIDs, booking display IDs, appointment display IDs, policy,"
        " token, or contact fields.",
        "Return only valid JSON. No markdown, no code fences, no explanations outside JSON.",
        "Supported block types are stat_cards, table, bar_chart, line_chart, area_chart,"
        " pie_chart.",
        "Use this exact response shape:",
        _compact(_SHAPE),
        "Question:",
        mask(question),
        "Report context:",
        _compact(items)[:80_000],
    ))


# Reading the reply

class _Invalid(Exception):
    pass


def _need(condition: bool) -> None:
    if not condition:
        raise _Invalid


def _str(value, maximum: int | None = None) -> str:
    _need(isinstance(value, str) and (maximum is None or len(value) <= maximum))
    return value


def _list(value, maximum: int | None = None) -> list:
    _need(isinstance(value, list) and (maximum is None or len(value) <= maximum))
    return value


def _obj(value) -> dict:
    _need(isinstance(value, dict))
    return value


def _record(value) -> dict:
    for cell in _obj(value).values():
        _need(cell is None or (isinstance(cell, (str, int, float)) and not isinstance(cell, bool)))
    return dict(value)


def _card(card) -> dict:
    card = _obj(card)
    result = {"label": _str(card.get("label"), 80), "value": _str(card.get("value"), 80)}
    if "trend" in card:
        _need(card["trend"] in ("up", "down", "neutral"))
        result["trend"] = card["trend"]
    for key, maximum in (("trendValue", 80), ("color", 40)):
        if key in card:
            result[key] = _str(card[key], maximum)
    return result


def _block(block) -> dict | None:
    """The block with only its known keys, or None when it does not fit any shape."""
    try:
        block = _obj(block)
        kind = block.get("type")
        head = {"type": kind, "title": _str(block.get("title"), 120)}
        if kind == "stat_cards":
            return {**head, "cards": [_card(c) for c in _list(block.get("cards"), 8)]}
        if kind == "table":
            columns = [{"key": _str(_obj(c).get("key")), "label": _str(c.get("label"))}
                       for c in _list(block.get("columns"), 8)]
            return {**head, "columns": columns,
                    "rows": [_record(r) for r in _list(block.get("rows"), 20)]}
        _need(kind in ("bar_chart", "line_chart", "area_chart", "pie_chart"))
        keys = [_str(k, 60) for k in _list(block.get("yKeys"), 4)]
        _need(bool(keys))
        return {**head, "xKey": _str(block.get("xKey"), 60), "yKeys": keys,
                "data": [_record(r) for r in _list(block.get("data"), 40)]}
    except _Invalid:
        return None


def _mask_cell(value):
    return mask(value) if isinstance(value, str) else value


def _sanitize(block: dict) -> dict:
    result = {**block, "title": mask(block["title"])}
    if block["type"] == "stat_cards":
        cards = []
        for card in block["cards"]:
            clean = {**card, "label": mask(card["label"]), "value": mask(card["value"])}
            if card.get("trendValue"):
                clean["trendValue"] = mask(card["trendValue"])
            else:
                clean.pop("trendValue", None)
            cards.append(clean)
        result["cards"] = cards
    elif block["type"] == "table":
        columns = [c for c in block["columns"] if _REF_KEY.fullmatch(c["key"])
                   or not (_SENSITIVE.search(c["key"]) or _SENSITIVE.search(c["label"]))]
        allowed = {c["key"] for c in columns}
        result["columns"] = [{"key": c["key"], "label": mask(c["label"])} for c in columns]
        result["rows"] = [{k: _mask_cell(v) for k, v in row.items() if k in allowed}
                          for row in block["rows"]]
    else:
        result["xKey"] = mask(block["xKey"])
        result["yKeys"] = [mask(k) for k in block["yKeys"]]
        result["data"] = [{mask(k): _mask_cell(v) for k, v in row.items()}
                          for row in block["data"]]
    return result


def _reveal_table(block: dict, reveals: dict) -> dict:
    columns = [c for c in block["columns"] if not _REF_KEY.fullmatch(c["key"])]
    rows = []
    for row in block["rows"]:
        shown = {}
        for ref_key, keys in _REVEALS:
            ref = row.get(ref_key)
            if isinstance(ref, str) and _REF_VALUE.fullmatch(ref):
                found = reveals.get(ref) or {}
                shown.update({k: found[k] for k in keys if found.get(k)})
        shown.update({k: _mask_cell(v) for k, v in row.items() if not _REF_KEY.fullmatch(k)})
        rows.append(shown)
    existing = {c["key"] for c in columns}
    added = [{"key": key, "label": label} for key, label in _REVEAL_COLUMNS
             if key not in existing and any(row.get(key) is not None for row in rows)]
    return {**block, "columns": added + columns, "rows": rows}


def parse_reply(reply: str, reveals: dict) -> dict | None:
    reply = reply.strip()
    if not (reply.startswith("{") and reply.endswith("}")):
        first, last = reply.find("{"), reply.rfind("}")
        if first < 0 or last <= first:
            return None
        reply = reply[first:last + 1]
    try:
        found = _obj(json.loads(reply))
        answer = _str(found.get("answer"), 4000)
        _need(bool(answer))
        raw_blocks = _list(found["blocks"]) if "blocks" in found else []
        citations = [{"label": _str(_obj(c).get("label"), 120),
                      "source": _str(c.get("source"), 120)}
                     for c in (_list(found["citations"], 8) if "citations" in found else [])]
        suggestions = [_str(s, 160) for s in (
            _list(found["followUpSuggestions"], 5) if "followUpSuggestions" in found else [])]
    except (_Invalid, ValueError):
        return None
    blocks = [_sanitize(b) for b in [b for b in map(_block, raw_blocks) if b][:8]]
    if reveals:
        blocks = [_reveal_table(b, reveals) if b["type"] == "table" else b for b in blocks]
    return {"answer": mask(answer), "blocks": blocks,
            "citations": [{"label": mask(c["label"]), "source": mask(c["source"])}
                          for c in citations],
            "followUpSuggestions": [mask(s) for s in suggestions]}


def _label(key: str) -> str:
    words = re.sub("([a-z])([A-Z])", r"\1 \2", key)
    return words[:1].upper() + words[1:]


def with_patient_table(question: str, payload: dict, items: list, reveals: dict) -> dict:
    """Adds the patient rows when they were asked for and the reply left them out."""
    asked = "patient" in question.lower() and re.search(
        r"\b(list|show|give|detail|details|now|patients)\b", question, re.I | re.ASCII)
    if not asked or any(
            b["type"] == "table"
            and any(c["key"] in ("patientName", "patientNumber") for c in b["columns"])
            for b in payload["blocks"]):
        return payload
    rows: dict = {}
    for item in sorted(items, key=lambda i: i["scope"] != "patients"):
        for source in ("details", "lookbackDetails"):
            for row in item[source]["data"]:
                ref = row.get("patientRef")
                if isinstance(ref, str) and _REF_VALUE.fullmatch(ref) and len(rows) < 20:
                    rows.setdefault(ref, row)
    if not rows:
        return payload
    preferred = ("date", "gender", "status", "totalVisits", "lastVisit")
    keys = [k for k in preferred if any(k in row for row in rows.values())]
    table = _reveal_table({
        "type": "table", "title": "Patient Details",
        "columns": [{"key": "patientRef", "label": "Patient Ref"}]
        + [{"key": k, "label": _label(k)} for k in keys],
        "rows": [{"patientRef": ref, **{k: row[k] for k in preferred if k in row}}
                 for ref, row in rows.items()],
    }, reveals)
    refused = re.search(r"cannot\s+(?:list|provide|share)|privacy|identifying information",
                        payload["answer"], re.I)
    answer = ("Here are the patient details available from the tenant-scoped report data."
              if refused else payload["answer"])
    return {**payload, "answer": answer, "blocks": [table, *payload["blocks"]]}


# Providers

def _post(url: str, headers: dict, body: dict) -> dict:
    """The Anthropic client retries a busy or unreachable service twice."""
    for attempt in (1, 2, 3):
        try:
            return json.loads(providers.post(url, headers, body))
        except providers.HttpFailure as failure:
            if attempt == 3 or (failure.status not in (408, 409, 429) and failure.status < 500):
                raise
        except OSError:
            if attempt == 3:
                raise
        time.sleep(0.5 * attempt)


def _tool(allowed: dict) -> dict:
    return {
        "name": TOOL,
        "description": "Fetch additional tenant-scoped EMR report analytics and pseudonymized"
                       " row details for enabled report scopes.",
        "input_schema": {
            "type": "object",
            "properties": {
                "scopes": {"type": "array",
                           "items": {"type": "string",
                                     "enum": [s for s in SCOPES if allowed[s]]},
                           "maxItems": 4,
                           "description": "Enabled report scopes needed to answer the current"
                                          " question."},
                "reason": {"type": "string", "maxLength": 500,
                           "description": "Brief reason why the additional report context is"
                                          " needed."},
            },
            "required": ["scopes"],
        },
    }


def _run_tool(engine, tenant_id: str, filters: dict, allowed: dict, used: list, reveals: dict,
              given) -> tuple[str, list]:
    scopes, reason = [], None
    valid = isinstance(given, dict)
    if valid and "scopes" in given:
        scopes = given["scopes"]
        valid = isinstance(scopes, list) and len(scopes) <= 4 and all(s in SCOPES for s in scopes)
    if valid and "reason" in given:
        reason = given["reason"]
        valid = isinstance(reason, str) and len(reason) <= 500
    if not valid:
        scopes = []
    unavailable = ([s for s in scopes if not allowed[s] or s in used] if valid
                   else ["invalid_tool_input"])
    wanted = [s for s in scopes if allowed[s] and s not in used]
    if not wanted:
        return _compact({"status": "unavailable",
                         "message": "No new enabled report scopes were available for this tool"
                                    " request.",
                         "unavailableScopes": unavailable}), []
    items = _context(engine, tenant_id, filters, wanted, reveals)
    used.extend(dict.fromkeys(wanted))
    content = _compact({"status": "ok", "reason": reason, "scopes": wanted,
                        "unavailableScopes": unavailable, "reportContext": items})
    return content[:80_000], items


def _anthropic(engine, tenant_id: str, config: dict, question: str, filters: dict,
               allowed: dict, items: list, reveals: dict) -> dict:
    if not config["anthropicKey"]:
        raise ApiError(502, "AI reporting provider is not configured")
    model = config["anthropicModel"] or "claude-sonnet-4-5"
    found = re.match(r"\s*[+-]?\d+", config["maxTokens"] or "4096")
    tokens = (int(found[0]) if found else 0) or 4096
    messages = [{"role": "user", "content": build_prompt(question, items)}]
    every, used = list(items), [item["scope"] for item in items]
    inputs = outputs = 0
    for turn in range(TOOL_ROUNDS + 1):
        reply = _post("https://api.anthropic.com/v1/messages",
                      {"x-api-key": config["anthropicKey"], "anthropic-version": "2023-06-01"},
                      {"model": model, "max_tokens": max(1024, tokens),
                       "tools": [_tool(allowed)], "messages": messages})
        usage = reply.get("usage") or {}
        inputs += usage.get("input_tokens") or 0
        outputs += usage.get("output_tokens") or 0
        content = [b for b in reply.get("content") or [] if isinstance(b, dict)]
        uses = [b for b in content if b.get("type") == "tool_use" and b.get("name") == TOOL
                and isinstance(b.get("id"), str)]
        if not uses or turn == TOOL_ROUNDS:
            break
        messages.append({"role": "assistant", "content": content})
        results = []
        for use in uses:
            output, extra = _run_tool(engine, tenant_id, filters, allowed, used, reveals,
                                      use.get("input"))
            every += extra
            results.append({"type": "tool_result", "tool_use_id": use["id"], "content": output})
        messages.append({"role": "user", "content": results})
    final = "\n".join(b["text"] for b in content
                      if b.get("type") == "text" and isinstance(b.get("text"), str))
    payload = parse_reply(final, reveals)
    if not payload:
        raise ApiError(502, "AI report response was malformed")
    return {"payload": with_patient_table(question, payload, every, reveals), "tools": used,
            "model": model, "provider": "anthropic", "operation": "messages.create",
            "inputs": inputs, "outputs": outputs}


def _gemini_models(conn, config: dict) -> str:
    row = repo.gemini_settings(conn) or {}
    for column, name in (("geminiReportModel", "GEMINI_REPORT_MODEL"),
                         ("geminiStructuredModel", "GEMINI_STRUCTURED_MODEL")):
        found = str(row.get(column) or "").strip() or providers._env(name)
        if found:
            return found
    return config["transcribeModel"] or "gemini-2.5-flash"


def _gemini(engine, config: dict, question: str, items: list, reveals: dict) -> dict | None:
    if not config["geminiKey"]:
        return None
    with engine.connect() as conn:
        model = _gemini_models(conn, config)
    try:
        raw = providers.post(
            "https://generativelanguage.googleapis.com/"
            f"{config['geminiVersion'] or 'v1beta'}/models/{model}:generateContent",
            {"x-goog-api-key": config["geminiKey"]},
            {"contents": [{"role": "user", "parts": [{"text": build_prompt(question, items)}]}],
             "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}})
    except providers.HttpFailure:
        return None
    try:
        found = json.loads(raw)
        reply = "\n".join(
            part["text"] if isinstance(part.get("text"), str) else ""
            for candidate in found.get("candidates") or []
            for part in (candidate.get("content") or {}).get("parts") or []).strip()
        payload = parse_reply(reply, reveals)
        if not payload:
            return None
        usage = found.get("usageMetadata") or {}
        return {"payload": with_patient_table(question, payload, items, reveals),
                "tools": list(dict.fromkeys(item["scope"] for item in items)), "model": model,
                "provider": "gemini", "operation": "generateContent",
                "inputs": usage.get("promptTokenCount"),
                "outputs": usage.get("candidatesTokenCount")}
    except Exception:
        return None


def _usage(engine, user: User, request_id, started: datetime, status: str, provider: str,
           model: str, operation: str, inputs=None, outputs=None, error: str | None = None):
    record_usage(engine, {
        "tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
        "requestId": request_id, "feature": "ai_reporting", "purpose": "report_chat",
        "sourceModule": "reports", "sourceEntityType": "ai_report_thread", "provider": provider,
        "model": model, "operation": operation, "inputTokens": inputs, "outputTokens": outputs,
        "startedAt": started, "completedAt": datetime.now(UTC), "status": status,
        "errorCode": error, "errorCategory": "provider_error" if error else None})


def _answer(engine, user: User, request_id, question: str, filters: dict) -> dict:
    with engine.begin() as conn:
        settings = reporting_row(conn, user.tenant_id)
    scopes_set = settings["dataScopes"] or {}
    allowed = {s: bool(settings["enabled"]) and scopes_set.get(s) is not False for s in SCOPES}
    lower = question.lower()
    selected = dict.fromkeys([filters["report"]] if "report" in filters else [])
    selected.update(dict.fromkeys(
        s for s in SCOPES if any(word in lower for word in KEYWORDS[s])))
    scopes = [s for s in (selected or {"overview": None}) if allowed[s]][:4]
    if not scopes:
        raise forbidden("AI reporting is disabled for this data.")
    reveals: dict = {}
    items = _context(engine, user.tenant_id, filters, scopes, reveals)
    with engine.connect() as conn:
        config = providers.config(conn)
    try:
        return _anthropic(engine, user.tenant_id, config, question, filters, allowed, items,
                          reveals)
    except Exception as failure:
        logger.error("AI report provider failed: %s", type(failure).__name__)
        fallback = _gemini(engine, config, question, items, reveals)
        if fallback:
            return fallback
        # NestJS records the exception's class name; the Anthropic client's are plain "Error".
        name = "Error"
        if isinstance(failure, ApiError):
            name = "BadGatewayException" if failure.status == 502 else "BadRequestException"
        _usage(engine, user, request_id, datetime.now(UTC), "failed", "anthropic",
               config["anthropicModel"] or "claude-sonnet-4-5", "messages.create", error=name)
        raise ApiError(502, NOT_GENERATED) from None


def _feature_on(engine, tenant_id: str) -> bool:
    try:
        with engine.begin() as conn:
            toggles = reporting_row(conn, tenant_id)["featureToggles"] or {}
        return toggles.get("report_chat") is not False
    except Exception as error:  # a settings lookup never stops AI that was working
        logger.warning("AI settings lookup failed: %s", type(error).__name__)
        return True


def send_message(engine, user: User, request_id, thread_id: str, dto: dict) -> dict:
    if not _feature_on(engine, user.tenant_id):
        raise bad_request("AI reports & insights is switched off for this clinic in"
                          " Administration → AI Reporting.")
    with engine.begin() as conn:
        thread = _find(conn, user.tenant_id, thread_id)
        filters = normalize_filters({**(thread["filters"] or {}), **(dto.get("filters") or {})})
        question = dto["question"].strip()
        _save_message(conn, user, thread["id"], user.id, "user", question, [], [], [],
                      {"filters": filters})
    started = datetime.now(UTC)
    answer = _answer(engine, user, request_id, question, filters)
    _usage(engine, user, request_id, started, "success", answer["provider"], answer["model"],
           answer["operation"], answer["inputs"], answer["outputs"])
    payload = answer["payload"]
    with engine.begin() as conn:
        saved = _save_message(
            conn, user, thread["id"], None, "assistant", payload["answer"], payload["blocks"],
            payload["citations"], payload["followUpSuggestions"],
            {"filters": filters, "tools": answer["tools"], "model": answer["model"],
             "sanitized": True, "sensitiveContextMode": "pseudonymized",
             "revealedFields": [key for key, _ in _REVEAL_COLUMNS]})
        title = _title(question) if thread["title"] == NEW_TITLE else thread["title"]
        # updatedAt keeps its value on save, as in NestJS.
        repo.update_thread(conn, {"title": title, "filters": json.dumps(filters),
                                  "id": thread["id"]})
    return _message(saved)
