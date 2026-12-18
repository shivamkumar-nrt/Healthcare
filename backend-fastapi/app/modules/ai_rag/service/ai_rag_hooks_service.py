"""ai-rag-embedding.subscriber.ts: re-embed master rows after the transaction that wrote them.

NestJS listens to ORM insert/update/soft-remove events. Here every write is SQL, so a
connection-level listener notes which watched tables a transaction wrote to and, once it has
committed, a single background worker reconciles those tables (sync.reconcile_table). Nothing
runs unless AI_EMBEDDING_SERVICE_URL is set (rows already embedded stay until it is)."""

import logging
import re
import threading
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import event
from sqlalchemy.engine import Engine

from app.modules.ai_rag.service import ai_rag_service as sync
from app.modules.ai_rag.service import ai_rag_client_service as client
from app.modules.ai_rag.entity.ai_rag_entity import CONFIGS

logger = logging.getLogger("klinivate")

_WRITE = re.compile(r'^\s*(?:INSERT\s+INTO|UPDATE)\s+"?(' + "|".join(CONFIGS) + r')"?[\s(]', re.I)
_lock = threading.Lock()
_pending: dict[Engine, set[str]] = {}
_pool: ThreadPoolExecutor | None = None
_installed = False


def _note(conn, cursor, statement, parameters, context, executemany) -> None:
    match = _WRITE.match(statement) if statement else None
    if match:
        conn.info.setdefault("ai_rag_dirty", set()).add(match.group(1).lower())


def _committed(conn) -> None:
    tables = conn.info.pop("ai_rag_dirty", None)
    if not tables or not client.configured():
        return
    global _pool
    with _lock:
        _pending.setdefault(conn.engine, set()).update(tables)
        _pool = _pool or ThreadPoolExecutor(max_workers=1, thread_name_prefix="ai-rag")
        _pool.submit(drain)


def _rolled_back(conn) -> None:
    conn.info.pop("ai_rag_dirty", None)


def drain() -> None:
    """Reconcile every table written since the last run. Never raises."""
    while True:
        with _lock:
            if not _pending:
                return
            engine, tables = next(iter(_pending.items()))
            del _pending[engine]
        for table in sorted(tables):
            try:
                sync.reconcile_table(engine, table)
            except Exception as error:  # noqa: BLE001
                logger.warning("AI RAG embedding sync skipped for %s: %s", table,
                               type(error).__name__)


def install() -> None:
    """Idempotent; listens on every engine, as the subscriber does on the one DataSource."""
    global _installed
    if _installed:
        return
    _installed = True
    event.listen(Engine, "after_cursor_execute", _note)
    event.listen(Engine, "commit", _committed)
    event.listen(Engine, "rollback", _rolled_back)


__all__ = ["install", "drain", "client"]
