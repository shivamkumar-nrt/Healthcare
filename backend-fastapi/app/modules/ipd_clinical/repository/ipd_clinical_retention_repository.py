"""AI draft retention SQL."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.ipd_clinical.entity.ipd_clinical_entity import PURGE_LOCK_KEY


def try_purge_lock(conn: Connection) -> bool:
    return bool(conn.execute(text("SELECT pg_try_advisory_xact_lock(:k)"),
                             {"k": PURGE_LOCK_KEY}).scalar())


def allow_maintenance(conn: Connection) -> None:
    # The drafts table refuses deletes unless this flag is set for the transaction.
    conn.execute(text("SELECT set_config('ipd.record_maintenance', 'on', true)"))


def delete_unused_drafts(conn: Connection, cutoff: str) -> int:
    return conn.execute(text(
        "DELETE FROM ipd_ai_drafts d WHERE d.status IN ('Draft', 'Discarded')"
        ' AND d."createdAt" < CAST(:cutoff AS timestamp)'
        ' AND NOT EXISTS (SELECT 1 FROM ipd_clinical_notes n WHERE n."aiDraftId" = d.id)'
        ' AND NOT EXISTS (SELECT 1 FROM ipd_orders o WHERE o."aiDraftId" = d.id)'
        ' AND NOT EXISTS (SELECT 1 FROM ipd_nursing_notes nn WHERE nn."aiDraftId" = d.id)'
        ' AND NOT EXISTS (SELECT 1 FROM ipd_handovers h WHERE h."aiDraftId" = d.id)'
        ' AND NOT EXISTS (SELECT 1 FROM ipd_discharge_summaries s WHERE s."aiDraftId" = d.id)'
        " RETURNING d.id"), {"cutoff": cutoff}).rowcount
