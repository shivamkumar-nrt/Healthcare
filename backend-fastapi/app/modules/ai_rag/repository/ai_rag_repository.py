"""All SQL for ai_rag. Receives an open connection; owns no transactions."""

from sqlalchemy import text

_SCOPE = ("COALESCE(\"tenantId\"::text, 'system') = COALESCE(CAST(:tenant AS text), 'system')"
          ' AND "entityType" = :kind AND "entityId" = :entity AND "embeddingModel" = :model'
          ' AND "deletedAt" IS NULL')


def search(conn, tenants: list[str], kind: str, literal: str, limit: int) -> list[dict]:
    rows = conn.execute(text(
        'SELECT "tenantId", "entityType", "entityId", "displayText", metadata,'
        ' 1 - (embedding <=> CAST(:v AS vector)) AS score FROM ai_master_embeddings'
        ' WHERE ("tenantId" = ANY(CAST(:tenants AS uuid[])) OR "tenantId" IS NULL)'
        ' AND "entityType" = :kind AND "isActive" = true AND "deletedAt" IS NULL'
        " ORDER BY embedding <=> CAST(:v AS vector) ASC LIMIT :limit"),
        {"v": literal, "tenants": tenants, "kind": kind, "limit": limit}).mappings()
    return [{"tenantId": str(r["tenantId"]) if r["tenantId"] else None,
             "entityType": r["entityType"], "entityId": r["entityId"],
             "displayText": r["displayText"], "metadata": r["metadata"] or {},
             "score": float(r["score"] or 0)} for r in rows]


def deactivate(conn, entity_type: str, entity_id: str) -> None:
    conn.execute(text('UPDATE ai_master_embeddings SET "isActive" = false, "updatedAt" = now()'
                      ' WHERE "entityType" = :kind AND "entityId" = :entity'),
                 {"kind": entity_type, "entity": entity_id})


def find_embedding(conn, tenant, kind: str, entity: str, model: str):
    return conn.execute(text(f'SELECT id, "contentHash", "isActive" FROM'
                             f" ai_master_embeddings WHERE {_SCOPE} LIMIT 1"),
                        {"tenant": tenant, "kind": kind, "entity": entity,
                         "model": model}).mappings().first()


def update_embedding(conn, values: dict) -> None:
    conn.execute(text('UPDATE ai_master_embeddings SET "displayText" = :t,'
                      ' metadata = CAST(:m AS jsonb), embedding = CAST(:v AS vector),'
                      ' "contentHash" = :h, "isActive" = true, "updatedAt" = now()'
                      " WHERE id = :id"), values)


def insert_embedding(conn, values: dict) -> None:
    conn.execute(text('INSERT INTO ai_master_embeddings ("tenantId", "entityType", "entityId",'
                      ' "displayText", metadata, embedding, "embeddingModel", "contentHash",'
                      ' "isActive") VALUES (:tenant, :kind, :entity, :t, CAST(:m AS jsonb),'
                      " CAST(:v AS vector), :model, :h, true)"), values)


def find_record(conn, table: str, entity_id: str):
    return conn.execute(text(f'SELECT * FROM "{table}" WHERE id = CAST(:i AS uuid) LIMIT 1'),
                        {"i": entity_id}).mappings().first()


def all_records(conn, table: str) -> list[dict]:
    return [dict(r) for r in conn.execute(text(f'SELECT * FROM "{table}"')).mappings()]


def stored_embeddings(conn, kind: str, model: str, scoped: bool) -> dict:
    return {(str(r["tenantId"]) if r["tenantId"] else None, r["entityId"]): r for r in conn.execute(
        text('SELECT id, "tenantId", "entityId", "contentHash", "isActive" FROM'
             ' ai_master_embeddings WHERE "entityType" = :k AND "embeddingModel" = :m'
             ' AND "deletedAt" IS NULL AND ("tenantId" IS NOT NULL) = :s'),
        {"k": kind, "m": model, "s": scoped}).mappings()}


def record_rows(conn, table: str):
    """Rows of one table as a live mapping result (consumed by the caller)."""
    return conn.execute(text(f'SELECT * FROM "{table}"')).mappings()


def deactivate_many(conn, ids: list[str]) -> None:
    conn.execute(text('UPDATE ai_master_embeddings SET "isActive" = false,'
                      ' "updatedAt" = now() WHERE id = ANY(CAST(:ids AS uuid[]))'),
                 {"ids": ids})
