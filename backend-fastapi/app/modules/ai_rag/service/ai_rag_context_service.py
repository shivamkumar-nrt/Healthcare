"""ai-rag-context.service.ts: nearest master records for a transcript, to ground the AI prompts.

Call `get_context(...)` before building the prescription prompt and put
`prompt_section(context)` where NestJS puts the RAG block. Every failure (no embedding
service, no table, no vector extension) returns the empty context, as NestJS does.
"""

import json
import logging
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.modules.ai_rag.repository import ai_rag_repository as repo
from app.modules.ai_rag.service import ai_rag_client_service as client
from app.modules.ai_rag.entity.ai_rag_entity import ENTITY_TYPES, vector_literal

logger = logging.getLogger("klinivate")

LIMITS = {"chief_complaint": 10, "symptom": 10, "allergy": 5, "diagnosis": 10, "lab_test": 10,
          "procedure": 10, "follow_up_instruction": 5}


def empty_context() -> dict[str, list[dict]]:
    return {kind: [] for kind in ENTITY_TYPES}


def get_context(engine: Engine, tenant_id: str, transcript: str, *, user_id: str | None = None,
                user_type: str | None = None, request_id: str | None = None,
                appointment_id: str | None = None, patient_id: str | None = None,
                branch_id: str | None = None) -> dict[str, list[dict]]:
    """retrieveForTranscript. Synchronous; run it in a threadpool from async code."""
    context = empty_context()
    transcript = (transcript or "").strip()
    if not transcript or not client.configured():
        return context
    try:
        started = datetime.now(UTC)
        clipped = transcript[:8000]
        literal = vector_literal(client.embed_text(clipped))
        from app.modules.ai_usage.service.ai_usage_record_service import record_usage
        record_usage(engine, {
            "tenantId": tenant_id, "userId": user_id, "userType": user_type,
            "requestId": request_id, "feature": "ai_prescription", "purpose": "rag_context",
            "sourceModule": "ai-rag", "sourceEntityType": "appointment",
            "sourceEntityId": appointment_id, "appointmentId": appointment_id,
            "patientId": patient_id, "provider": "local_embedding", "model": client.model(),
            "operation": "embed", "embeddingTextLength": len(clipped), "requestCount": 1,
            "startedAt": started, "completedAt": datetime.now(UTC), "status": "success"})
        with engine.connect() as conn:
            for kind in ENTITY_TYPES:
                context[kind] = repo.search(conn, [str(tenant_id)], kind, literal, LIMITS[kind])
        return context
    except Exception as error:  # noqa: BLE001 - retrieval is an aid; the request goes on without it
        logger.warning("AI RAG context retrieval skipped: %s", type(error).__name__)
        return empty_context()


def _number(value: float) -> str:
    rounded = round(value, 4)
    return str(int(rounded)) if rounded == int(rounded) else repr(rounded)


def format_for_claude(context: dict) -> str:
    """formatForClaude: one section per entity type, one compact JSON object per record."""
    sections: list[str] = []
    for kind in ENTITY_TYPES:
        items = context.get(kind) or []
        if not items:
            continue
        sections.append(f"{kind}:")
        for item in items:
            sections.append(
                '{"id":%s,"text":%s,"metadata":%s,"score":%s}' % (
                    json.dumps(item["entityId"], ensure_ascii=False),
                    json.dumps(item["displayText"], ensure_ascii=False),
                    json.dumps(item["metadata"], separators=(",", ":"), ensure_ascii=False),
                    _number(float(item["score"]))))
    return "\n".join(sections)


def prompt_section(context: dict | None) -> str:
    """The block NestJS puts in the structuring prompt (with or without matches)."""
    body = format_for_claude(context or empty_context())
    if not body:
        return "Available tenant-scoped clinical context from RAG: none."
    return "\n".join([
        "Available tenant-scoped clinical context from RAG:", body,
        "Use this context only when it matches the transcript. Prefer matching IDs/names from"
        " this context, never invent IDs, and keep unmatched spoken content as editable free"
        " text."])
