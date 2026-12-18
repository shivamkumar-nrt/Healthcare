"""Insurance claim register SQL."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import insurance_workflow as workflow
from app.core.insurance import load, plain
from app.common.pipes.pagination import paginate
from app.modules.insurance_claims.entity.insurance_claims_entity import PAGINATION


def load_row(conn: Connection, table: str, row_id, tenant_id: str | None = None,
             lock: bool = False) -> dict | None:
    return load(conn, table, row_id, tenant_id, lock=lock)


def insert_row(conn: Connection, table: str, values: dict) -> str:
    return workflow.insert(conn, table, values)


def save_row(conn: Connection, user, table: str, row_id: str, values: dict) -> None:
    workflow.save(conn, user, table, row_id, values)


def staff_rows(conn: Connection, ids: list[str], tenant_id: str):
    return conn.execute(
        text('SELECT u.id, u.email, p."displayName", p."firstName", p."lastName" FROM users u'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u.id = ANY(CAST(:ids AS uuid[])) AND u."tenantId" = :tenant'
             ' AND u."deletedAt" IS NULL'),
        {"ids": ids, "tenant": tenant_id}).mappings()


def doctor_profile(conn: Connection, doctor_id):
    return conn.execute(
        text('SELECT p."displayName", p."firstName", p."lastName" FROM users u'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u.id = :id AND u."deletedAt" IS NULL'),
        {"id": doctor_id}).mappings().first()


def document_rows(conn: Connection, claim_id: str, tenant_id: str) -> list[dict]:
    rows = conn.execute(
        text('SELECT * FROM insurance_claim_documents WHERE "claimId" = :claim'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL ORDER BY "createdAt" ASC'),
        {"claim": claim_id, "tenant": tenant_id}).mappings().all()
    return [{k: plain(v) for k, v in row.items()} for row in rows]


def timeline_logs(conn: Connection, claim_id: str, tenant_id: str, entity: str):
    return conn.execute(
        text('SELECT id, "actorUserId", "newData", "createdAt" FROM activity_logs'
             ' WHERE "tenantId" = :tenant AND "entityType" = :type AND "entityId" = :id'
             " AND action::text <> 'DOWNLOAD' ORDER BY \"createdAt\" DESC"),
        {"tenant": tenant_id, "type": entity, "id": claim_id}).mappings().all()


def find_scoped(conn: Connection, where: list, params: dict) -> dict | None:
    row = conn.execute(
        text(f"SELECT t.* FROM insurance_claims t WHERE {' AND '.join(where)}"),
        params).mappings().first()
    return None if row is None else {k: plain(v) for k, v in row.items()}


def paginate_claims(conn: Connection, query: dict, where: list, params: dict):
    source = ('insurance_claims t LEFT JOIN patients p ON p.id = t."patientId"'
              ' AND p."deletedAt" IS NULL')
    return paginate(conn, query, PAGINATION, select="t.id", source=source,
                    where=where, params=params)


def count_documents(conn: Connection, claim_id):
    return conn.execute(
        text('SELECT count(*) FROM insurance_claim_documents WHERE "claimId" = :id'),
        {"id": claim_id}).scalar_one()


def claim_summary(conn: Connection, where: list, params: dict):
    return conn.execute(
        text('SELECT count(*) AS "totalClaims", COALESCE(SUM(CASE WHEN t.status IN'
             " ('submitted', 'under_review', 'query_raised', 'approved',"
             " 'partially_approved') THEN COALESCE(t.\"approvedAmount\","
             ' t."claimedAmount") ELSE 0 END), 0) AS "pendingAmount",'
             " COALESCE(SUM(CASE WHEN t.status = 'settled' THEN t.\"settledAmount\""
             ' ELSE 0 END), 0) AS "settledAmount", count(*) FILTER'
             " (WHERE t.status = 'rejected') AS \"rejectedCount\""
             f" FROM insurance_claims t WHERE {' AND '.join(where)}"),
        params).mappings().one()


def find_patient(conn: Connection, patient_id: str, tenant_id: str) -> dict | None:
    row = conn.execute(
        text('SELECT p.id, p."insuranceProvider", p."policyNumber" FROM patients p'
             ' JOIN patient_tenant_links l ON l."patientId" = p.id AND l."tenantId" = :tenant'
             ' AND l."deletedAt" IS NULL WHERE p.id = :id AND p."deletedAt" IS NULL LIMIT 1'),
        {"id": patient_id, "tenant": tenant_id}).mappings().first()
    return None if row is None else {k: plain(v) for k, v in row.items()}


def next_claim_sequence(conn: Connection, tenant_id: str, year: int):
    return conn.execute(
        text('INSERT INTO insurance_claim_counters ("tenantId", "year", "lastNumber")'
             ' VALUES (:tenant, :year, 1) ON CONFLICT ("tenantId", "year") DO UPDATE SET'
             ' "lastNumber" = insurance_claim_counters."lastNumber" + 1,'
             ' "updatedAt" = now() RETURNING "lastNumber"'),
        {"tenant": tenant_id, "year": year}).scalar_one()


def latest_usage_snapshot(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT id, "storageUsedGb" FROM tenant_subscription_usage_snapshots'
             ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
             ' ORDER BY "capturedAt" DESC LIMIT 1'),
        {"tenant": tenant_id}).mappings().first()


def set_storage_used(conn: Connection, snapshot_id, used: str) -> None:
    conn.execute(
        text('UPDATE tenant_subscription_usage_snapshots SET "storageUsedGb" = :used,'
             ' "capturedAt" = now(), "updatedAt" = now() WHERE id = :id'),
        {"used": used, "id": snapshot_id})


def delete_row(conn: Connection, table: str, row_id, tenant_id: str) -> None:
    conn.execute(
        text(f'DELETE FROM {table} WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})


def patient_lookup(conn: Connection, tenant_id: str, search: str, limit: int):
    where = ['p."deletedAt" IS NULL']
    params = {"tenant": tenant_id, "limit": limit}
    if search:
        where.append('(p."fullName" ILIKE :search OR p."patientNumber" ILIKE :search'
                     " OR p.phone ILIKE :search)")
        params["search"] = f"%{search}%"
    return conn.execute(
        text('SELECT p.id, p."fullName", p."patientNumber", p."insuranceProvider",'
             ' p."policyNumber", p."insuranceExpiry" FROM patients p'
             ' JOIN patient_tenant_links l ON l."patientId" = p.id'
             ' AND l."tenantId" = :tenant AND l."deletedAt" IS NULL'
             f" WHERE {' AND '.join(where)} ORDER BY p.\"fullName\" ASC LIMIT :limit"),
        params).mappings().all()


def doctor_lookup(conn: Connection, tenant_id: str, doctor_role_sql: str):
    return conn.execute(
        text('SELECT u.id, u.email, p."displayName", p."firstName", p."lastName"'
             ' FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u."tenantId" = :tenant AND u."isActive" = true'
             f' AND u."deletedAt" IS NULL AND {doctor_role_sql}'
             ' ORDER BY p."firstName" ASC LIMIT 200'),
        {"tenant": tenant_id}).mappings().all()


def invoice_lookup(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text('SELECT id, "invoiceNumber", "invoiceDate", total, "appointmentId"'
             ' FROM patient_invoices WHERE "tenantId" = :tenant AND "patientId" = :patient'
             " AND status::text <> 'cancelled' AND \"deletedAt\" IS NULL"
             ' ORDER BY "invoiceDate" DESC LIMIT 50'),
        {"tenant": tenant_id, "patient": patient_id}).mappings().all()
