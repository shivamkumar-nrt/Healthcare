"""TenantBillingService: the invoice routes and the appointment bill's writes."""

import base64
import hashlib
import hmac
import logging
import math
import re
import time
from datetime import UTC, date, datetime, timedelta

import httpx
from sqlalchemy.exc import IntegrityError

from app.core import branches
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.pipes.pagination import Config
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.billing.repository import billing_repository as repo
from app.modules.billing.service import billing_common_service as common
from app.modules.billing.service import billing_notices_service as notices
from app.modules.billing.entity.billing_entity import (
    CATALOG_TABLES,
    DEFAULT_SAC,
    EXPORT_MAX,
    LIST,
    OUTSTANDING_FILTER,
    STORED_BY_LABEL,
    STORED_FILTER,
)
from app.modules.billing.service.billing_common_service import amount, num
from app.modules.onboarding.service.onboarding_payments_service import _credentials
from app.modules.procedure_catalog.service.procedure_catalog_service import gst, round2
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert, save
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as charges
from app.modules.procedure_workflow.service.procedure_workflow_billing_service import (
    apply_invoice_tax,
    money,
    to_fixed,
)
from app.modules.settings.service import calling

logger = logging.getLogger("klinivate")


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def row_of(conn, tenant_id: str, invoice_id, lock: bool = False):
    return charges._invoice(conn, tenant_id, invoice_id, lock)


def _required(conn, tenant_id: str, invoice_id, lock: bool = False):
    invoice = row_of(conn, tenant_id, invoice_id, lock)
    if not invoice:
        raise not_found("Invoice not found")
    return invoice


def _status(due: float, paid: float) -> str:
    return "paid" if due <= 0 else "partial" if paid > 0 else "pending"


# ── The list and its exports ────────────────────────────────────────────────

_scope = repo.scope


def _status_filter(query: dict, today: str, where: list, params: dict) -> dict:
    """filter.displayStatus is answered here, not by the paginator."""
    filters = query["filter"]
    if not filters or "displayStatus" not in filters:
        return query
    filters = dict(filters)
    raw = filters.pop("displayStatus")
    values = raw if isinstance(raw, list) else [raw]
    label = re.sub(r"^\$eq:", "", values[0], flags=re.IGNORECASE).strip() if len(values) == 1 else ""
    if label == "Overdue":
        where.append(common.overdue_sql("i"))
    elif label == "Pending":
        where.append(OUTSTANDING_FILTER)
    elif label in STORED_BY_LABEL:
        where.append(STORED_FILTER.format(overdue=common.overdue_sql("i")))
        params["stored"] = STORED_BY_LABEL[label]
    else:
        raise bad_request("Unknown invoice status filter.")
    params["clinic_today"] = today
    return {**query, "filter": filters}


def _page(conn, user, active, query: dict, config: Config):
    zone, today = common.calendar(conn, user.tenant_id)
    where, params = [], {}
    query = _status_filter(query, today, where, params)
    _scope(conn, user, active, where, params)
    rows, meta, links = repo.paginate_invoices(conn, query, config, where, params)
    loaded = common.load(conn, user.tenant_id, [r["id"] for r in rows], recorders=False)
    return [common.response(i, zone, today) for i in loaded], meta, links, today


def list_invoices(engine, user, active, query: dict):
    with engine.connect() as conn:
        return _page(conn, user, active, query, LIST)[:3]


def export(engine, user, active, query: dict) -> dict:
    everything = Config(**{**LIST.__dict__, "max_limit": EXPORT_MAX})
    with engine.connect() as conn:
        rows, meta, _, today = _page(
            conn, user, active, {**query, "page": 1, "limit": EXPORT_MAX}, everything)
    if meta["totalItems"] > EXPORT_MAX:
        raise bad_request("There are more than 10,000 invoices to export. Narrow the status"
                          " filter and export again.")
    return _csv(rows, today)


def export_by_ids(engine, user, active, ids: list[str]) -> dict:
    ids = list(dict.fromkeys(ids))
    with engine.connect() as conn:
        zone, today = common.calendar(conn, user.tenant_id)
        where, params = [], {"ids": ids}
        _scope(conn, user, active, where, params)
        where.append("i.id = ANY(CAST(:ids AS uuid[]))")
        visible = repo.visible_invoice_ids(conn, where, params)
        loaded = common.load(conn, user.tenant_id, [i for i in ids if i.lower() in visible],
                             recorders=False)
        rows = [common.response(i, zone, today) for i in loaded]
    return _csv(rows, today)


def _csv(invoices: list[dict], today: str) -> dict:
    def cell(value) -> str:
        value = str(value)
        if any(c in value for c in ',"\n'):
            return '"' + value.replace('"', '""') + '"'
        return value

    lines = ["Invoice Number,Date,Patient Number,Patient Name,Doctor,Status,Payment Method,"
             "Subtotal,Discount,Tax,Total,Amount Paid,Amount Due,Due Date"]
    for i in invoices:
        values = (i["invoiceNumber"], i["date"], i["patientNumber"], i["patientName"],
                  i["doctorName"] or "", i["displayStatus"], i["paymentMethod"] or "",
                  i["subtotal"], i["discount"], i["tax"], i["total"], i["amountPaid"],
                  i["amountDue"], i["dueDate"] or "")
        lines.append(",".join(cell(v) for v in values))
    return {"fileName": f"billing-invoices-{today}.csv", "contentType": "text/csv",
            "base64": base64.b64encode("\n".join(lines).encode()).decode()}


# ── What can be billed ──────────────────────────────────────────────────────

def _branch_price(base, overrides, branch_id) -> float:
    fallback = amount(base)
    if not branch_id or not overrides:
        return fallback
    found = next((o for o in overrides if o.get("branchId") == branch_id), None)
    if not found:
        return fallback
    try:
        price = float(found.get("price"))
    except (TypeError, ValueError):
        return fallback
    return price if math.isfinite(price) else fallback


def service_items(engine, user, active) -> list[dict]:
    with engine.connect() as conn:
        branch = common.acting_branch(conn, user, active)
        items = []
        for table, column in CATALOG_TABLES:
            rows = repo.catalog_rows(conn, table, user.tenant_id)
            for row in rows:
                offered = row.get("branchIds")
                if branch and offered and branch not in [str(b) for b in offered]:
                    continue
                price = _branch_price(row[column], row.get("branchPrices"), branch)
                tax, total = gst({**row, "baseCost": price})
                items.append({
                    "code": row["code"], "description": row["name"],
                    "hsnSac": (row["sacCode"] or "").strip() or DEFAULT_SAC,
                    "rate": num(round2(total - tax)), "taxRateId": row["taxRateId"],
                    "gstPercent": f"{amount(row['gstPercent']):.2f}",
                    "taxTreatment": row["taxTreatment"]})
    return items


def billable_visits(engine, user, active, patient_id: str) -> list[dict]:
    with engine.connect() as conn:
        where, params = [], {"patient": patient_id}
        _scope(conn, user, active, where, params, "a")
        appointments = repo.visit_appointments(conn, where, params)
        if not appointments:
            return []
        key = {"tenant": user.tenant_id, "ids": [a["id"] for a in appointments]}
        invoices = repo.invoices_of_appointments(conn, key)
        services = repo.services_of_appointments(conn, key)
        bookings = repo.bookings_of_appointments(conn, key)
        booked = []
        if bookings:
            booked = [dict(r) for r in repo.invoices_by_markers(
                conn, user.tenant_id, [f"%[source:procedure:{b['id']}]%" for b in bookings])]
        doctors = repo.users(conn, [a["doctorId"] for a in appointments])
        places = repo.keyed(conn, "branches", [a["branchId"] for a in appointments])
        fees = {r["userId"]: amount(r["consultationFee"]) for r in repo.doctor_profiles(
            conn, [a["doctorId"] for a in appointments if a["doctorId"]])}

    def ref(invoice):
        return invoice and {"id": invoice["id"], "invoiceNumber": invoice["invoiceNumber"],
                            "status": invoice["status"]}

    def line(description, rate, qty=1, code=None):
        return {"code": code, "description": description, "hsnSac": DEFAULT_SAC,
                "qty": max(1, int(qty)), "rate": num(to_fixed(max(0, rate)))}

    def priced(lines):
        return [item for item in lines if item["rate"] > 0]

    visits = []
    for a in appointments:
        base = {"appointmentId": a["id"], "date": a["appointmentDate"], "time": a["startTime"],
                "status": a["status"], "doctorId": a["doctorId"],
                "doctorName": common.person_name(doctors.get(a["doctorId"])),
                "branchId": a["branchId"],
                "branchName": (places.get(a["branchId"]) or {}).get("name")}
        invoice = next((i for i in invoices if i["appointmentId"] == a["id"]), None)
        mine = [b for b in bookings if b["appointmentId"] == a["id"]]
        for booking in mine:
            marker = f"[source:procedure:{booking['id']}]"
            snapshot = booking["sourceSnapshot"] or {}
            fee = amount(snapshot.get("consultationFee"))
            charge = snapshot.get("procedureSubtotal")
            if charge is None:
                charge = booking["totalCost"]
            visits.append({
                **base, "kind": "procedure", "id": booking["id"],
                "label": snapshot.get("name") or (
                    "Procedure Package" if booking["bookingType"] == "package"
                    else "Procedure Booking"),
                "date": booking["scheduledDate"] or base["date"],
                "time": booking["scheduledTime"] or base["time"],
                "invoice": ref(next((i for i in booked if marker in (i["notes"] or "")), None)),
                "suggestedItems": priced([
                    line(snapshot.get("name") or "Procedure", amount(charge), 1,
                         snapshot.get("code")),
                    *([line("Consultation Fee", fee)] if fee > 0 else [])])})
        if mine and not invoice:
            continue
        fee = max(0.0, fees.get(a["doctorId"], 0.0))
        visits.append({
            **base, "kind": "appointment", "id": a["id"],
            "label": (a["reason"] or "").strip() or "Consultation", "invoice": ref(invoice),
            "suggestedItems": priced([
                *([line("Consultation Fee", fee)] if fee > 0 else []),
                *(line(s["name"], amount(s["unitPrice"]),
                       1 if s["quantity"] is None else s["quantity"])
                  for s in services if s["appointmentId"] == a["id"])])})
    return visits


# ── Raising a bill ──────────────────────────────────────────────────────────

def _tax_terms(conn, tenant_id: str, tax_id: str) -> dict:
    rate = repo.tax_rate(conn, tenant_id, tax_id)
    if not rate:
        raise not_found("Tax not found")
    if not rate["isActive"]:
        raise bad_request("That tax is inactive. Choose another in GST & Taxes.")
    exempt = rate["isExempt"]
    return {"taxRateId": rate["id"],
            "gstPercent": "0.00" if exempt else f"{amount(rate['ratePercent']):.2f}",
            "taxTreatment": "exempt" if exempt else "taxable"}


_EXEMPT = {"taxRateId": None, "gstPercent": "0.00", "taxTreatment": "exempt"}


def _calendar_date(value: str) -> date:
    """`new Date(value + 'T00:00:00.000Z')`: a day past the month's end rolls over."""
    match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value)
    if not match or not (1 <= int(match[2]) <= 12 and 1 <= int(match[3]) <= 31):
        raise bad_request("Invoice date is invalid.")
    return date(int(match[1]), int(match[2]), 1) + timedelta(days=int(match[3]) - 1)


def next_number(conn, day: date) -> str:
    prefix = f"INV-{day:%Y%m%d}"
    last = repo.last_invoice_number(conn, prefix)
    digits = re.match(r"\d+", (last or "0").split("-")[-1].strip())
    return f"{prefix}-{(int(digits[0]) if digits else 0) + 1:04d}"


def _existing_message(label: str, invoice) -> str:
    if invoice["status"] == "cancelled":
        return (f"This {label} was billed on invoice {invoice['invoiceNumber']}, which is"
                " cancelled. It cannot be billed again from here.")
    return f"This {label} is already billed on invoice {invoice['invoiceNumber']}."


def _visit_branch(conn, user, active, branch_id):
    if not branch_id:
        return common.write_branch(conn, user, active)
    branches.assert_branch_allowed(conn, user, str(branch_id))
    return branch_id


def _visit_link(conn, user, active, dto: dict):
    """(appointmentId, branchId, notes marker) for a manually raised bill."""
    tenant = user.tenant_id
    appointment_id, booking_id = dto.get("appointmentId"), dto.get("procedureBookingId")
    if appointment_id and booking_id:
        raise bad_request("Link the invoice to an appointment or a procedure booking, not both.")

    if appointment_id:
        appointment = repo.find_appointment(conn, tenant, appointment_id)
        if not appointment or appointment["patientId"] != dto["patientId"]:
            raise not_found("Appointment not found for this patient.")
        if appointment["status"] == "cancelled":
            raise bad_request("A cancelled appointment cannot be billed.")
        if repo.has_procedure_booking(conn, tenant, appointment_id):
            raise bad_request("This appointment is a procedure booking. Link the procedure"
                              " booking instead.")
        existing = repo.invoice_of_appointment(conn, tenant, appointment_id)
        if existing:
            raise conflict(_existing_message("appointment", existing))
        return (appointment["id"],
                _visit_branch(conn, user, active, appointment["branchId"]), None)
    if booking_id:
        booking = repo.find_booking(conn, tenant, booking_id)
        if not booking or booking["patientId"] != dto["patientId"]:
            raise not_found("Procedure booking not found for this patient.")
        marker = f"[source:procedure:{booking['id']}]"
        existing = repo.invoice_of_marker(conn, tenant, f"%{marker}%")
        if existing:
            raise conflict(_existing_message("procedure booking", existing))
        kind = "Procedure Package" if booking["bookingType"] == "package" else "Procedure Booking"
        return None, _visit_branch(conn, user, active, booking["branchId"]), f"{marker} {kind}"
    return None, common.write_branch(conn, user, active), None


def create(engine, user, active, dto: dict) -> dict:
    tenant = user.tenant_id
    items = []
    for item in dto["items"]:
        qty = max(1, int(item["qty"]))
        rate = to_fixed(item["rate"])
        total = to_fixed(qty * rate if item.get("amount") is None else item["amount"])
        description = item["description"].strip()
        if description and total > 0:
            items.append({"qty": qty, "rate": rate, "amount": total, "description": description,
                          "taxRateId": item.get("taxRateId")})
    if not items:
        raise bad_request("At least one billable item is required.")
    day = _calendar_date(dto["invoiceDate"])
    with engine.connect() as conn:
        taxes = [_tax_terms(conn, tenant, i["taxRateId"]) if i["taxRateId"] else None
                 for i in items]
    legacy = 0.0 if any(taxes) else to_fixed(max(0, amount(dto.get("tax"))))
    lines = [{"amount": money(i["amount"]), **(t or _EXEMPT)} for i, t in zip(items, taxes)]
    totals = {"discount": str(max(0, amount(dto.get("discount")))), "legacyTax": money(legacy)}
    apply_invoice_tax(totals, lines)
    with engine.begin() as conn:
        currency = invoicing.currency_of(conn, tenant)
    try:
        with engine.begin() as conn:
            if not repo.patient_linked(conn, tenant, dto["patientId"]):
                raise bad_request("Patient is not assigned to this tenant.")
            appointment_id, branch_id, marker = _visit_link(conn, user, active, dto)
            notes = "\n".join(filter(None, (marker, (dto.get("notes") or "").strip())))
            invoice_id = insert(conn, "patient_invoices", {
                "tenantId": tenant, "patientId": dto["patientId"],
                "appointmentId": appointment_id, "branchId": branch_id,
                "invoiceNumber": next_number(conn, day),
                "invoiceDate": datetime(day.year, day.month, day.day, tzinfo=UTC),
                "dueDate": dto["invoiceDate"] if dto.get("dueDate") is None else dto["dueDate"],
                "currency": currency, "status": "pending", **totals, "amountPaid": "0.00",
                "amountDue": totals["total"],
                "paymentMethod": (dto.get("paymentMethod") or "").strip() or None,
                "refundStatus": "none", "waived": False, "notes": notes or None,
                "createdByUserId": user.id, "updatedByUserId": user.id})
            for index, (item, line) in enumerate(zip(items, lines)):
                insert(conn, "patient_invoice_items", {
                    "tenantId": tenant, "invoiceId": invoice_id, "serviceType": "other",
                    "description": item["description"], "qty": item["qty"],
                    "rate": money(item["rate"]), "amount": money(item["amount"]),
                    "sortOrder": index,
                    **{k: line[k] for k in ("taxRateId", "gstPercent", "taxTreatment",
                                            "taxableAmount", "cgstAmount", "sgstAmount")}})
    except IntegrityError as error:
        if dto.get("appointmentId") and getattr(error.orig, "pgcode", None) == "23505":
            raise conflict("This appointment is already billed.") from None
        raise
    common.log(engine, tenant, user.id, "CREATE", "billing_invoice", invoice_id, {
        "operation": "create", "discount": dto.get("discount") or 0, "itemCount": len(items),
        "total": totals["total"], "appointmentId": dto.get("appointmentId"),
        "procedureBookingId": dto.get("procedureBookingId")})
    return common.get(engine, tenant, invoice_id)


# ── Money in ────────────────────────────────────────────────────────────────

def _meeting(engine, tenant_id: str, invoice_id: str) -> None:
    """A teleconsultation gets its link once its bill is paid."""
    try:
        with engine.connect() as conn:
            invoice = row_of(conn, tenant_id, invoice_id)
        if invoice and invoice["appointmentId"] and invoice["status"] == "paid":
            calling.ensure_meeting(engine, str(invoice["appointmentId"]), tenant_id)
    except Exception as error:
        logger.warning("Meeting not created for invoice %s: %s", invoice_id,
                       type(error).__name__)


def record_payments(engine, user, active, invoice_id: str, parts: list[dict],
                    notes: str | None) -> dict:
    tenant = user.tenant_id
    lines = [{"method": p["method"], "amount": to_fixed(p["amount"]),
              "reference": (p.get("reference") or "").strip() or None} for p in parts]
    if not lines or any(not line["amount"] > 0 for line in lines):
        raise bad_request("Every payment part needs an amount.")
    collected = to_fixed(sum(line["amount"] for line in lines))
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        if invoice["status"] == "cancelled":
            raise bad_request("Cancelled invoices cannot receive new payments.")
        if collected > amount(invoice["amountDue"]):
            raise bad_request("Payment amount cannot exceed outstanding amount.")
        branch = common.acting_branch(conn, user, active) or invoice["branchId"]
        paid_at = datetime.now(UTC)
        stamp = int(time.time() * 1000)
        for index, line in enumerate(lines):
            reference = line["reference"] or (
                f"MANUAL-{stamp}-{index + 1}" if len(lines) > 1 else f"MANUAL-{stamp}")
            insert(conn, "patient_payments", {
                "tenantId": tenant, "invoiceId": invoice_id, "branchId": branch,
                "amount": money(line["amount"]), "method": line["method"], "source": "manual",
                "status": "success", "transactionReference": reference,
                "notes": (notes or "").strip() or None, "paidAt": paid_at,
                "recordedByUserId": user.id})
        paid = amount(invoice["amountPaid"]) + collected
        due = max(amount(invoice["total"]) - paid, 0)
        status = _status(due, paid)
        methods = {line["method"] for line in lines}
        save(conn, "patient_invoices", invoice, {
            "amountPaid": money(paid), "amountDue": money(due), "status": status,
            "paymentMethod": lines[0]["method"] if len(methods) == 1 else "Split",
            "paidAt": paid_at if status == "paid" else invoice["paidAt"],
            "updatedByUserId": user.id})
    _meeting(engine, tenant, invoice_id)
    notices.payment_success(engine, invoice_id)
    entry = {"operation": "payment", "channel": "manual", "amount": num(collected),
             "method": lines[0]["method"] if len(lines) == 1 else "Split"}
    if len(lines) > 1:
        entry["parts"] = [{"method": p["method"], "amount": num(p["amount"])} for p in lines]
    common.log(engine, tenant, user.id, "UPDATE", "billing_invoice", invoice_id, entry)
    return common.get(engine, tenant, invoice_id)


def send(engine, user, invoice_id: str) -> dict:
    with engine.connect() as conn:
        common.find(conn, user.tenant_id, invoice_id)
    notices.invoice_generated(engine, invoice_id, resend=True)
    return common.get(engine, user.tenant_id, invoice_id)


def _razorpay_order(key_id: str, secret: str, body: dict) -> dict:
    response = httpx.post("https://api.razorpay.com/v1/orders", json=body, auth=(key_id, secret),
                          timeout=30)
    if not response.is_success:
        raise bad_request("Failed to create payment order.")
    data = response.json()
    if not data or not data.get("id") or not data.get("amount") or not data.get("currency"):
        raise bad_request("Invalid payment order response.")
    return data


def create_order(engine, user, invoice_id: str) -> dict:
    with engine.connect() as conn:
        invoice = _required(conn, user.tenant_id, invoice_id)
    if invoice["status"] == "paid":
        raise bad_request("Invoice is already paid.")
    due = amount(invoice["amountDue"])
    if due <= 0:
        raise bad_request("Invoice does not have outstanding amount.")
    key_id, secret, currency = _credentials(engine, user.tenant_id)
    order = _razorpay_order(key_id, secret, {
        "amount": math.floor(due * 100 + 0.5),
        "currency": currency or invoice["currency"] or "INR", "receipt": invoice["invoiceNumber"],
        "notes": {"klv_tenant": str(user.tenant_id), "klv_kind": "patient_invoice",
                  "klv_subject": str(invoice["id"])}})
    with engine.begin() as conn:
        save(conn, "patient_invoices", _required(conn, user.tenant_id, invoice_id), {
            "paymentProviderOrderId": order["id"], "paymentOrderAmountPaise": order["amount"],
            "updatedByUserId": user.id})
    return {"orderId": order["id"], "amountPaise": order["amount"],
            "currency": order["currency"], "keyId": key_id}


def valid_signature(secret: str, order_id: str, payment_id: str, signature: str) -> bool:
    expected = hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(),
                        hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())


def verify(engine, user, active, invoice_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    order_id, payment_id, signature = (
        dto[k].strip() for k in ("razorpayOrderId", "razorpayPaymentId", "razorpaySignature"))
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        done = invoice["status"] == "paid"
        if not done:
            if not invoice["paymentProviderOrderId"] or not invoice["paymentOrderAmountPaise"]:
                raise bad_request("Payment order session is missing. Please retry the checkout.")
            if invoice["paymentProviderOrderId"] != order_id:
                raise bad_request("Payment order mismatch.")
            used = repo.payment_invoice_for_gateway(conn, tenant, payment_id)
            if used:
                if str(used) != str(invoice["id"]):
                    raise bad_request("This payment has already been applied to another invoice.")
                done = True
    if done:
        return common.get(engine, tenant, invoice_id)
    secret = _credentials(engine, tenant)[1]
    if not valid_signature(secret, order_id, payment_id, signature):
        raise bad_request("Invalid payment signature.")
    method = (dto.get("paymentMethod") or "").strip() or "razorpay"
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        due = amount(invoice["amountDue"])
        if due <= 0:
            raise bad_request("Invoice does not have outstanding amount.")
        if invoice["paymentOrderAmountPaise"] != math.floor(due * 100 + 0.5):
            raise bad_request("Payment order amount is outdated. Please retry the checkout.")
        now = datetime.now(UTC)
        insert(conn, "patient_payments", {
            "tenantId": tenant, "invoiceId": invoice_id, "branchId": invoice["branchId"],
            "amount": money(due), "method": method, "source": "online", "status": "success",
            "gatewayOrderId": order_id, "gatewayPaymentId": payment_id,
            "gatewaySignature": signature, "transactionReference": payment_id, "paidAt": now,
            "recordedByUserId": user.id})
        paid = amount(invoice["amountPaid"]) + due
        left = max(amount(invoice["total"]) - paid, 0)
        save(conn, "patient_invoices", invoice, {
            "amountPaid": money(paid), "amountDue": money(left), "status": _status(left, paid),
            "paymentMethod": method, "paymentProviderOrderId": order_id, "paidAt": now,
            "paymentDeadlineAt": None, "updatedByUserId": user.id})
        appointment_id = invoice["appointmentId"]
    if _keep_booking(engine, tenant, invoice_id, appointment_id, due):
        _meeting(engine, tenant, invoice_id)
        notices.payment_success(engine, invoice_id)
        _payment_received(engine, tenant, invoice_id)
    common.log(engine, tenant, user.id, "UPDATE", "billing_invoice", invoice_id,
               {"operation": "payment", "channel": "online"})
    return common.get(engine, tenant, invoice_id)


def _keep_booking(engine, tenant_id, invoice_id, appointment_id, paid: float) -> bool:
    """A booking released for non-payment, then paid: restored, else queued for refund."""
    if not appointment_id:
        return True
    try:
        with engine.begin() as conn:
            appointment = repo.find_appointment(conn, tenant_id, appointment_id)
            if not appointment or appointment["status"] != "cancelled":
                return True
            if _restore(conn, appointment):
                return True
        request_refund(engine, _System(tenant_id), None, invoice_id, paid,
                       "Payment received after the booking was released")
        return False
    except Exception as error:
        logger.warning("Booking not settled for invoice %s: %s", invoice_id,
                       type(error).__name__)
        return True


class _System:
    """The caller of a change no staff member made."""

    def __init__(self, tenant_id: str):
        self.tenant_id, self.id, self.type, self.role = tenant_id, None, "TENANT", None


def _restore(conn, appointment: dict) -> bool:
    if appointment["cancelledByUserId"]:
        return False
    starts = datetime.fromisoformat(
        f"{appointment['appointmentDate']}T{str(appointment['startTime'])[:5]}:00")
    if starts <= datetime.now():
        return False
    capacity = 1
    if appointment["scheduleSessionId"]:
        capacity = max(repo.session_capacity(conn, appointment["scheduleSessionId"]) or 1, 1)
    if repo.taken_slots(conn, appointment) >= capacity:
        return False
    return repo.restore_appointment(conn, appointment["id"])


def _payment_received(engine, tenant_id: str, invoice_id: str) -> None:
    """The visit's doctor and the desk hear that the patient paid online."""
    try:
        with engine.connect() as conn:
            invoice = row_of(conn, tenant_id, invoice_id)
            if not invoice:
                return
            doctor = repo.appointment_doctor(conn, tenant_id, invoice["appointmentId"])
            latest = repo.latest_payment_amount(conn, tenant_id, invoice_id)
        name = notices.patient_name(engine, tenant_id, invoice["patientId"])
        paid = amount(latest) or amount(invoice["amountPaid"])
        due, currency = amount(invoice["amountDue"]), invoice["currency"]
        left = (f"{notices.money(due, currency)} is still due." if due > 0
                else "The invoice is fully paid.")
        notices.staff(
            engine, tenant_id, "staff_payment_received", user_ids=[doctor],
            permission_slugs=["tenant:finance.billing:payment"],
            branch_id=invoice["branchId"] and str(invoice["branchId"]), actor_user_id=None,
            title="Online payment received",
            message=f"{name} paid {notices.money(paid, currency)} online for invoice"
                    f" {invoice['invoiceNumber']}. {left}",
            entity_type="billing_invoice_payment", entity_id=str(invoice_id),
            action_label="Open invoice", action_url=f"/billing/invoices/{invoice_id}",
            kind="success")
    except Exception as error:
        logger.warning("Payment staff notice failed: %s", type(error).__name__)


# ── Waivers, discounts, refunds, cancellation ───────────────────────────────

def waive(engine, user, invoice_id: str, reason: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        if invoice["status"] == "paid":
            raise bad_request("Paid invoices cannot be waived.")
        waived = amount(invoice["amountDue"])
        save(conn, "patient_invoices", invoice, {
            "waived": True, "waivedReason": reason.strip(), "amountDue": "0.00",
            "status": "paid", "paymentMethod": "Waived", "paidAt": datetime.now(UTC),
            "updatedByUserId": user.id})
    _meeting(engine, tenant, invoice_id)
    notices.about_invoice(
        engine, tenant, invoice_id, title="Invoice waived",
        message=f"The balance of {notices.money(waived, invoice['currency'])} on invoice"
                f" {invoice['invoiceNumber']} has been waived by the clinic. Nothing is due on it.",
        entity_type="patient_invoice_waived", kind="success")
    common.log(engine, tenant, user.id, "STATUS_CHANGE", "billing_invoice", invoice_id,
               {"operation": "waive", "reason": reason.strip()})
    return common.get(engine, tenant, invoice_id)


def discount(engine, user, invoice_id: str, value: float, reason: str) -> dict:
    tenant = user.tenant_id
    value, reason = to_fixed(value), (reason or "").strip()
    if not value > 0:
        raise bad_request("Discount must be greater than zero.")
    if not reason:
        raise bad_request("A reason is required for the discount.")
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id, lock=True)
        if invoice["status"] not in common.OUTSTANDING:
            raise bad_request("A discount can only be given on a bill that still has an amount"
                              " due.")
        due = to_fixed(amount(invoice["amountDue"]))
        if value > due:
            raise bad_request(f"Discount cannot be more than the amount due ({due:.2f}).")
        before = {"discount": num(invoice["discount"]), "total": num(invoice["total"]),
                  "amountDue": num(due)}
        paid = to_fixed(amount(invoice["amountPaid"]))
        values = dict(invoice)
        values["discount"] = money(to_fixed(amount(invoice["discount"]) + value))
        items = charges._items(conn, tenant, invoice_id)
        originals = {i["id"]: dict(i) for i in items}
        total = apply_invoice_tax(values, items)
        charges._save_items(conn, items, originals)
        left = to_fixed(max(0, total - paid))
        status = _status(left, paid)
        note = f"Additional discount {value:.2f}: {reason}"
        old_notes = (invoice["notes"] or "").strip()
        save(conn, "patient_invoices", invoice, {
            **{k: values[k] for k in ("subtotal", "discount", "tax", "total")},
            "amountDue": money(left), "status": status,
            "paidAt": (invoice["paidAt"] or datetime.now(UTC)) if status == "paid"
            else invoice["paidAt"],
            "notes": f"{old_notes}\n{note}" if old_notes else note, "updatedByUserId": user.id})
    if status == "paid":
        _meeting(engine, tenant, invoice_id)
    common.log(engine, tenant, user.id, "UPDATE", "billing_invoice", invoice_id, {
        "operation": "discount", "amount": num(value), "reason": reason, "before": before,
        "after": {"discount": num(values["discount"]), "total": num(total),
                  "amountDue": num(left)}})
    return common.get(engine, tenant, invoice_id)


def request_refund(engine, user, active, invoice_id: str, value, reason: str | None) -> dict:
    tenant = user.tenant_id
    reason = (reason or "").strip() or None
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        if invoice["status"] not in ("paid", "partial", "refunded_pending"):
            raise bad_request("Refund can be requested only for paid or partially paid invoices.")
        paid = amount(invoice["amountPaid"])
        requested = max(paid, 0) if value is None else value
        if requested <= 0:
            raise bad_request("Refund amount must be greater than zero.")
        if requested > paid:
            raise bad_request("Refund amount cannot exceed amount already paid.")
        created = not repo.has_pending_refund(conn, tenant, invoice_id)
        if created:
            insert(conn, "patient_refunds", {
                "tenantId": tenant, "invoiceId": invoice_id,
                "branchId": common.acting_branch(conn, user, active) or invoice["branchId"],
                "amount": money(requested), "status": "pending", "reason": reason})
        save(conn, "patient_invoices", invoice, {
            "refundStatus": "pending", "status": "refunded_pending", "updatedByUserId": user.id})
    common.log(engine, tenant, user.id, "CREATE", "billing_refund", invoice_id, {
        "operation": "refund_request", "requestedAmount": num(requested), "reason": reason,
        "created": created})
    if created:
        notices.refund_requested(engine, invoice_id)
        name = notices.patient_name(engine, tenant, invoice["patientId"])
        because = f": {reason}" if reason else ""
        notices.staff(
            engine, tenant, "staff_refund_requested",
            permission_slugs=["tenant:finance.billing:refund"],
            branch_id=invoice["branchId"] and str(invoice["branchId"]), actor_user_id=user.id,
            title="Refund awaiting approval",
            message=f"{notices.money(requested, invoice['currency'])} refund requested on invoice"
                    f" {invoice['invoiceNumber']} for {name}{because}.",
            entity_type="billing_refund", entity_id=str(invoice_id),
            action_label="Review refund", action_url=f"/billing/invoices/{invoice_id}",
            kind="warning")
    return common.get(engine, tenant, invoice_id)


def decide_refund(engine, user, invoice_id: str, approved: bool, notes: str | None) -> dict:
    tenant = user.tenant_id
    note = (notes or "").strip() or None
    with engine.begin() as conn:
        invoice = _required(conn, tenant, invoice_id)
        refund = repo.pending_refund(conn, tenant, invoice_id)
        if not refund:
            raise bad_request("Invoice does not have a pending refund request.")
        value = amount(refund["amount"])
        if approved and abs(value - amount(invoice["amountPaid"])) > 0.009:
            raise bad_request("Only full refunds can be processed at this time.")
        save(conn, "patient_refunds", refund, {
            "status": "processed" if approved else "rejected", "processedAt": datetime.now(UTC),
            "processedByUserId": user.id, "notes": note})
        requester = invoice["updatedByUserId"] and str(invoice["updatedByUserId"])
        save(conn, "patient_invoices", invoice, {
            "refundStatus": "processed" if approved else "rejected",
            "status": "refunded" if approved
            else _status(amount(invoice["amountDue"]), amount(invoice["amountPaid"])),
            "updatedByUserId": user.id})
    entry = ({"operation": "refund_process", "refundAmount": num(value)} if approved
             else {"operation": "refund_reject", "reason": note})
    common.log(engine, tenant, user.id, "STATUS_CHANGE", "billing_refund", invoice_id, entry)
    _refund_decision(engine, user, invoice, requester, approved, value, note)
    return common.get(engine, tenant, invoice_id)


def _refund_decision(engine, user, invoice, requester, approved, value, note) -> None:
    tenant, invoice_id = user.tenant_id, str(invoice["id"])
    number, shown = invoice["invoiceNumber"], notices.money(value, invoice["currency"])
    name = notices.patient_name(engine, tenant, invoice["patientId"])
    tail = f": {note}" if note else "."
    kind = "success" if approved else "warning"
    notices.staff(
        engine, tenant, "staff_refund_decision", user_ids=[requester], actor_user_id=user.id,
        title="Refund approved" if approved else "Refund rejected",
        message=f"The {shown} refund on invoice {number} for {name} was"
                f" {'approved and processed' if approved else 'rejected'}{tail}",
        entity_type="billing_refund", entity_id=invoice_id, action_label="Open invoice",
        action_url=f"/billing/invoices/{invoice_id}", kind=kind)
    notices.about_invoice(
        engine, tenant, invoice_id,
        title="Refund approved" if approved else "Refund not approved",
        message=f"Your refund of {shown} on invoice {number} has been approved and processed."
        if approved
        else f"Your refund request of {shown} on invoice {number} was not approved{tail}",
        entity_type="patient_refund_decision", kind=kind, event="refund_processed")


def cancel(engine, user, active, invoice_id: str) -> dict:
    tenant = user.tenant_id
    with engine.connect() as conn:
        invoice = _required(conn, tenant, invoice_id)
    if invoice["status"] == "cancelled":
        return common.get(engine, tenant, invoice_id)
    if invoice["status"] == "paid" or amount(invoice["amountPaid"]) > 0:
        request_refund(engine, user, active, invoice_id, amount(invoice["amountPaid"]),
                       "Invoice cancelled after payment")
        return common.get(engine, tenant, invoice_id)
    with engine.begin() as conn:
        save(conn, "patient_invoices", _required(conn, tenant, invoice_id),
             {"status": "cancelled", "amountDue": "0.00", "updatedByUserId": user.id})
    common.log(engine, tenant, user.id, "STATUS_CHANGE", "billing_invoice", invoice_id,
               {"operation": "cancel"})
    return common.get(engine, tenant, invoice_id)


# ── Charges added to and taken off a bill ───────────────────────────────────

def _editable(conn, tenant_id: str, invoice_id):
    invoice = _required(conn, tenant_id, invoice_id, lock=True)
    if invoice["status"] not in ("pending", "partial", "paid"):
        raise bad_request("A cancelled or refunded bill cannot be changed.")
    return invoice


def _apply_totals(conn, user_id, invoice, items: list[dict], originals: dict) -> None:
    """applyInvoiceItemTotals."""
    values = dict(invoice)
    total = apply_invoice_tax(values, items)
    charges._save_items(conn, items, originals)
    paid = amount(invoice["amountPaid"])
    due = to_fixed(max(total - paid, 0))
    status = _status(due, paid)
    save(conn, "patient_invoices", invoice, {
        **{k: values[k] for k in ("subtotal", "discount", "tax", "total")},
        "amountDue": money(due), "status": status,
        "paidAt": (invoice["paidAt"] or datetime.now(UTC)) if status == "paid" else None,
        "updatedByUserId": user_id})


def add_items(engine, user, invoice_id: str, given: list[dict]) -> dict:
    tenant = user.tenant_id
    lines = [{"description": i["description"].strip(), "qty": int(i["qty"]),
              "rate": to_fixed(i["rate"]), "taxRateId": i.get("taxRateId")} for i in given]
    if not lines or any(not (x["description"] and x["qty"] >= 1 and x["rate"] > 0)
                        for x in lines):
        raise bad_request("Every charge needs a description, a quantity and a rate.")
    with engine.connect() as conn:
        taxes = [_tax_terms(conn, tenant, x["taxRateId"]) if x["taxRateId"] else None
                 for x in lines]
    with engine.begin() as conn:
        invoice = _editable(conn, tenant, invoice_id)
        if invoice["status"] == "paid" and amount(invoice["amountPaid"]) > 0:
            raise bad_request("A paid bill cannot take new charges.")
        existing = charges._items(conn, tenant, invoice_id)
        originals = {i["id"]: dict(i) for i in existing}
        first = max([i["sortOrder"] for i in existing], default=-1) + 1
        for index, (line, tax) in enumerate(zip(lines, taxes)):
            item_id = insert(conn, "patient_invoice_items", {
                "tenantId": tenant, "invoiceId": invoice_id, "serviceType": "other",
                "description": line["description"], "qty": line["qty"],
                "rate": money(line["rate"]), "amount": money(to_fixed(line["qty"] * line["rate"])),
                **(tax or _EXEMPT), "sortOrder": first + index})
            item = repo.invoice_item(conn, item_id)
            originals[item["id"]] = dict(item)
            existing.append(item)
        _apply_totals(conn, user.id, invoice, existing, originals)
    common.log(engine, tenant, user.id, "UPDATE", "billing_invoice", invoice_id, {
        "operation": "add_items",
        "items": [{"description": x["description"], "qty": x["qty"], "rate": num(x["rate"])}
                  for x in lines]})
    return common.get(engine, tenant, invoice_id)


def remove_item(engine, user, invoice_id: str, item_id: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        invoice = _editable(conn, tenant, invoice_id)
        items = charges._items(conn, tenant, invoice_id)
        originals = {i["id"]: dict(i) for i in items}
        item = next((i for i in items if str(i["id"]) == item_id.lower()), None)
        if not item:
            raise not_found("Charge not found on this bill")
        if item["serviceType"] == "consultation_fee":
            raise bad_request("The consultation fee cannot be removed from the bill.")
        remaining = [i for i in items if i is not item]
        total = apply_invoice_tax(dict(invoice), [dict(i) for i in remaining])
        paid = amount(invoice["amountPaid"])
        if total < paid:
            raise bad_request(f"{paid:.2f} has already been paid on this bill; removing this"
                              " charge would take the total below it. Refund the payment first.")
        charges._delete_items(conn, [item])
        _apply_totals(conn, user.id, invoice, remaining, originals)
    common.log(engine, tenant, user.id, "UPDATE", "billing_invoice", invoice_id, {
        "operation": "remove_item",
        "item": {"description": item["description"], "amount": num(item["amount"])}})
    return common.get(engine, tenant, invoice_id)
