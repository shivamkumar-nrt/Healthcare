"""What the patient and the staff hear about a bill. Port of the invoice parts of
PatientCommunicationsService; nothing here may fail the change it reports."""

import logging
import threading

from app.core import mail, staff_notice, staff_notify
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.billing.repository import billing_notices_repository as repo
from app.modules.billing.service.billing_common_service import amount

logger = logging.getLogger("klinivate")

money = invoicing.amount_text


def _context(engine, invoice_id: str):
    with engine.connect() as conn:
        row = repo.invoice_context(conn, invoice_id)
    if not row:
        return None
    return {
        "patient": str(row["pid"]), "tenant": str(row["tenantId"]), "email": row["patientEmail"],
        "phone": row["patientPhone"],
        "name": row["patientName"] or "Patient",
        "clinic": "Clinic" if row["clinicName"] is None else row["clinicName"],
        "number": row["invoiceNumber"], "date": f"{row['invoiceDate']:%Y-%m-%d}",
        "currency": row["currency"] or "INR", "due": amount(row["amountDue"]),
        "total": amount(row["total"]) if row.get("total") is not None else 0,
    }


def upsert_patient(engine, patient_id: str, tenant_id: str, *, title: str, message: str,
                   kind: str, entity_type: str, entity_id: str, url: str,
                   renotify: bool = False) -> None:
    """createOrUpdateNotification: one row per patient and record."""
    values = {"patient": patient_id, "tenant": tenant_id, "title": title, "message": message,
              "kind": kind, "type": entity_type, "entity": str(entity_id), "url": url}
    with engine.begin() as conn:
        found = repo.find_notification(conn, values)
        if found and renotify:
            repo.hide_notification(conn, found)
            found = None
        if found:
            repo.update_notification(conn, {**values, "id": found})
        else:
            repo.insert_notification(conn, values)


def _mail(engine, context: dict, identifier: str, values: dict) -> None:
    """NestJS queues patient mail; a failure is only logged."""
    def run():
        try:
            mail.send_template(engine, context["email"], identifier, values)
        except Exception as error:
            logger.warning("Patient mail %s failed: %s", identifier, type(error).__name__)

    threading.Thread(target=run, daemon=True).start()


def _send(engine, context: dict, invoice_id: str, event: str, *, title: str, message: str,
          kind: str, entity_type: str, renotify: bool = False) -> None:
    upsert_patient(engine, context["patient"], context["tenant"], title=title, message=message,
                   kind=kind, entity_type=entity_type, entity_id=invoice_id,
                   url=f"/invoices/{invoice_id}", renotify=renotify)
    staff_notice.send_for_event(engine, context["tenant"], event, title, message, context["email"])


def _base(context: dict) -> dict:
    return {"patientName": context["name"], "clinicName": context["clinic"],
            "invoiceNumber": context["number"]}


def invoice_generated(engine, invoice_id: str, resend: bool = False) -> None:
    context = _context(engine, invoice_id)
    if not context:
        return
    title = f"{context['clinic']} invoice ready"
    message = (f"Invoice {context['number']} dated {context['date']} is now available in your"
               " portal.")
    _send(engine, context, invoice_id, "invoice_generated", title=title, message=message,
          kind="info", entity_type="patient_invoice_generated", renotify=resend)
    if context["email"]:
        _mail(engine, context, "patient_invoice_generated", {
            **_base(context), "invoiceDate": context["date"], "amountDue": context["due"],
            "currency": context["currency"]})


def payment_success(engine, invoice_id: str) -> None:
    try:
        context = _context(engine, invoice_id)
        if not context:
            return
        _send(engine, context, invoice_id, "payment_received",
              title=f"{context['clinic']} payment received",
              message=f"Payment for invoice {context['number']} was received successfully.",
              kind="success", entity_type="patient_payment_success")
        if not context["email"]:
            return
        with engine.connect() as conn:
            latest = repo.latest_success_payment(conn, invoice_id)
        _mail(engine, context, "patient_payment_success", {
            **_base(context), "amountPaid": amount(latest and latest["amount"]),
            "currency": context["currency"],
            "paymentMethod": latest["method"] if latest else "Payment",
            "paymentDate": f"{latest['paidAt']:%Y-%m-%d}" if latest else context["date"]})
    except Exception as error:
        logger.warning("Payment notice failed: %s", type(error).__name__)


def refund_requested(engine, invoice_id: str) -> None:
    try:
        context = _context(engine, invoice_id)
        if not context:
            return
        _send(engine, context, invoice_id, "refund_processed",
              title=f"{context['clinic']} refund requested",
              message=f"Your refund request for invoice {context['number']} has been recorded.",
              kind="warning", entity_type="patient_refund_requested")
        if not context["email"]:
            return
        with engine.connect() as conn:
            latest = repo.latest_refund_amount(conn, invoice_id)
        _mail(engine, context, "patient_refund_requested", {
            **_base(context), "refundAmount": amount(latest), "currency": context["currency"]})
    except Exception as error:
        logger.warning("Refund notice failed: %s", type(error).__name__)


def about_invoice(engine, tenant_id: str, invoice_id: str, *, title: str, message: str,
                  entity_type: str, kind: str, event: str | None = None) -> None:
    """notifyPatientAboutInvoice."""
    try:
        with engine.connect() as conn:
            row = repo.invoice_patient(conn, tenant_id, invoice_id)
        if not row:
            return
        upsert_patient(engine, str(row["patientId"]), tenant_id, title=title, message=message,
                       kind=kind, entity_type=entity_type, entity_id=invoice_id,
                       url=f"/invoices/{invoice_id}")
        if event:
            staff_notice.send_for_event(engine, tenant_id, event, title, message, row["email"])
    except Exception as error:
        logger.warning("Patient invoice notice failed: %s", type(error).__name__)


def patient_name(engine, tenant_id: str, patient_id: str) -> str:
    with engine.connect() as conn:
        name = repo.patient_full_name(conn, tenant_id, patient_id)
    return (name or "").strip() or "The patient"


def staff(engine, tenant_id: str, event: str, **notice) -> None:
    staff_notify.notify_staff(engine, tenant_id, event, **notice)
