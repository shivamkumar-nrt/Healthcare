"""The invoice as NestJS shows it (billing.mapper.ts, invoice-display-status.ts) and the
audit, branch and calendar helpers every billing route shares."""

import logging
import math
import re
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.core import branches
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as db
from app.modules.billing.repository import billing_repository as repo
from app.modules.billing.entity.billing_entity import (  # noqa: F401  (re-exported for the callers)
    LIVE,
    NIL_ACTOR,
    OUTSTANDING,
    SOURCE_PREFIX,
    overdue_sql,
)

logger = logging.getLogger("klinivate")


def amount(value) -> float:
    try:
        result = float(value or 0)
    except (TypeError, ValueError):
        return 0.0
    return result if math.isfinite(result) else 0.0


def num(value):
    """A JSON number as JavaScript writes it: 1200.00 is 1200."""
    result = amount(value)
    return int(result) if result.is_integer() else result


def fixed(value, digits: int = 2):
    """Number(value.toFixed(digits)): halves of the stored double round up."""
    step = Decimal(1).scaleb(-digits)
    return num(float(Decimal(amount(value)).quantize(step, rounding=ROUND_HALF_UP)))


def z(value) -> str | None:
    """`Date.toJSON()` of a timestamptz, or of a UTC wall-clock column."""
    if value is None or isinstance(value, str):
        return value
    return iso_utc(value.astimezone(UTC) if value.tzinfo else value)


def calendar(conn, tenant_id: str) -> tuple[str, str]:
    """(clinic time zone, today there)."""
    zone = repo.time_zone(conn, tenant_id)
    try:
        ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        zone = db.DEFAULT_TIME_ZONE
    return zone, db.zoned_now(zone)[0]


def display_status(invoice: dict, today: str) -> str:
    due = str(invoice["dueDate"] or "")[:10]
    if (invoice["status"] in OUTSTANDING and amount(invoice["amountDue"]) > 0
            and re.fullmatch(r"\d{4}-\d{2}-\d{2}", due) and due < today):
        return "Overdue"
    return {"paid": "Paid", "partial": "Partial", "cancelled": "Cancelled",
            "refunded_pending": "Refund Pending", "refunded": "Refunded"}.get(
        invoice["status"], "Pending")


def item_description(value: str) -> str:
    return SOURCE_PREFIX.sub("", value).strip()


def person_name(user: dict | None) -> str | None:
    if not user:
        return None
    profile = user.get("profile") or {}
    full = " ".join(filter(None, (profile.get("firstName"), profile.get("lastName")))).strip()
    return full or user.get("email") or None


def load(conn, tenant_id: str, ids: list, *, branch: bool = True, refunds: bool = True,
         recorders: bool = True) -> list[dict]:
    """Invoices with the relations the mapper reads, in the order of `ids`."""
    ids = [str(i) for i in ids]
    if not ids:
        return []
    found = {r["id"]: r for r in repo.invoices_by_ids(conn, tenant_id, ids)}
    invoices = [found[i] for i in ids if i in found]

    def column(name):
        return [i[name] for i in invoices]

    patients = repo.keyed(conn, "patients", column("patientId"))
    appointments = repo.keyed(conn, "appointments", column("appointmentId"))
    values = list(appointments.values())
    doctors = repo.users(conn, [a["doctorId"] for a in values])
    departments = repo.keyed(conn, "departments", [a["departmentId"] for a in values])
    places = repo.keyed(conn, "branches",
                      [a["branchId"] for a in values] + column("branchId"))
    lines = repo.grouped(conn, "patient_invoice_items", "invoiceId", ids,
                       ' ORDER BY "sortOrder", id')
    payments = repo.grouped(conn, "patient_payments", "invoiceId", ids,
                          ' ORDER BY "createdAt", ctid')  # ties stay in entry order
    returned = repo.grouped(conn, "patient_refunds", "invoiceId", ids,
                          ' ORDER BY "createdAt", id') if refunds else {}
    staff = column("createdByUserId")
    if recorders:
        staff += [p["recordedByUserId"] for rows in payments.values() for p in rows]
    people = repo.users(conn, staff)
    for invoice in invoices:
        appointment = appointments.get(invoice["appointmentId"])
        if appointment:
            appointment = {**appointment, "doctor": doctors.get(appointment["doctorId"]),
                           "department": departments.get(appointment["departmentId"]),
                           "branch": places.get(appointment["branchId"])}
        invoice["patient"] = patients.get(invoice["patientId"])
        invoice["appointment"] = appointment
        invoice["branch"] = places.get(invoice["branchId"]) if branch else None
        invoice["items"] = lines.get(invoice["id"], [])
        invoice["payments"] = [
            {**p, "recordedByUser": people.get(p["recordedByUserId"]) if recorders else None}
            for p in payments.get(invoice["id"], [])]
        invoice["refunds"] = returned.get(invoice["id"], [])
        invoice["createdByUser"] = people.get(invoice["createdByUserId"])
    return invoices


def _age(date_of_birth) -> int | None:
    if not date_of_birth:
        return None
    try:
        born = datetime.fromisoformat(str(date_of_birth)[:10]).replace(tzinfo=UTC)
    except ValueError:
        return None
    lived = datetime.fromtimestamp(0, UTC) + (datetime.now(UTC) - born)
    return abs(lived.year - 1970)


def _latest(rows: list[dict], key: str) -> list[dict]:
    return sorted(rows, key=lambda r: r[key], reverse=True)


def response(invoice: dict, zone: str, today: str) -> dict:
    """BillingMapper.toInvoiceResponse."""
    patient = invoice["patient"] or {}
    appointment = invoice["appointment"] or {}
    created_by = person_name(invoice["createdByUser"])
    if not created_by and not invoice["createdByUserId"] and invoice["appointmentId"]:
        created_by = "Patient (online booking)"
    items = [{
        "id": i["id"], "serviceType": i["serviceType"],
        "description": item_description(i["description"]), "qty": i["qty"],
        "rate": num(i["rate"]), "amount": num(i["amount"]), "taxRateId": i["taxRateId"],
        "gstPercent": num(i["gstPercent"]), "taxTreatment": i["taxTreatment"] or "exempt",
        "taxableAmount": num(i["amount"] if i["taxableAmount"] is None else i["taxableAmount"]),
        "cgstAmount": num(i["cgstAmount"]), "sgstAmount": num(i["sgstAmount"]),
        "priceIncludesGst": bool(i["priceIncludesGst"]),
    } for i in invoice["items"]]
    paid = _latest(invoice["payments"], "paidAt")
    payments = []
    for p in paid:
        by = person_name(p["recordedByUser"])
        if not by and not p["recordedByUserId"] and p["source"] == "online":
            by = "Patient (online payment)"
        payments.append({
            "id": p["id"], "amount": num(p["amount"]), "method": p["method"],
            "source": p["source"], "status": p["status"], "paidAt": z(p["paidAt"]),
            "transactionReference": p["transactionReference"],
            "gatewayPaymentId": p["gatewayPaymentId"], "notes": p["notes"], "recordedBy": by})
    refund = (_latest(invoice["refunds"], "createdAt") or [None])[0]
    subtotal, discount, tax = (amount(invoice[k]) for k in ("subtotal", "discount", "tax"))
    taxable = max(subtotal - discount, 0)
    latest = paid[0] if paid else {}
    transaction = latest.get("gatewayPaymentId")
    if transaction is None:
        transaction = latest.get("transactionReference")
    moment = invoice["invoiceDate"]
    return {
        "id": invoice["id"],
        "invoiceNumber": invoice["invoiceNumber"],
        "patientId": invoice["patientId"],
        "patientNumber": "--" if patient.get("patientNumber") is None
        else patient["patientNumber"],
        "patientName": "Patient" if patient.get("fullName") is None else patient["fullName"],
        "patientAge": _age(patient.get("dateOfBirth")),
        "patientGender": patient.get("gender"),
        "patientPhone": patient.get("phone"),
        "patientEmail": patient.get("email"),
        "consultationId": invoice["appointmentId"],
        "consultationDisplayId": appointment.get("tokenNumber"),
        "doctorName": person_name(appointment.get("doctor")),
        "department": (appointment.get("department") or {}).get("name"),
        "branch": (invoice["branch"] or {}).get("name")
        or (appointment.get("branch") or {}).get("name"),
        "branchId": invoice["branchId"] or appointment.get("branchId"),
        "date": _clinic_date(moment, zone),
        "dueDate": None if invoice["dueDate"] is None else str(invoice["dueDate"])[:10],
        "status": invoice["status"],
        "displayStatus": display_status(invoice, today),
        "paymentMethod": invoice["paymentMethod"],
        "paymentDate": z(invoice["paidAt"]),
        "transactionId": transaction,
        "refundStatus": invoice["refundStatus"],
        "refundAmount": num(refund["amount"]) if refund else None,
        "refundRequestedDate": z(refund["createdAt"]) if refund else None,
        "refundProcessedDate": z(refund["processedAt"]) if refund else None,
        "items": items,
        "payments": payments,
        "subtotal": num(subtotal),
        "discount": num(discount),
        "discountType": "flat" if discount > 0 else "none",
        "tax": num(tax),
        "taxPercent": fixed(tax / taxable * 100 if taxable > 0 else 0),
        "total": num(invoice["total"]),
        "amountPaid": num(invoice["amountPaid"]),
        "amountDue": num(invoice["amountDue"]),
        "notes": invoice["notes"],
        "createdBy": created_by,
        "createdAt": z(invoice["createdAt"]),
    }


def _clinic_date(value, zone: str) -> str:
    """toClinicMoment(invoiceDate).date."""
    if value is None:
        return ""
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if not value.tzinfo:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(ZoneInfo(zone)).date().isoformat()


def find(conn, tenant_id: str, invoice_id: str) -> dict:
    from app.common.filters.errors import not_found

    loaded = load(conn, tenant_id, [invoice_id])
    if not loaded:
        raise not_found("Invoice not found")
    return loaded[0]


def get(engine, tenant_id: str, invoice_id: str) -> dict:
    """getInvoiceById."""
    with engine.connect() as conn:
        return response(find(conn, tenant_id, invoice_id), *calendar(conn, tenant_id))


def by_appointment(engine, tenant_id: str, appointment_id: str) -> dict | None:
    """getInvoiceByAppointmentId: it joins neither the bill's branch nor its refunds."""
    with engine.connect() as conn:
        invoice_id = repo.invoice_id_for_appointment(conn, tenant_id, appointment_id)
        if not invoice_id:
            return None
        invoice = load(conn, tenant_id, [invoice_id], branch=False, refunds=False)[0]
        return response(invoice, *calendar(conn, tenant_id))


def acting_branch(conn, user, active: str | None) -> str | None:
    """The selected branch when the caller may use it, else their primary."""
    if not user.id:
        return None
    scope = branches.resolve_scope(conn, user)
    active = (active or "").strip()
    if active and active in scope.branch_ids:
        return active
    return scope.branch_ids[0] if scope.branch_ids else None


def write_branch(conn, user, active: str | None) -> str | None:
    """The branch a manually raised bill is stamped with."""
    if (active or "").strip() and user.id:
        return branches.resolve_branch_for_write(conn, user, active.strip())
    return acting_branch(conn, user, active)


def log(engine, tenant_id: str, user_id: str | None, action: str, entity_type: str,
        entity_id: str, new: dict) -> None:
    """The financial trail never fails the change it records."""
    try:
        with engine.begin() as conn:
            repo.insert_activity(conn, tenant_id, user_id, action, entity_type, entity_id, new)
    except Exception as error:
        logger.warning("Billing audit entry for %s not recorded: %s", entity_type,
                       type(error).__name__)
