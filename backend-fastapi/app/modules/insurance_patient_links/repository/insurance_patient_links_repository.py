"""All SQL for patient insurance links. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.insurance_patient_links.entity.insurance_patient_links_entity import PAGINATION, TABLE


def update_changed(conn: Connection, row_id: str, tenant_id: str, changed: dict) -> None:
    assignments = ", ".join(f'"{name}" = :{name}' for name in changed)
    conn.execute(
        text(f'UPDATE {TABLE} SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {**changed, "id": row_id, "tenant": tenant_id})


def paginate_links(conn: Connection, query: dict, where: list, params: dict):
    return paginate(
        conn, query, PAGINATION, select="t.id",
        source=f'{TABLE} t LEFT JOIN patients p ON p.id = t."patientId"'
               ' AND p."deletedAt" IS NULL',
        where=where, params=params)


def tenant_patient(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(text(
        'SELECT p."fullName", p.gender, p."dateOfBirth" FROM patient_tenant_links l'
        ' JOIN patients p ON p.id = l."patientId" AND p."deletedAt" IS NULL'
        ' WHERE l."patientId" = :patient AND l."tenantId" = :tenant AND l."deletedAt" IS NULL'),
        {"patient": patient_id, "tenant": tenant_id}).mappings().first()


def patient_in_tenant(conn: Connection, patient_id: str, tenant_id: str) -> bool:
    return conn.execute(
        text('SELECT 1 FROM patient_tenant_links WHERE "patientId" = :patient'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"patient": patient_id, "tenant": tenant_id}).first() is not None


def appointment_matches(conn: Connection, appointment_id: str, tenant_id: str, branch_id: str,
                        patient_id: str) -> bool:
    return conn.execute(
        text('SELECT 1 FROM appointments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "branchId" = :branch AND "patientId" = :patient AND "deletedAt" IS NULL'),
        {"id": appointment_id, "tenant": tenant_id, "branch": branch_id,
         "patient": patient_id}).first() is not None


def value_in_use(conn: Connection, tenant_id: str, column: str, value, exclude) -> bool:
    sql = (f'SELECT 1 FROM {TABLE} WHERE "tenantId" = :tenant AND "{column}" = :value'
           ' AND "deletedAt" IS NULL')
    if exclude:
        sql += " AND id != :exclude"
    return conn.execute(
        text(sql), {"tenant": tenant_id, "value": value, "exclude": exclude}
    ).first() is not None


def insert(conn: Connection, values: dict) -> str:
    names = ", ".join(f'"{name}"' for name in values)
    marks = ", ".join(f":{name}" for name in values)
    return str(conn.execute(
        text(f"INSERT INTO {TABLE} ({names}) VALUES ({marks}) RETURNING id"), values
    ).scalar_one())


def soft_delete(conn: Connection, row_id: str, tenant_id: str) -> None:
    conn.execute(
        text(f'UPDATE {TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})


def is_empanelled(conn: Connection, entity: dict, today: str, any_tpa: bool) -> bool:
    sql = ('SELECT 1 FROM hospital_insurance_mappings WHERE "tenantId" = :tenant'
           ' AND "branchId" = :branch AND "insurerId" = :insurer AND "isActive" = true'
           ' AND "deletedAt" IS NULL'
           ' AND ("effectiveFrom" IS NULL OR "effectiveFrom" <= :today)'
           ' AND ("effectiveTo" IS NULL OR "effectiveTo" >= :today)')
    if not any_tpa and entity["tpaId"]:
        sql += ' AND ("tpaId" = :tpa OR "tpaId" IS NULL)'
    return conn.execute(text(sql), {
        "tenant": entity["tenantId"], "branch": entity["branchId"],
        "insurer": entity["insurerId"], "today": today, "tpa": entity["tpaId"]}
    ).first() is not None
