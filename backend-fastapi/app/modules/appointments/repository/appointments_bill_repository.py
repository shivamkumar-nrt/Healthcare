"""SQL for the procedures linked to a consultation from the visit's bill."""

from sqlalchemy import text

from app.modules.billing.entity.billing_entity import LIVE


def active_row(conn, table: str, tenant_id: str, row_id, extra: str = ""):
    return conn.execute(text(
        f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant AND "isActive" = true'
        f" AND {LIVE}{extra}"), {"id": row_id, "tenant": tenant_id}).mappings().first()


def linked_cases(conn, tenant_id: str, appointment_id: str):
    return conn.execute(text(
        'SELECT * FROM procedure_scheduled_cases WHERE "tenantId" = :tenant AND'
        f' "sourceAppointmentId" = :id AND {LIVE}'
        ' ORDER BY "scheduledDate", "scheduledTime", "createdAt"'),
        {"tenant": tenant_id, "id": appointment_id}).mappings()


def update_case_links(conn, extra: dict, case_id) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in extra)
    conn.execute(text(f'UPDATE procedure_scheduled_cases SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**extra, "_id": case_id})


def cancel_case(conn, case_id) -> None:
    conn.execute(text(
        'UPDATE procedure_scheduled_cases SET status = \'Cancelled\', "updatedAt" = now()'
        " WHERE id = :id"), {"id": case_id})
