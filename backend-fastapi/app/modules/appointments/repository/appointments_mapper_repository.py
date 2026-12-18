"""SQL for loading appointments with their billing and linked procedure sittings."""

from sqlalchemy.engine import Connection

from app.modules.appointments.repository import appointments_repository as db


def find_id(conn: Connection, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(
        conn, 'SELECT id FROM appointments WHERE id = :id AND "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL', {"id": appointment_id, "tenant": tenant_id})


def invoice_of(conn: Connection, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "appointmentId" = :id'
                        ' AND "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1',
                  {"id": appointment_id, "tenant": tenant_id})


def invoices_of(conn: Connection, tenant_id: str, ids: list[str]) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant'
                         ' AND "appointmentId" IN :ids AND "deletedAt" IS NULL',
                   {"tenant": tenant_id, "ids": ids})


def linked_sittings(conn: Connection, tenant_id: str, ids: list[str], groups: list,
                    match: str) -> list[dict]:
    return db.rows(
        conn,
        'SELECT s.*, pc.id AS "pcId", pc.name AS "pcName", pc."baseCost" FROM'
        ' procedure_scheduled_cases s LEFT JOIN procedure_catalog pc ON pc.id = s."procedureId"'
        ' AND pc."deletedAt" IS NULL WHERE s."tenantId" = :tenant AND s."deletedAt" IS NULL'
        f" AND s.status::text != 'Cancelled' AND {match}"
        ' ORDER BY s."scheduledDate", s."scheduledTime"',
        {"tenant": tenant_id, "ids": ids, "groups": groups})
