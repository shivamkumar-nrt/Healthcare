"""All SQL for patient portal sign-in. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_portal_auth.entity.patient_portal_auth_entity import PATIENT_COLUMNS


def find_patients(conn: Connection, where: str, params: dict) -> list[dict]:
    rows = conn.execute(
        text(f'SELECT {PATIENT_COLUMNS} FROM patients WHERE {where} AND "deletedAt" IS NULL'
             ' ORDER BY "createdAt"'), params).mappings().all()
    found = [dict(row) for row in rows]
    for patient in found:
        patient["tenantIds"] = [str(t) for t in conn.execute(
            text('SELECT "tenantId" FROM patient_tenant_links WHERE "patientId" = :p'
                 ' AND "deletedAt" IS NULL ORDER BY "createdAt"'),
            {"p": patient["id"]}).scalars()]
    return found


def find_tenant_by_slug(conn: Connection, slug: str):
    return conn.execute(
        text('SELECT id, slug, status::text AS status, type::text AS type FROM tenants'
             ' WHERE slug = :s AND "deletedAt" IS NULL'), {"s": slug}).mappings().first()


def find_link(conn: Connection, patient_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT id, "updatedBy"::text AS by, "deletedAt" FROM patient_tenant_links'
             ' WHERE "patientId" = :p AND "tenantId" = :t'),
        {"p": patient_id, "t": tenant_id}).mappings().first()


def insert_link(conn: Connection, patient_id: str, tenant_id: str) -> None:
    conn.execute(
        text('INSERT INTO patient_tenant_links ("patientId", "tenantId", "createdBy",'
             ' "updatedBy") VALUES (:p, :t, :p, :p)'), {"p": patient_id, "t": tenant_id})


def restore_link(conn: Connection, patient_id: str, link_id) -> None:
    conn.execute(
        text('UPDATE patient_tenant_links SET "deletedAt" = NULL, "updatedBy" = :p,'
             ' "updatedAt" = now() WHERE id = :id'),
        {"p": patient_id, "id": link_id})


def count_recent_codes(conn: Connection, patient_id: str, purpose: str) -> int:
    return conn.execute(
        text('SELECT count(*) FROM patient_otps WHERE "patientId" = :p AND purpose = :u'
             ' AND "createdAt" > now() - interval \'15 minutes\' AND "deletedAt" IS NULL'),
        {"p": patient_id, "u": purpose}).scalar_one()


def invalidate_codes(conn: Connection, patient_id: str, purpose: str) -> None:
    conn.execute(
        text('UPDATE patient_otps SET "isUsed" = true, "updatedAt" = now() WHERE "patientId" = :p'
             ' AND purpose = :u AND "isUsed" = false'), {"p": patient_id, "u": purpose})


def insert_code(conn: Connection, digest: str, patient_id: str, purpose: str, expires) -> str:
    return str(conn.execute(
        text('INSERT INTO patient_otps (code, "patientId", "expiresAt", purpose)'
             " VALUES (:c, :p, :e, :u) RETURNING id"),
        {"c": digest, "p": patient_id, "u": purpose, "e": expires}).scalar_one())


def consume_code(conn: Connection, otp_id) -> bool:
    return conn.execute(
        text('UPDATE patient_otps SET "isUsed" = true, "updatedAt" = now() WHERE id = :id'
             ' AND "isUsed" = false'), {"id": otp_id}).rowcount > 0


def find_code(conn: Connection, patient_id: str, digest: str, purpose: str):
    row = conn.execute(
        text('SELECT id, "patientId"::text AS "patientId", "expiresAt"'
             ' FROM patient_otps WHERE "patientId" = :p AND code = :c AND purpose = :u'
             ' AND "isUsed" = false AND "deletedAt" IS NULL ORDER BY "createdAt" DESC'
             " LIMIT 1"),
        {"p": patient_id, "c": digest, "u": purpose}).mappings().first()
    return dict(row) if row else None


def replace_code(conn: Connection, otp_id, digest: str) -> None:
    conn.execute(
        text('UPDATE patient_otps SET code = :c, "updatedAt" = now() WHERE id = :id'),
        {"c": digest, "id": otp_id})


def insert_patient(conn: Connection, name: str, email: str) -> None:
    conn.execute(
        text('INSERT INTO patients ("fullName", "normalizedEmail", email, status)'
             " VALUES (:n, :e, :e, 'ACTIVE')"), {"n": name, "e": email})


def store_password(conn: Connection, patient_id: str, password_hash: str, at) -> None:
    conn.execute(
        text('UPDATE patients SET password = :h, "passwordChangedAt" = :at,'
             ' "updatedAt" = now() WHERE id = :id'),
        {"h": password_hash, "at": at, "id": patient_id})


def set_avatar(conn: Connection, patient_id: str, avatar) -> None:
    conn.execute(
        text('UPDATE patients SET avatar = :a, "updatedAt" = now() WHERE id = :id'
             " AND avatar IS DISTINCT FROM :a"), {"a": avatar, "id": patient_id})
