"""recordUsage: what the AI features call after each model request."""

import logging
import math

from sqlalchemy.engine import Engine

from app.modules.ai_usage.repository import ai_usage_record_repository as repo
from app.modules.ai_usage.entity.ai_usage_entity import COPIED

logger = logging.getLogger("klinivate")


def _count(value) -> int:
    try:
        parsed = float(value or 0)
    except (TypeError, ValueError):
        return 0
    return math.floor(parsed) if math.isfinite(parsed) and parsed > 0 else 0


def _decimal(value) -> str | None:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return f"{parsed:.3f}" if math.isfinite(parsed) else None


def _code(value: str | None) -> str | None:
    if not value:
        return None
    return "".join(c if c.isascii() and (c.isalnum() or c in "_.:-") else "_" for c in value)[:80]


def _values(conn, event: dict) -> dict:
    price = repo.find_pricing(conn, event["provider"], event["model"], event["purpose"])
    length = _count(event.get("embeddingTextLength"))
    inferred = 0
    if event["provider"].strip().lower() == "local_embedding" and length > 0:
        inferred = max(math.ceil(length / 4), 1)
    inputs = _count(event.get("inputTokens")) or inferred
    outputs = _count(event.get("outputTokens"))
    rates = [float(price[k]) if price else 0.0 for k in (
        "inputTokenRatePerMillion", "outputTokenRatePerMillion", "fixedRequestCharge")]
    input_charge = inputs / 1_000_000 * rates[0]
    output_charge = outputs / 1_000_000 * rates[1]
    total = input_charge + output_charge + rates[2]
    started, completed = event["startedAt"], event["completedAt"]
    mime, size = event.get("fileMimeType"), event.get("fileSizeBytes")
    return {
        **{k: event.get(k) for k in COPIED},
        "inputTokens": inputs, "outputTokens": outputs,
        "totalTokens": _count(event.get("totalTokens")) or inputs + outputs,
        "cachedInputTokens": _count(event.get("cachedInputTokens")),
        "audioInputSeconds": _decimal(event.get("audioInputSeconds")),
        "embeddingTextLength": length,
        "requestCount": _count(event.get("requestCount")) or 1,
        "currency": price["currency"] if price else "USD",
        "inputTokenRatePerMillion": f"{rates[0]:.6f}",
        "outputTokenRatePerMillion": f"{rates[1]:.6f}",
        "fixedRequestCharge": f"{rates[2]:.6f}",
        "inputCharge": f"{input_charge:.8f}", "outputCharge": f"{output_charge:.8f}",
        "totalCharge": f"{total:.8f}", "creditUnits": f"{total:.8f}",
        # App-set timestamps are stored as local wall-clock time.
        "startedAt": started.astimezone().replace(tzinfo=None),
        "completedAt": completed.astimezone().replace(tzinfo=None),
        "durationMs": max(int((completed - started).total_seconds() * 1000), 0),
        "retryAttempt": _count(event.get("retryAttempt")),
        "errorCode": _code(event.get("errorCode")),
        "errorCategory": _code(event.get("errorCategory")),
        "fileMimeType": None if mime is None else mime[:120],
        "fileSizeBytes": None if size is None else _count(size),
        "fileDurationSeconds": _decimal(event.get("fileDurationSeconds")),
    }


def record_usage(engine: Engine, event: dict) -> str | None:
    """Keys are the column names; returns the new id, or None when it could not be written.
    `startedAt` and `completedAt` are aware datetimes."""
    try:
        with engine.begin() as conn:
            values = _values(conn, event)
            return repo.insert_event(conn, values)
    except Exception as error:  # usage accounting must never fail the AI request itself
        logger.warning("AI usage event skipped: %s", type(error).__name__)
        return None
