"""All SQL for patient portal payments. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.billing.entity.billing_entity import LIVE


def invoice_booking_info(conn: Connection, invoice_id: str, patient_id: str):
    return conn.execute(
        text('SELECT "appointmentId", notes FROM patient_invoices WHERE id = :id'
             ' AND "patientId" = :p'), {"id": invoice_id, "p": patient_id}).one()


def payment_recorded(conn: Connection, tenant: str, gateway_payment_id: str):
    return conn.execute(text(
        'SELECT 1 FROM patient_payments WHERE "tenantId" = :t AND "gatewayPaymentId" = :p'
        f" AND {LIVE}"), {"t": tenant, "p": gateway_payment_id}).first()


def expired_booking_invoices(conn: Connection, now, limit: int) -> list:
    return [dict(r) for r in conn.execute(text(
        'SELECT id, "tenantId", "paymentDeadlineAt" FROM patient_invoices WHERE'
        f' "paymentDeadlineAt" <= :now AND status IN (\'pending\', \'partial\') AND {LIVE}'
        ' ORDER BY "paymentDeadlineAt" ASC LIMIT :n'), {"now": now, "n": limit}
    ).mappings()]


def unsettled_order_invoices(conn: Connection, since, limit: int) -> list:
    return [dict(r) for r in conn.execute(text(
        'SELECT id, "tenantId" FROM patient_invoices WHERE "paymentProviderOrderId" IS'
        " NOT NULL AND status IN ('pending', 'partial', 'cancelled') AND"
        f' "paymentDeadlineAt" IS NULL AND "updatedAt" > :since AND {LIVE}'
        ' ORDER BY "updatedAt" DESC LIMIT :n'),
        {"since": since, "n": limit}).mappings()]


def cancel_unpaid_appointment(conn: Connection, tenant: str, appointment_id, reason: str,
                              now) -> int:
    return conn.execute(text(
        "UPDATE appointments SET status = 'cancelled', \"cancellationReason\" = :why,"
        ' "cancelledAt" = :now, "cancelledByUserId" = NULL, "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :tenant AND status IN'
        " ('scheduled', 'confirmed')"),
        {"why": reason, "now": now, "id": appointment_id, "tenant": tenant}).rowcount
