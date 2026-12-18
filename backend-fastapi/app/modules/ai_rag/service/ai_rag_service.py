"""ai-rag-embedding-sync.service.ts: keep ai_master_embeddings in step with the master tables."""

import json
import logging

from sqlalchemy.engine import Engine

from app.modules.ai_rag.repository import ai_rag_repository as repo
from app.modules.ai_rag.service import ai_rag_client_service as client
from app.modules.ai_rag.entity.ai_rag_entity import (CONFIGS, TABLES, build_document, hash_document,
                                         table_config, vector_literal)

logger = logging.getLogger("klinivate")


def deactivate(conn, entity_type: str, entity_id: str) -> None:
    repo.deactivate(conn, entity_type, entity_id)


def upsert_document(conn, document: dict, existing: dict | None = ...) -> bool:
    """Embeds and stores one document. False when nothing needed writing.

    Raises client.EmbeddingUnavailable when a vector is needed and cannot be had."""
    if not document["isActive"] or not document["displayText"].strip():
        deactivate(conn, document["entityType"], document["entityId"])
        return True
    model = client.model()
    digest = hash_document(document)
    if existing is ...:
        existing = repo.find_embedding(conn, document["tenantId"], document["entityType"],
                                       document["entityId"], model)
    if existing and existing["contentHash"] == digest and existing["isActive"]:
        return False
    literal = vector_literal(client.embed_text(document["displayText"]))
    meta = json.dumps(document["metadata"], ensure_ascii=False)
    if existing:
        repo.update_embedding(conn, {"t": document["displayText"], "m": meta, "v": literal,
                                     "h": digest, "id": existing["id"]})
        return True
    repo.insert_embedding(conn, {"tenant": document["tenantId"], "kind": document["entityType"],
                                 "entity": document["entityId"], "t": document["displayText"],
                                 "m": meta, "v": literal, "model": model, "h": digest})
    return True


def sync_table_record(engine: Engine, table: str, entity_id: str) -> None:
    """syncTableRecord: re-embed one master row, or deactivate it when it is gone."""
    config = table_config(table)
    if not config or not entity_id:
        return
    with engine.begin() as conn:
        record = repo.find_record(conn, table, entity_id)
        if record is None:
            deactivate(conn, config["entityType"], entity_id)
            return
        document = build_document(table, dict(record))
        if document:
            upsert_document(conn, document)


def backfill_all(engine: Engine) -> dict:
    """backfillAll: every row of every configured table; a failed row is counted and skipped."""
    processed = failed = 0
    for table in CONFIGS:
        with engine.connect() as conn:
            rows = repo.all_records(conn, table)
        for row in rows:
            document = build_document(table, row)
            if not document:
                continue
            try:
                with engine.begin() as conn:
                    upsert_document(conn, document)
                processed += 1
            except Exception as error:  # noqa: BLE001 - one bad row must not stop the run
                failed += 1
                logger.warning("AI RAG backfill skipped one %s row: %s", table,
                               type(error).__name__)
    return {"processed": processed, "failed": failed}


def reconcile_table(engine: Engine, table: str) -> None:
    """After a write to `table`: embed what changed, deactivate what went.

    The NestJS subscriber syncs the one row an ORM event names; raw SQL writes carry no
    entity, so the table is compared with its stored hashes instead (one read of each)."""
    config = table_config(table)
    if not config:
        return
    model, kind, scoped = client.model(), config["entityType"], config["tenantScoped"]
    with engine.connect() as conn:
        rows = repo.all_records(conn, table)
        stored = repo.stored_embeddings(conn, kind, model, scoped)
        # follow_up_instruction spans two tables of one scope: ids from every sibling count.
        siblings = [t for t, k, s, _ in TABLES if k == kind and s == scoped]
        alive = set()
        for sibling in siblings:
            for r in repo.record_rows(conn, sibling):
                doc = build_document(sibling, dict(r))
                if doc and doc["isActive"]:
                    alive.add((doc["tenantId"], doc["entityId"]))
    can_embed = client.configured()
    for row in rows:
        document = build_document(table, row)
        if not document:
            continue
        old = stored.get((document["tenantId"], document["entityId"]))
        try:
            with engine.begin() as conn:
                if not document["isActive"]:
                    if old and old["isActive"]:
                        deactivate(conn, kind, document["entityId"])
                elif can_embed:
                    upsert_document(conn, document, old)
        except Exception as error:  # noqa: BLE001
            logger.warning("AI RAG embedding sync skipped for %s: %s", table,
                           type(error).__name__)
    gone = [r for key, r in stored.items() if key not in alive and r["isActive"]]
    if gone:
        with engine.begin() as conn:
            repo.deactivate_many(conn, [str(r["id"]) for r in gone])
