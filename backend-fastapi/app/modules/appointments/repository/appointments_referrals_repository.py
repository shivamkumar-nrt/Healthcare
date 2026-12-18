"""SQL for appointment referrals: the list, lookups and the writes."""

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db


def summary(conn, clause: str, params: dict) -> dict:
    return db.one(
        conn, "SELECT count(*) FILTER (WHERE r.status::text = 'Pending') AS pending,"
              " count(*) FILTER (WHERE r.status::text = 'Completed') AS completed,"
              " count(*) FILTER (WHERE r.\"referralType\"::text = 'External-Out') AS \"externalOut\","
              " count(*) FILTER (WHERE r.\"referralType\"::text = 'External-In') AS \"externalIn\","
              f" count(*) AS total{clause}", params)


def page(conn, clause: str, ordered: str, params: dict, limit: int, offset: int) -> list[dict]:
    return db.rows(conn, f"SELECT r.*{clause} ORDER BY {ordered} LIMIT :_limit OFFSET :_offset",
                   {**params, "_limit": limit, "_offset": offset})


def by_id_for_tenant(conn, referral_id: str, tenant_id: str) -> dict | None:
    return db.one(
        conn, 'SELECT * FROM appointment_referrals WHERE id = :id AND "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL', {"id": referral_id, "tenant": tenant_id})


def live_appointment_id(conn, appointment_id: str, tenant_id: str) -> dict | None:
    return db.one(conn, 'SELECT id FROM appointments WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "deletedAt" IS NULL',
                  {"id": appointment_id, "tenant": tenant_id})


def for_source_appointment(conn, tenant_id: str, appointment_id: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM appointment_referrals WHERE "tenantId" = :tenant'
              ' AND "sourceAppointmentId" = :id AND "deletedAt" IS NULL ORDER BY "createdAt" DESC',
        {"tenant": tenant_id, "id": appointment_id})


# -- writes ------------------------------------------------------------------

def linked_patient(conn, patient_id: str, tenant_id: str) -> dict | None:
    return db.one(
        conn, 'SELECT 1 AS ok FROM patient_tenant_links l JOIN patients p ON p.id ='
              ' l."patientId" AND p."deletedAt" IS NULL WHERE l."patientId" = :id'
              ' AND l."tenantId" = :tenant AND l."deletedAt" IS NULL',
        {"id": patient_id, "tenant": tenant_id})


def source_visit(conn, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT id, "patientId", status FROM appointments WHERE id = :id AND'
                        ' "tenantId" = :tenant AND "deletedAt" IS NULL',
                  {"id": appointment_id, "tenant": tenant_id})


def latest_visit(conn, tenant_id: str, patient_id: str, doctor_id) -> dict | None:
    return db.one(
        conn, 'SELECT id FROM appointments WHERE "tenantId" = :tenant AND "patientId" = :patient'
              ' AND "deletedAt" IS NULL AND status::text NOT IN (\'cancelled\', \'no_show\')'
              ' ORDER BY CASE WHEN "doctorId" = :doctor THEN 0 ELSE 1 END,'
              ' "appointmentDate" DESC, "startTime" DESC LIMIT 1',
        {"tenant": tenant_id, "patient": patient_id, "doctor": doctor_id})


def patient_notification_id(conn, values: dict):
    return conn.execute(text(
        'SELECT id::text FROM patient_notifications WHERE "patientId" = :patient AND'
        ' "tenantId" = :tenant AND "entityType" = :type AND "entityId" = :entity'
        ' AND "deletedAt" IS NULL LIMIT 1'), values).scalar()


def update_patient_notification(conn, params: dict) -> None:
    conn.execute(text(
        "UPDATE patient_notifications SET title = :title, message = :message,"
        ' type = :kind, "updatedAt" = now() WHERE id = :id AND (title, message)'
        " IS DISTINCT FROM (:title, :message)"), params)


def insert_patient_notification(conn, values: dict):
    return conn.execute(text(
        'INSERT INTO patient_notifications ("patientId", "tenantId", title, message,'
        ' type, "entityType", "entityId", "actionLabel", "actionUrl") VALUES'
        " (:patient, :tenant, :title, :message, :kind, :type, :entity, NULL, NULL)"
        " RETURNING id::text"), values).scalar_one()


def tenant_name(conn, tenant_id: str) -> dict | None:
    return db.one(conn, "SELECT name FROM tenants WHERE id = :id", {"id": tenant_id})


def referral_by_id(conn, referral_id: str) -> dict | None:
    return db.one(conn, "SELECT * FROM appointment_referrals WHERE id = :id",
                  {"id": referral_id})


def latest_number(conn, tenant_id: str, like: str) -> dict | None:
    return db.one(conn, 'SELECT "referralNumber" FROM appointment_referrals WHERE'
                        ' "tenantId" = :tenant AND "referralNumber" LIKE :like AND'
                        ' "deletedAt" IS NULL ORDER BY "referralNumber" DESC LIMIT 1',
                  {"tenant": tenant_id, "like": like})


def insert_referral(conn, values: dict) -> str:
    names = ", ".join(f'"{k}"' for k in values)
    return str(conn.execute(text(
        f"INSERT INTO appointment_referrals ({names}) VALUES"
        f" ({', '.join(f':{k}' for k in values)}) RETURNING id"), values).scalar_one())


def live_visit(conn, appointment_id: str, tenant_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointments WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "deletedAt" IS NULL',
                  {"id": appointment_id, "tenant": tenant_id})


def update_referral(conn, changed: dict, referral_id) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f'UPDATE appointment_referrals SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**changed, "_id": referral_id})
