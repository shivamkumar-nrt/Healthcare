"""All SQL for live chat. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.modules.live_chat.entity.live_chat_entity import (
    ACTIVE_STAFF, CONVERSATIONS, ENTITY, MESSAGES, NEWEST_FIRST, STAFF,
)


def _rows(conn, sql: str, **params) -> list:
    return conn.execute(text(sql), params).mappings().all()


def _row(conn, sql: str, **params):
    return conn.execute(text(sql), params).mappings().first()


# --- conversations -----------------------------------------------------------

def find_conversation(conn, where: str, **params):
    return _row(conn, CONVERSATIONS + where + " LIMIT 1", **params)


def list_conversations(conn, where: str, **params) -> list:
    return _rows(conn, CONVERSATIONS + where + NEWEST_FIRST, **params)


def insert_conversation(conn, row: dict) -> str:
    return str(conn.execute(text(
        'INSERT INTO live_chat_conversations (type, status, "tenantId", "patientId",'
        ' "assignedUserId", subject, "lastMessagePreview", "createdByUserId",'
        ' "createdByPatientId", "memberUserIds") VALUES (:type, \'open\', :tenant, :patient,'
        " :assigned, :subject, :preview, :by_user, :by_patient, CAST(:members AS uuid[]))"
        " RETURNING id"), row).scalar())


def save_group(conn, row_id: str, subject, members: list, created_by) -> None:
    conn.execute(text(
        'UPDATE live_chat_conversations SET subject = :s, "memberUserIds" = CAST(:m AS uuid[]),'
        ' "createdByUserId" = :c, "updatedAt" = now() WHERE id = :id AND (subject,'
        ' "memberUserIds", "createdByUserId") IS DISTINCT FROM (CAST(:s AS varchar),'
        " CAST(:m AS uuid[]), CAST(:c AS uuid))"),
        {"s": subject, "m": members, "c": created_by, "id": row_id})


def existing_clinic_tenants(conn, patient_id: str) -> set:
    return set(conn.execute(text(
        'SELECT "tenantId"::text FROM live_chat_conversations WHERE "patientId" = :p'
        " AND type = 'patient_clinic' AND \"deletedAt\" IS NULL"), {"p": patient_id}).scalars())


def update_last_message(conn, conversation_id: str, preview: str, at) -> None:
    conn.execute(text(
        'UPDATE live_chat_conversations SET "lastMessagePreview" = :preview,'
        ' "lastMessageAt" = :at, "updatedAt" = now() WHERE id = :id'),
        {"preview": preview, "at": at, "id": conversation_id})


# --- staff, tenants, patient links ---------------------------------------------

def staff_by_ids(conn, ids: list) -> list:
    return _rows(conn, STAFF + "u.id = ANY(CAST(:ids AS uuid[]))", ids=ids)


def count_active_staff(conn, tenant_id: str) -> int:
    return conn.execute(text(
        f'SELECT count(*) FROM users u WHERE u."tenantId" = :t AND {ACTIVE_STAFF}'
        ' AND u."deletedAt" IS NULL'), {"t": tenant_id}).scalar()


def tenant_name(conn, tenant_id: str):
    return conn.execute(text('SELECT name FROM tenants WHERE id = :id AND "deletedAt" IS NULL'),
                        {"id": tenant_id}).scalar()


def patient_links(conn, patient_id: str) -> list:
    return _rows(conn, (
        'SELECT l."tenantId"::text AS "tenantId", t.name FROM patient_tenant_links l'
        ' LEFT JOIN tenants t ON t.id = l."tenantId" AND t."deletedAt" IS NULL'
        ' WHERE l."patientId" = :p AND l."deletedAt" IS NULL'), p=patient_id)


def tenant_staff(conn, tenant_id: str) -> list:
    return _rows(conn, STAFF + f'u."tenantId" = :t AND {ACTIVE_STAFF} LIMIT 500', t=tenant_id)


def staff_of_tenants(conn, tenant_ids: list) -> list:
    return _rows(conn, STAFF + f'u."tenantId" = ANY(CAST(:t AS uuid[])) AND {ACTIVE_STAFF}'
                              " LIMIT 500", t=tenant_ids)


def search_staff(conn, tenant_id: str) -> list:
    return _rows(conn, STAFF + f'u."tenantId" = :t AND {ACTIVE_STAFF}'
                              " ORDER BY u.email LIMIT 25", t=tenant_id)


def search_patients(conn, tenant_id: str) -> list:
    return _rows(conn, (
        'SELECT p.id::text AS id, p."fullName", p.email, p.avatar, p."patientNumber"'
        ' FROM patient_tenant_links l LEFT JOIN patients p ON p.id = l."patientId"'
        ' AND p."deletedAt" IS NULL WHERE l."tenantId" = :t AND l."deletedAt" IS NULL'
        " LIMIT 25"), t=tenant_id)


def valid_staff_ids(conn, ids: list, tenant_id: str) -> set:
    return set(conn.execute(text(
        f'SELECT u.id::text FROM users u WHERE u.id = ANY(CAST(:ids AS uuid[])) AND {ACTIVE_STAFF}'
        ' AND u."tenantId" = :t AND u."deletedAt" IS NULL'),
        {"ids": ids, "t": tenant_id}).scalars())


def tenant_staff_member(conn, staff_id: str, tenant_id: str):
    return _row(conn, STAFF + f'u.id = :id AND u."tenantId" = :t AND {ACTIVE_STAFF}',
                id=staff_id, t=tenant_id)


def active_staff_member(conn, staff_id: str):
    return _row(conn, STAFF + f"u.id = :id AND {ACTIVE_STAFF}", id=staff_id)


def tenant_link(conn, tenant_id: str, patient_id: str):
    return _row(conn, (
        'SELECT l."patientId"::text AS "patientId", t.name FROM patient_tenant_links l'
        ' LEFT JOIN tenants t ON t.id = l."tenantId" AND t."deletedAt" IS NULL'
        ' WHERE l."tenantId" = :t AND l."patientId" = :p AND l."deletedAt" IS NULL LIMIT 1'),
        t=tenant_id, p=patient_id)


def patient_is_linked(conn, patient_id: str, tenant_id: str):
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "patientId" = :p AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"p": patient_id, "t": tenant_id}).first()


# --- messages and read state ---------------------------------------------------------

def conversation_messages(conn, conversation_id: str) -> list:
    return _rows(conn, MESSAGES + 'm."conversationId" = :id ORDER BY m."createdAt"',
                 id=conversation_id)


def message_by_id(conn, message_id: str):
    return _row(conn, MESSAGES + "m.id = :id", id=message_id)


def insert_message(conn, values: dict):
    return conn.execute(text(
        'INSERT INTO live_chat_messages ("conversationId", "tenantId", "senderType",'
        ' "senderUserId", "senderPatientId", body, attachment) VALUES (:c, :t, :type, :u, :p,'
        ' :body, CAST(:attachment AS jsonb)) RETURNING id::text AS id, "createdAt"'),
        values).mappings().one()


def read_states(conn, conversation_id: str) -> list:
    return _rows(conn, (
        'SELECT "readerType"::text AS "readerType", "readerUserId"::text AS "readerUserId",'
        ' "lastReadAt" FROM live_chat_read_states WHERE "conversationId" = :id'
        ' AND "deletedAt" IS NULL'), id=conversation_id)


def last_read_at(conn, conversation_id: str, match: str, params: dict):
    return conn.execute(text(
        'SELECT "lastReadAt" FROM live_chat_read_states WHERE "conversationId" = :id'
        f' AND "deletedAt" IS NULL AND {match}'), {"id": conversation_id, **params}).scalar()


def count_unread(conn, conversation_id: str, condition: str, values: dict) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM live_chat_messages WHERE "conversationId" = :id'
        f' AND "deletedAt" IS NULL AND {condition}'), values).scalar()


def find_read_state(conn, conversation_id: str, match: str, params: dict):
    return conn.execute(text(
        'SELECT id FROM live_chat_read_states WHERE "conversationId" = :id'
        f' AND "deletedAt" IS NULL AND {match} LIMIT 1'),
        {"id": conversation_id, **params}).scalar()


def update_read_state(conn, state_id, now) -> None:
    conn.execute(text(
        'UPDATE live_chat_read_states SET "lastReadAt" = :now, "updatedAt" = now()'
        " WHERE id = :id"), {"now": now, "id": state_id})


def insert_read_state(conn, conversation_id: str, kind: str, user_id, patient_id, now) -> None:
    conn.execute(text(
        'INSERT INTO live_chat_read_states ("conversationId", "readerType",'
        ' "readerUserId", "readerPatientId", "lastReadAt") VALUES (:id, :type, :u, :p,'
        " :now)"), {"id": conversation_id, "type": kind, "u": user_id,
                   "p": patient_id, "now": now})


# --- patient notifications -------------------------------------------------------------

def find_patient_notification(conn, values: dict):
    return conn.execute(text(
        'SELECT id FROM patient_notifications WHERE "patientId" = :patient'
        ' AND "tenantId" = :tenant AND "entityType" = \'live_chat_conversation\''
        ' AND "entityId" = :entity AND "deletedAt" IS NULL LIMIT 1'), values).scalar()


def update_patient_notification(conn, values: dict) -> None:
    conn.execute(text(
        "UPDATE patient_notifications SET title = :title, message = :message,"
        " type = 'info', \"actionLabel\" = 'Open chat', \"actionUrl\" = :url,"
        ' "updatedAt" = now() WHERE id = :id AND (title, message, type, "actionLabel",'
        ' "actionUrl") IS DISTINCT FROM (:title, :message, \'info\', \'Open chat\','
        " :url)"), values)


def insert_patient_notification(conn, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO patient_notifications ("patientId", "tenantId", title, message,'
        ' type, "entityType", "entityId", "actionLabel", "actionUrl") VALUES'
        " (:patient, :tenant, :title, :message, 'info', 'live_chat_conversation',"
        " :entity, 'Open chat', :url)"), values)


def clear_patient_notices(conn, now, patient_id: str, conversation_id: str) -> None:
    conn.execute(text(
        'UPDATE patient_notifications SET "readAt" = :now, "updatedAt" = now()'
        ' WHERE "patientId" = :p AND "entityType" = :type AND "entityId" = :e'
        ' AND "readAt" IS NULL AND "deletedAt" IS NULL'),
        {"now": now, "p": patient_id, "type": ENTITY, "e": conversation_id})
