"""All SQL for the AI report chat threads."""

from sqlalchemy import text

from app.core import ipd_second as db


def find_thread(conn, tenant_id: str, thread_id: str):
    return db.row(conn, 'SELECT * FROM ai_report_threads WHERE id = :id AND "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', id=thread_id, t=tenant_id)


def list_threads(conn, tenant_id: str) -> list:
    return conn.execute(text(
        'SELECT * FROM ai_report_threads WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' ORDER BY "updatedAt" DESC LIMIT 50'), {"t": tenant_id}).mappings().all()


def insert_thread(conn, values: dict):
    return conn.execute(text(
        'INSERT INTO ai_report_threads ("tenantId", "userId", title, filters)'
        ' VALUES (:t, :u, :title, CAST(:filters AS jsonb)) RETURNING *'),
        values).mappings().one()


def list_messages(conn, tenant_id: str, thread_id: str) -> list:
    return conn.execute(text(
        'SELECT * FROM ai_report_messages WHERE "tenantId" = :t AND "threadId" = :id'
        ' AND "deletedAt" IS NULL ORDER BY "createdAt"'),
        {"t": tenant_id, "id": thread_id}).mappings().all()


def soft_delete_thread(conn, thread_id: str) -> None:
    conn.execute(text('UPDATE ai_report_threads SET "deletedAt" = now(), "updatedAt" = now()'
                      ' WHERE id = :id'),
                 {"id": thread_id})


def insert_message(conn, values: dict):
    return conn.execute(text(
        'INSERT INTO ai_report_messages ("tenantId", "threadId", "userId", role, content, blocks,'
        ' citations, "followUpSuggestions", metadata, status) VALUES (:t, :thread, :author, :role,'
        ' :content, CAST(:blocks AS jsonb), CAST(:citations AS jsonb),'
        " CAST(:suggestions AS jsonb), CAST(:metadata AS jsonb), 'success') RETURNING *"),
        values).mappings().one()


def gemini_settings(conn):
    return db.row(conn, 'SELECT "geminiReportModel", "geminiStructuredModel"'
                        ' FROM ai_provider_settings WHERE "tenantId" IS NULL'
                        ' AND "deletedAt" IS NULL LIMIT 1')


def update_thread(conn, values: dict) -> None:
    conn.execute(text('UPDATE ai_report_threads SET title = :title,'
                      ' filters = CAST(:filters AS jsonb) WHERE id = :id'), values)
