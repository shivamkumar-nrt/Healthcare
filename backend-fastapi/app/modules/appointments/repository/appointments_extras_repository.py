"""SQL for doctor notes, service lines, repeating courses and follow-up booking."""

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db


# -- doctor notes ------------------------------------------------------------

def own_note(conn, key: dict) -> dict | None:
    return db.one(conn, 'SELECT id FROM appointment_doctor_notes WHERE "tenantId" ='
                        ' :tenant AND "appointmentId" = :id AND "authorUserId" = :author'
                        ' AND "deletedAt" IS NULL', key)


def delete_note(conn, note_id) -> None:
    conn.execute(text("DELETE FROM appointment_doctor_notes WHERE id = :id"), {"id": note_id})


def tenant_user_ids(conn, tenant_id: str, ids: list) -> list[dict]:
    return db.rows(
        conn, 'SELECT id FROM users WHERE id IN :ids AND "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL', {"ids": ids, "tenant": tenant_id})


def update_note(conn, params: dict) -> None:
    conn.execute(text(
        "UPDATE appointment_doctor_notes SET items = CAST(:items AS jsonb),"
        ' "sharedWithUserIds" = CAST(:shared AS jsonb), "updatedAt" = now()'
        ' WHERE id = :id AND (items::jsonb, "sharedWithUserIds"::jsonb) IS DISTINCT FROM'
        " (CAST(:items AS jsonb), CAST(:shared AS jsonb))"), params)


def insert_note(conn, params: dict):
    return conn.execute(text(
        'INSERT INTO appointment_doctor_notes ("tenantId", "appointmentId", "patientId",'
        ' "authorUserId", items, "sharedWithUserIds") VALUES (:tenant, :appointment,'
        " :patient, :author, CAST(:items AS jsonb), CAST(:shared AS jsonb)) RETURNING id"),
        params).scalar_one()


def note_by_id(conn, note_id) -> dict | None:
    return db.one(conn, "SELECT * FROM appointment_doctor_notes WHERE id = :id", {"id": note_id})


# -- service lines -----------------------------------------------------------

def catalog_service(conn, tenant_id: str, catalog_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM procedure_catalog WHERE id = :id AND'
                        ' "tenantId" = :tenant AND "deletedAt" IS NULL',
                  {"id": catalog_id, "tenant": tenant_id})


def service_line_count(conn, key: dict):
    return db.one(conn, 'SELECT count(*) AS n FROM appointment_services WHERE "tenantId" ='
                        ' :tenant AND "appointmentId" = :id AND "deletedAt" IS NULL', key)["n"]


def insert_service(conn, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO appointment_services ("tenantId", "appointmentId", source,'
        ' "procedureCatalogId", name, quantity, "unitPrice", amount, "sortOrder") VALUES'
        " (:tenant, :id, :source, :catalog, :name, :quantity, :price, :amount, :position)"),
        params)


def service_line(conn, tenant_id: str, appointment_id: str, line_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointment_services WHERE id = :line AND'
                        ' "appointmentId" = :id AND "tenantId" = :tenant'
                        ' AND "deletedAt" IS NULL',
                  {"line": line_id, "id": appointment_id, "tenant": tenant_id})


def delete_service(conn, line_id: str) -> None:
    conn.execute(text("DELETE FROM appointment_services WHERE id = :id"), {"id": line_id})


# -- repeating course --------------------------------------------------------

def insert_appointment(conn, values: dict) -> str:
    names = ", ".join(f'"{k}"' for k in values)
    return str(conn.execute(text(
        f"INSERT INTO appointments ({names}) VALUES ({', '.join(f':{k}' for k in values)})"
        " RETURNING id"), values).scalar_one())


def insert_series(conn, params: dict) -> str:
    return str(conn.execute(text(
        'INSERT INTO appointment_series ("tenantId", "patientId", "branchId", frequency,'
        ' "interval", "occurrenceCount", "startDate", "endDate", status, "createdByUserId")'
        " VALUES (:tenant, :patient, :branch, :frequency, :interval, :count, :start, :end,"
        " 'active', :user) RETURNING id"), params).scalar_one())


def shrink_series(conn, params: dict) -> None:
    conn.execute(text('UPDATE appointment_series SET "occurrenceCount" = :count,'
                      ' "endDate" = :end, "updatedAt" = now() WHERE id = :id'), params)


# -- follow-ups --------------------------------------------------------------

def live_appointment_id(conn, tenant: str, appointment_id) -> dict | None:
    return db.one(
        conn, 'SELECT id FROM appointments WHERE id = :id AND "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL', {"id": appointment_id, "tenant": tenant})


def prescription_by(conn, column: str, key: dict) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointment_prescriptions WHERE "tenantId" = :tenant'
                        f' AND "{column}" = :id AND "deletedAt" IS NULL LIMIT 1', key)


def set_appointment_status(conn, params: dict) -> None:
    conn.execute(text('UPDATE appointments SET status = :status, "updatedAt" = now()'
                      ' WHERE id = :id AND "tenantId" = :tenant'), params)


def update_prescription(conn, changed: dict, prescription_id) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f'UPDATE appointment_prescriptions SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**changed, "_id": prescription_id})
