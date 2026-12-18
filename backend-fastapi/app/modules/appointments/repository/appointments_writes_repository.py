"""SQL for booking, editing, moving and progressing an appointment, and its vitals."""

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db


def invoice_statuses(conn, tenant_id: str, appointment_id: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT status FROM patient_invoices WHERE "appointmentId" = :id'
              ' AND "tenantId" = :tenant AND "deletedAt" IS NULL',
        {"id": appointment_id, "tenant": tenant_id})


def release_payment_hold(conn, tenant_id: str, appointment_id: str) -> None:
    conn.execute(text(
        'UPDATE patient_invoices SET "paymentDeadlineAt" = NULL, "updatedAt" = now()'
        ' WHERE "appointmentId" = :id AND "tenantId" = :tenant AND status::text IN'
        " ('pending', 'partial') AND \"paymentDeadlineAt\" IS NOT NULL"),
        {"id": appointment_id, "tenant": tenant_id})


def day_tokens(conn, tenant_id: str, branch_id: str, day: str, visit_type: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT id, "tokenNumber" FROM appointments WHERE "tenantId" = :tenant AND'
              ' "branchId" = :branch AND "appointmentDate" = :day AND "visitType"::text = :type'
              ' AND "deletedAt" IS NULL',
        {"tenant": tenant_id, "branch": branch_id, "day": day, "type": visit_type})


def update_appointment(conn, appointment_id: str, values: dict) -> None:
    changes = ", ".join(f'"{key}" = :{key}' for key in values)
    conn.execute(text(f'UPDATE appointments SET {changes}, "updatedAt" = now() WHERE id = :_id'),
                 {**values, "_id": appointment_id})


def linked_patient(conn, tenant_id: str, patient_id: str) -> dict | None:
    return db.one(conn, 'SELECT p.id FROM patient_tenant_links l JOIN patients p ON p.id ='
                        ' l."patientId" AND p."deletedAt" IS NULL WHERE l."patientId" = :id'
                        ' AND l."tenantId" = :tenant AND l."deletedAt" IS NULL',
                  {"id": patient_id, "tenant": tenant_id})


def insert_appointment(conn, values: dict) -> str:
    names = ", ".join(f'"{k}"' for k in values)
    return str(conn.execute(text(
        f"INSERT INTO appointments ({names}) VALUES ({', '.join(f':{k}' for k in values)})"
        " RETURNING id"), values).scalar_one())


def active_room(conn, tenant_id: str, room_id) -> dict | None:
    return db.one(conn, 'SELECT id, "branchId" FROM procedure_rooms WHERE id = :id AND "tenantId"'
                        ' = :tenant AND "isActive" AND "deletedAt" IS NULL',
                  {"id": room_id, "tenant": tenant_id})


def stamp_cancelled(conn, appointment_id: str) -> None:
    conn.execute(text('UPDATE appointments SET "cancelledAt" = now() WHERE id = :id'),
                 {"id": appointment_id})


def vitals_row(conn, key: dict) -> dict | None:
    return db.one(conn, 'SELECT id FROM appointment_vitals WHERE "tenantId" = :tenant AND'
                        ' "appointmentId" = :appointment AND "deletedAt" IS NULL', key)


def update_vitals(conn, vitals_id, values: dict) -> None:
    changes = ", ".join(f'"{k}" = :{k}' for k in values)
    differs = " OR ".join(f'"{k}" IS DISTINCT FROM :{k}' for k in values)
    conn.execute(text(f'UPDATE appointment_vitals SET {changes}, "updatedAt" = now()'
                      f" WHERE id = :_id AND ({differs})"),
                 {**values, "_id": vitals_id})


def insert_vitals(conn, insert: dict) -> None:
    conn.execute(text(
        f"INSERT INTO appointment_vitals ({', '.join(chr(34) + k + chr(34) for k in insert)})"
        f" VALUES ({', '.join(f':{k}' for k in insert)})"), insert)


def saved_vitals(conn, key: dict) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointment_vitals WHERE "tenantId" = :tenant AND'
                        ' "appointmentId" = :appointment AND "deletedAt" IS NULL', key)
