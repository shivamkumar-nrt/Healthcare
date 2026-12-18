"""SQL for the Consultation Record page."""

from app.modules.appointments.repository import appointments_repository as db

_LIVE = ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'


def invoice_of(conn, params: dict) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "appointmentId" = :id' + _LIVE
                  + " LIMIT 1", params)


def invoice_items(conn, params: dict) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM patient_invoice_items WHERE "invoiceId" = :id' + _LIVE
                   + ' ORDER BY "sortOrder"', params)


def invoice_payments(conn, params: dict) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM patient_payments WHERE "invoiceId" = :id' + _LIVE
                   + ' ORDER BY "paidAt" DESC', params)


def appointment(conn, params: dict) -> dict | None:
    return db.one(conn, "SELECT * FROM appointments WHERE id = :id" + _LIVE, params)


def service_lines(conn, params: dict) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM appointment_services WHERE "appointmentId" = :id'
                   + _LIVE + ' ORDER BY "sortOrder", "createdAt"', params)


def prescription_by(conn, column: str, params: dict) -> dict | None:
    return db.one(conn, f'SELECT * FROM appointment_prescriptions WHERE "{column}" = :id'
                  + _LIVE + " LIMIT 1", params)


def referrals(conn, params: dict) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM appointment_referrals WHERE "sourceAppointmentId" ='
                         " :id" + _LIVE + ' ORDER BY "createdAt"', params)


def booking_group(conn, params: dict) -> dict | None:
    return db.one(conn, "SELECT reference FROM booking_groups WHERE id = :id" + _LIVE, params)
