"""Port of ipd-retention.service.ts: clears the AI scribe's unused drafts."""

import logging
import os
import re
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Engine

from app.modules.ipd_clinical.repository import ipd_clinical_retention_repository as repo
from app.modules.ipd_clinical.entity.ipd_clinical_entity import DEFAULT_AI_DRAFT_RETENTION_DAYS

logger = logging.getLogger("klinivate")


def draft_retention_days(raw: str | None) -> int:
    """At least a week, so a clinician can come back to one; at most ten years."""
    match = re.match(r"\s*([+-]?\d+)", raw or "")  # Number.parseInt
    parsed = int(match[1]) if match else None
    if parsed is None:
        return DEFAULT_AI_DRAFT_RETENTION_DAYS
    return min(max(parsed, 7), 3650)


def purge_unused_drafts(engine: Engine, older_than_days: int, now: datetime | None = None) -> int:
    """Drafts nobody turned into a note, order, handover or summary. Returns how many went."""
    cutoff = ((now or datetime.now(UTC)) - timedelta(days=older_than_days)).strftime(
        "%Y-%m-%d %H:%M:%S")
    with engine.begin() as conn:
        if not repo.try_purge_lock(conn):
            return 0
        repo.allow_maintenance(conn)
        return repo.delete_unused_drafts(conn, cutoff)


def purge_job(engine: Engine) -> int:
    """The 3am tick. IPD_RETENTION_JOB_DISABLED=true switches it off."""
    if os.environ.get("IPD_RETENTION_JOB_DISABLED") == "true":
        return 0
    removed = purge_unused_drafts(
        engine, draft_retention_days(os.environ.get("IPD_AI_DRAFT_RETENTION_DAYS")))
    if removed > 0:
        logger.info("Retention: removed %s unused AI drafts", removed)
    return removed
