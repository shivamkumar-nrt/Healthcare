"""All SQL for the invoices: the list, the bill's writes, the audit trail and the printed invoice.
Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text

from app.core import branches
from app.common.pipes.pagination import paginate
from app.modules.appointments.repository import appointments_repository as db
from app.modules.billing.entity.billing_entity import LIVE, NIL_ACTOR

# Shared relation readers of the appointments module, used by the bill's mapper.
keyed, grouped, users, time_zone = db.keyed, db.grouped, db.users, db.time_zone

# ── The invoice and its audit trail ─────────────────────────────────────────

def invoices_by_ids(conn, tenant_id: str, ids: list) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND id IN :ids AND'
              f" {LIVE}", {"tenant": tenant_id, "ids": ids})


def invoice_id_for_appointment(conn, tenant_id: str, appointment_id: str):
    return conn.execute(text(
        'SELECT id FROM patient_invoices WHERE "appointmentId" = :id AND "tenantId" = :tenant'
        f" AND {LIVE} LIMIT 1"), {"id": appointment_id, "tenant": tenant_id}).scalar()


def insert_activity(conn, tenant_id: str, user_id: str | None, action: str, entity_type: str,
                    entity_id: str, new: dict) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "newData") VALUES (:tenant, :user, \'tenant\','
        " :action, :type, :entity, CAST(:new AS jsonb))"),
        {"tenant": tenant_id, "user": user_id or NIL_ACTOR, "action": action,
         "type": entity_type, "entity": str(entity_id), "new": json.dumps(new)})


# ── The list and its exports ────────────────────────────────────────────────

def scope(conn, user, active, where: list, params: dict, alias: str = "i") -> None:
    allowed = branches.branch_filter_ids(conn, user, active)
    where += [f'{alias}."tenantId" = :tenant', f'{alias}."deletedAt" IS NULL']
    params["tenant"] = user.tenant_id
    if allowed is None:
        return
    if not allowed:
        where.append("1 = 0")
        return
    where.append(f'{alias}."branchId" = ANY(CAST(:branches AS uuid[]))')
    params["branches"] = allowed


def paginate_invoices(conn, query: dict, config, where: list, params: dict):
    return paginate(conn, query, config, select="i.id",
                    source="patient_invoices i", where=where, params=params)


def visible_invoice_ids(conn, where: list, params: dict) -> set:
    return {str(v) for v in conn.execute(text(
        f"SELECT i.id FROM patient_invoices i WHERE {' AND '.join(where)}"), params).scalars()}


# ── What can be billed ──────────────────────────────────────────────────────

def catalog_rows(conn, table: str, tenant_id: str) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM {table} WHERE "tenantId" = :tenant AND "isActive" = true'
              f" AND {LIVE} ORDER BY name", {"tenant": tenant_id})


def visit_appointments(conn, where: list, params: dict) -> list[dict]:
    return db.rows(
        conn, f"SELECT a.* FROM appointments a WHERE {' AND '.join(where)} AND"
              " a.\"patientId\" = :patient AND a.status <> 'cancelled' ORDER BY"
              ' a."appointmentDate" DESC, a."startTime" DESC LIMIT 20', params)


def invoices_of_appointments(conn, key: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND'
              f' "appointmentId" IN :ids AND {LIVE}', key)


def services_of_appointments(conn, key: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM appointment_services WHERE "tenantId" = :tenant AND'
              f' "appointmentId" IN :ids AND {LIVE} ORDER BY "sortOrder"', key)


def bookings_of_appointments(conn, key: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM procedure_bookings WHERE "tenantId" = :tenant AND'
              f' "appointmentId" IN :ids AND {LIVE}', key)


def invoices_by_markers(conn, tenant_id: str, markers: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND'
              f' "appointmentId" IS NULL AND notes LIKE ANY(:markers) AND {LIVE}',
        {"tenant": tenant_id, "markers": markers})


def doctor_profiles(conn, doctor_ids: list) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM user_profiles WHERE "userId" IN :ids AND {LIVE}',
        {"ids": doctor_ids})


# ── Raising a bill ──────────────────────────────────────────────────────────

def tax_rate(conn, tenant_id: str, tax_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM tax_rates WHERE id = :id AND "tenantId" = :tenant AND'
                        f" {LIVE}", {"id": tax_id, "tenant": tenant_id})


def last_invoice_number(conn, prefix: str):
    return conn.execute(text(
        'SELECT "invoiceNumber" FROM patient_invoices WHERE "invoiceNumber" LIKE :prefix AND'
        f' {LIVE} ORDER BY "invoiceNumber" DESC LIMIT 1'), {"prefix": f"{prefix}%"}).scalar()


def patient_linked(conn, tenant_id: str, patient_id: str) -> bool:
    return bool(conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "patientId" = :patient AND'
        f' "tenantId" = :tenant AND {LIVE}'),
        {"patient": patient_id, "tenant": tenant_id}).first())


def find_appointment(conn, tenant_id: str, appointment_id) -> dict | None:
    return db.one(conn, 'SELECT * FROM appointments WHERE id = :id AND "tenantId" = :tenant AND'
                        f" {LIVE}", {"tenant": tenant_id, "id": appointment_id})


def has_procedure_booking(conn, tenant_id: str, appointment_id: str) -> bool:
    return bool(db.one(conn, 'SELECT id FROM procedure_bookings WHERE "tenantId" = :tenant AND'
                             f' "appointmentId" = :id AND {LIVE} LIMIT 1',
                       {"tenant": tenant_id, "id": appointment_id}))


def invoice_of_appointment(conn, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND'
                        f' "appointmentId" = :id AND {LIVE} LIMIT 1',
                  {"tenant": tenant_id, "id": appointment_id})


def find_booking(conn, tenant_id: str, booking_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM procedure_bookings WHERE id = :id AND "tenantId" = :tenant'
                        f" AND {LIVE}", {"tenant": tenant_id, "id": booking_id})


def invoice_of_marker(conn, tenant_id: str, marker: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND notes LIKE'
                        f" :marker AND {LIVE} LIMIT 1", {"tenant": tenant_id, "marker": marker})


# ── Money in and out ────────────────────────────────────────────────────────

def payment_invoice_for_gateway(conn, tenant_id: str, payment_id: str):
    return conn.execute(text(
        'SELECT "invoiceId" FROM patient_payments WHERE "tenantId" = :tenant AND'
        f' "gatewayPaymentId" = :payment AND {LIVE} LIMIT 1'),
        {"tenant": tenant_id, "payment": payment_id}).scalar()


def session_capacity(conn, session_id):
    return conn.execute(text(
        f'SELECT "maxPatientsPerSlot" FROM schedule_sessions WHERE id = :id AND {LIVE}'),
        {"id": session_id}).scalar()


def taken_slots(conn, appointment: dict) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM appointments WHERE "tenantId" = :tenant AND "doctorId" = :doctor'
        ' AND "appointmentDate" = :day AND "startTime" = :start AND status NOT IN'
        f" ('cancelled', 'no_show') AND id <> :id AND {LIVE}"),
        {"tenant": appointment["tenantId"], "doctor": appointment["doctorId"],
         "day": appointment["appointmentDate"], "start": appointment["startTime"],
         "id": appointment["id"]}).scalar_one()


def restore_appointment(conn, appointment_id) -> bool:
    return conn.execute(text(
        'UPDATE appointments SET status = \'scheduled\', "cancellationReason" = NULL,'
        ' "cancelledAt" = NULL, "cancelledByUserId" = NULL, "updatedAt" = now() WHERE id = :id'
        " AND status = 'cancelled'"), {"id": appointment_id}).rowcount > 0


def appointment_doctor(conn, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT "doctorId" FROM appointments WHERE id = :id AND "tenantId" = :tenant'
        f" AND {LIVE}"), {"id": appointment_id, "tenant": tenant_id}).scalar()


def latest_payment_amount(conn, tenant_id: str, invoice_id: str):
    return conn.execute(text(
        'SELECT amount FROM patient_payments WHERE "invoiceId" = :id AND "tenantId" ='
        f" :tenant AND status = 'success' AND {LIVE} ORDER BY \"paidAt\" DESC LIMIT 1"),
        {"id": invoice_id, "tenant": tenant_id}).scalar()


def has_pending_refund(conn, tenant_id: str, invoice_id: str) -> bool:
    return bool(conn.execute(text(
        'SELECT 1 FROM patient_refunds WHERE "invoiceId" = :id AND "tenantId" = :tenant AND'
        f" status = 'pending' AND {LIVE}"), {"id": invoice_id, "tenant": tenant_id}).first())


def pending_refund(conn, tenant_id: str, invoice_id: str):
    return conn.execute(text(
        'SELECT * FROM patient_refunds WHERE "invoiceId" = :id AND "tenantId" = :tenant AND'
        f" status = 'pending' AND {LIVE} ORDER BY \"createdAt\" DESC LIMIT 1"),
        {"id": invoice_id, "tenant": tenant_id}).mappings().first()


def invoice_item(conn, item_id: str) -> dict:
    return dict(conn.execute(text("SELECT * FROM patient_invoice_items WHERE id = :id"),
                             {"id": item_id}).mappings().one())
