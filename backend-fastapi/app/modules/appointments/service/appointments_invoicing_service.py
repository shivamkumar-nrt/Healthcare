"""The parts of BillingService that booking, starting and cancelling a consultation call."""

import json
import logging
import math
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.core import staff_notify
from app.common.filters.errors import bad_request
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_invoicing_repository as repo
from app.modules.appointments.entity.appointments_entity import number

logger = logging.getLogger("klinivate")
_NIL_ACTOR = "00000000-0000-0000-0000-000000000000"


def _paise(value) -> int:
    return math.floor(float(value or 0) * 100 + 0.5)


def _round2(value: float) -> float:
    return math.floor(value * 100 + 0.5 + 1e-9) / 100


def apply_tax(items: list[dict], discount=0, legacy_tax=0) -> dict:
    """applyInvoiceTax: fills each line's tax columns and returns the invoice's sums."""
    rates = [max(0.0, float(i["gstPercent"] or 0)) if i["taxTreatment"] == "taxable" else 0.0
             for i in items]
    grosses = [max(0, _paise(i["amount"])) for i in items]
    amounts = [g - math.floor(g * r / (100 + r) + 0.5) if i["priceIncludesGst"] and r > 0 else g
               for i, r, g in zip(items, rates, grosses)]
    subtotal = sum(amounts)
    off = min(subtotal, max(0, _paise(discount)))
    shares = [0] * len(amounts)
    if subtotal > 0 and off > 0:
        exact = [a * off / subtotal for a in amounts]
        shares = [math.floor(e) for e in exact]
        order = sorted(range(len(exact)), key=lambda n: (shares[n] - exact[n], n))
        for index in order[:off - sum(shares)]:
            shares[index] += 1
    tax = 0
    for item, rate, gross, amount, share in zip(items, rates, grosses, amounts, shares):
        taxable = (amount - share) / 100
        if item["priceIncludesGst"] and rate > 0 and share == 0:
            sgst = (gross - amount) // 2
            cgst = gross - amount - sgst
        else:
            cgst = sgst = _paise(_round2(taxable * rate / 100 / 2)) if rate else 0
        tax += cgst + sgst
        item.update(taxableAmount=taxable, gstPercent=rate, cgstAmount=cgst / 100,
                    sgstAmount=sgst / 100,
                    taxTreatment="taxable" if item["taxTreatment"] == "taxable" else "exempt")
    legacy = _paise(legacy_tax)
    return {"subtotal": subtotal / 100, "discount": off / 100, "tax": (tax + legacy) / 100,
            "total": (subtotal - off + tax + legacy) / 100}


def _catalog_line(master: dict | None, price) -> dict:
    master = master or {}
    taxable = master.get("taxTreatment") == "taxable"
    rate = max(0.0, float(master.get("gstPercent") or 0)) if taxable else 0.0
    return {"amount": _round2(float(price or 0)), "taxRateId": master.get("taxRateId"),
            "gstPercent": rate, "taxTreatment": "taxable" if taxable else "exempt",
            "priceIncludesGst": rate > 0 and bool(master.get("priceIncludesGst"))}


def currency_of(conn, tenant_id: str) -> str:
    row = repo.currency_row(conn, tenant_id)
    if not row:
        repo.insert_gateway_settings(conn, tenant_id)
        return "INR"
    return row["defaultCurrency"] or "INR"


_DOCTOR = object()


def ensure_invoice(engine: Engine, tenant_id: str, appointment: dict, actor: str | None,
                   priced: dict | None = None, *, fee_override=None, fee_tax=_DOCTOR,
                   description: str | None = None) -> str | None:
    """createConsultationInvoiceForAppointment: nothing when the visit already has one,
    else the new invoice's id. The fee and its GST are the doctor's unless the caller
    priced them (a `fee_tax` of None is an untaxed fee)."""
    if priced:  # the patient portal's way of giving the same three values
        fee_override, fee_tax, description = priced["amount"], priced["tax"], priced["description"]
    with engine.begin() as conn:
        key = {"tenant": tenant_id, "id": appointment["id"]}
        if repo.invoice_exists(conn, key):
            return
        profile = repo.doctor_profile(conn, appointment["doctorId"])
        profile = profile or {}
        fee = max(0.0, float(profile.get("consultationFee") or 0)
                  if fee_override is None else float(fee_override))
        if fee_tax is _DOCTOR:
            fee_tax = {"taxRateId": profile.get("feeTaxRateId"),
                       "gstPercent": profile.get("feeGstPercent"),
                       "taxTreatment": profile.get("feeTaxTreatment")}
        currency = currency_of(conn, tenant_id)
        lines = repo.appointment_service_lines(conn, key)
        catalog = db.keyed(conn, "procedure_catalog",
                           [s["procedureCatalogId"] for s in lines], deleted=True)
        items = [{**_catalog_line(fee_tax, fee), "serviceType": "consultation_fee",
                  "description": description or "Consultation Fee", "qty": 1, "sortOrder": 0}]
        items[0]["rate"] = items[0]["amount"]
        for index, line in enumerate(lines):
            taxed = _catalog_line(catalog.get(line["procedureCatalogId"]), line["amount"])
            items.append({**taxed, "serviceType": "other", "description": line["name"],
                          "qty": line["quantity"], "sortOrder": index + 1,
                          "rate": _round2(taxed["amount"] / max(1, line["quantity"]))})
        sums = apply_tax(items)
        total = sums["total"]
        now = datetime.now(UTC)
        prefix = f"INV-{now:%Y%m%d}"
        last = repo.last_invoice_number(conn, f"{prefix}%")
        tail = last["invoiceNumber"].split("-")[-1].strip() if last else "0"
        sequence = (int(tail) if tail.isdigit() else 0) + 1
        invoice_id = repo.insert_invoice(conn, {
            **key, "patient": appointment["patientId"], "branch": appointment["branchId"],
            "number": f"{prefix}-{sequence:04d}", "now": now, "due": now.date().isoformat(),
            "currency": currency, "status": "pending" if total > 0 else "paid",
            "subtotal": sums["subtotal"], "tax": sums["tax"], "total": total,
            "paid": None if total > 0 else now, "actor": actor})
        for item in items:
            repo.insert_invoice_item(conn, tenant_id, invoice_id, item)
    return str(invoice_id)


def amount_text(amount, currency: str | None) -> str:
    """formatNoticeAmount: two decimals with Indian digit grouping."""
    whole, decimals = f"{abs(float(amount or 0)):.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    while head:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    value = f"{'-' if float(amount or 0) < 0 else ''}{tail}.{decimals}"
    code = (currency or "INR").upper()
    return f"Rs. {value}" if code == "INR" else f"{code} {value}"


def refund_cancelled_visit(engine: Engine, user, appointment_id: str) -> None:
    """markAppointmentCancellationRefundPending: a paid visit that is dropped awaits a refund."""
    tenant = user.tenant_id
    reason = "Appointment cancelled"
    with engine.begin() as conn:
        invoice = repo.invoice_of_appointment(conn, tenant, appointment_id)
        if not invoice or invoice["refundStatus"] == "pending" or not (
                invoice["status"] == "paid" or number(invoice["amountPaid"]) > 0):
            return
        if invoice["status"] not in ("paid", "partial", "refunded_pending"):
            raise bad_request("Refund can be requested only for paid or partially paid invoices.")
        amount = number(invoice["amountPaid"])
        if amount <= 0:
            raise bad_request("Refund amount must be greater than zero.")
        key = {"tenant": tenant, "invoice": invoice["id"]}
        created = not repo.pending_refund(conn, key)
        if created:
            branch = repo.primary_branch(conn, user.id, tenant)
            repo.insert_refund(conn, {
                **key, "branch": (branch or {}).get("branchId") or invoice["branchId"],
                "amount": amount, "reason": reason})
        repo.mark_refund_pending(conn, {**key, "user": user.id})
        link = repo.patient_name(conn, tenant, invoice["patientId"])
    try:
        with engine.begin() as conn:
            repo.insert_refund_log(conn, {
                **key, "user": user.id or _NIL_ACTOR, "data": json.dumps(
                    {"operation": "refund_request", "requestedAmount": amount, "reason": reason,
                     "created": created})})
    except Exception as error:  # the trail never fails the change
        logger.warning("refund activity not logged: %s", type(error).__name__)
    if created:
        name = ((link or {}).get("fullName") or "").strip() or "The patient"
        staff_notify.notify_staff(
            engine, tenant, "staff_refund_requested",
            permission_slugs=["tenant:finance.billing:refund"], branch_id=invoice["branchId"],
            actor_user_id=user.id, title="Refund awaiting approval",
            message=f"{amount_text(amount, invoice['currency'])} refund requested on invoice"
                    f" {invoice['invoiceNumber']} for {name}: {reason}.",
            entity_type="billing_refund", entity_id=invoice["id"], action_label="Review refund",
            action_url=f"/billing/invoices/{invoice['id']}", kind="warning")


def sync_service_charge(engine: Engine, user, appointment_id: str, change: str,
                        line: dict) -> None:
    """Keeps an untouched pending bill in step with the appointment's service lines."""
    tenant = user.tenant_id
    quantity = max(1, int(line["quantity"]))
    amount = _round2(quantity * _round2(float(line["unitPrice"] or 0)))
    description = line["name"].strip()
    if not description or not amount > 0:
        return
    with engine.begin() as conn:
        invoice = repo.lock_invoice(conn, tenant, appointment_id)
        if not invoice or invoice["status"] != "pending" or number(invoice["amountPaid"]) > 0:
            return
        items = repo.invoice_items(conn, tenant, invoice["id"])
        catalog_id = line.get("procedureCatalogId")
        catalog = db.keyed(conn, "procedure_catalog", [catalog_id], deleted=True)
        taxed = _catalog_line(catalog.get(catalog_id), amount)
        if change == "added":
            item = {**taxed, "serviceType": "other", "description": description, "qty": quantity,
                    "rate": _round2(taxed["amount"] / quantity),
                    "sortOrder": max((i["sortOrder"] for i in items), default=-1) + 1}
            item_id = repo.insert_invoice_item_returning(conn, tenant, invoice["id"], item)
            items.append({**item, "id": item_id})
        else:
            match = next((i for i in items if i["serviceType"] == "other"
                          and i["description"] == description
                          and number(i["amount"]) in (amount, taxed["amount"])), None)
            if not match:
                return
            repo.delete_invoice_item(conn, match["id"])
            items.remove(match)
        save_totals(conn, user, invoice, items)


def save_totals(conn, user, invoice: dict, items: list[dict]) -> None:
    """applyInvoiceItemTotals."""
    sums = apply_tax(items, invoice["discount"], invoice["legacyTax"])
    for item in items:
        repo.update_item_tax(conn, item)
    paid = number(invoice["amountPaid"])
    due = _round2(max(sums["total"] - paid, 0))
    status = "paid" if due <= 0 else "partial" if paid > 0 else "pending"
    repo.update_totals(conn, {**sums, "due": due, "status": status, "paid_now": status == "paid",
                              "user": user.id, "id": invoice["id"]})
