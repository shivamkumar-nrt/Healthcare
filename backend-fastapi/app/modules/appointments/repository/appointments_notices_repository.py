"""SQL for the staff notices about appointments."""

from app.modules.appointments.repository import appointments_repository as db


def appointment_facts(conn, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointments WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "deletedAt" IS NULL',
                  {"id": appointment_id, "tenant": tenant_id})
