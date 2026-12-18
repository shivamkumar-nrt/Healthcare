"""The part of TenantBillingService a procedure sitting reaches: keeping its charges
on the right bill, and reading what is owed. Port of billing.service.ts,
procedure-charge-lines.ts and invoice-tax.ts."""

import math
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.modules.procedure_catalog.service.procedure_catalog_service import gst, round2
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert, save
from app.modules.procedure_workflow.repository import procedure_workflow_billing_repository as repo
from app.modules.procedure_workflow.entity.procedure_workflow_entity import DROPPED as _DROPPED, TAX_KEYS as _TAX_KEYS


def to_fixed(value) -> float:
    """Number(value.toFixed(2))."""
    return float(Decimal(float(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def money(value) -> str:
    return f"{to_fixed(value):.2f}"


def amount_of(value) -> float:
    try:
        number = float(value or 0)
    except (TypeError, ValueError):
        return 0.0
    return number if math.isfinite(number) else 0.0


def js_round(value: float) -> int:
    return math.floor(value + 0.5)


def cents(value) -> float:
    return js_round(amount_of(value) * 100) / 100


def procedure_total(procedure) -> float:
    """calculateServiceTotal for a catalogue row."""
    return gst(procedure)[1]


def catalog_line_tax(master, price) -> dict:
    taxable = bool(master) and master.get("taxTreatment") == "taxable"
    rate = max(0.0, amount_of(master.get("gstPercent"))) if taxable else 0.0
    tax_id = master.get("taxRateId") if master else None
    return {
        "amount": cents(price),
        "taxRateId": str(tax_id) if tax_id else None,
        "gstPercent": f"{rate:.2f}",
        "taxTreatment": "taxable" if taxable else "exempt",
        "priceIncludesGst": rate > 0 and bool(master.get("priceIncludesGst")),
    }


def procedure_charge_lines(description: str, total, procedure, sittings: int = 1) -> list[dict]:
    """The procedure at its GST (price inclusive), consumables apart and untaxed."""
    def line(label, amount, master):
        taxed = catalog_line_tax({**master, "priceIncludesGst": True} if master else None, amount)
        return {"description": label, "qty": 1, "rate": taxed["amount"], "serviceType": "other",
                **taxed}

    whole = cents(total)
    if not procedure:
        return [line(description, whole, None)]
    gross = procedure_total(procedure) * max(1, sittings)
    charge = min(whole, js_round(gross * 100) / 100)
    consumables = js_round((whole - charge) * 100) / 100
    lines = [line(description, charge, dict(procedure))]
    if consumables > 0:
        lines.append(line(f"{description} — consumables", consumables, None))
    return lines


# ── invoice-tax.ts ──────────────────────────────────────────────────────────

def _paise(value) -> int:
    return js_round(amount_of(value) * 100)


def _spread(amounts: list[int], discount: int) -> list[int]:
    total = sum(amounts)
    if total <= 0 or discount <= 0:
        return [0] * len(amounts)
    exact = [value * discount / total for value in amounts]
    shares = [math.floor(value) for value in exact]
    left = discount - sum(shares)
    order = sorted(range(len(exact)),
                   key=lambda i: (-(exact[i] - math.floor(exact[i])), i))
    for index in order[:max(0, left)]:
        shares[index] += 1
    return shares


def apply_invoice_tax(invoice: dict, items: list[dict]) -> float:
    """Writes each line's tax and the bill's totals. Returns the total."""
    taxable = [i.get("taxTreatment") == "taxable" for i in items]
    percents = [amount_of(i.get("gstPercent")) for i in items]
    rates = [max(0.0, p) if t else 0.0 for p, t in zip(percents, taxable)]
    grosses = [max(0, _paise(i["amount"])) for i in items]
    inclusive = [bool(i.get("priceIncludesGst")) and rate > 0 for i, rate in zip(items, rates)]
    amounts = [g - js_round(g * r / (100 + r)) if inc else g
               for g, r, inc in zip(grosses, rates, inclusive)]
    subtotal = sum(amounts)
    discount = min(subtotal, max(0, _paise(invoice.get("discount"))))
    shares = _spread(amounts, discount)
    tax = 0
    for n, item in enumerate(items):
        value = (amounts[n] - shares[n]) / 100
        if inclusive[n] and shares[n] == 0:
            gst_paise = grosses[n] - amounts[n]
            sgst_paise = gst_paise // 2
            percent, cgst, sgst = rates[n], (gst_paise - sgst_paise) / 100, sgst_paise / 100
        else:
            percent = rates[n]
            half = round2(value * percent / 100 / 2) if percent else 0
            cgst = sgst = half
        tax += _paise(cgst) + _paise(sgst)
        item["taxTreatment"] = "taxable" if taxable[n] else "exempt"
        item["gstPercent"] = money(percent)
        item["taxableAmount"] = money(value)
        item["cgstAmount"] = money(cgst)
        item["sgstAmount"] = money(sgst)
    legacy = max(0.0, amount_of(invoice.get("legacyTax")))
    total = js_round(((subtotal - discount + tax) / 100 + legacy) * 100) / 100
    invoice["subtotal"] = money(subtotal / 100)
    invoice["discount"] = money(discount / 100)
    invoice["tax"] = money(js_round((tax / 100 + legacy) * 100) / 100)
    invoice["total"] = money(total)
    return total


def _status(due: float, paid: float) -> str:
    return "paid" if due <= 0 else "partial" if paid > 0 else "pending"


# ── Reads ───────────────────────────────────────────────────────────────────

def package_billing_summaries(conn: Connection, tenant_id: str, ids: list) -> dict:
    ids = list(dict.fromkeys(str(i) for i in ids if i))
    if not ids:
        return {}
    packages = repo.patient_packages(conn, tenant_id, ids)
    plans = repo.advised_plans(conn, tenant_id, ids)
    invoice_ids = [str(p["invoiceId"]) for p in plans if p["invoiceId"]]
    invoices = {}
    if invoice_ids:
        rows = repo.invoices_by_ids(conn, tenant_id, invoice_ids)
        invoices = {str(r["id"]): r for r in rows}
    result = {}
    for package in packages:
        key = str(package["id"])
        invoice_id = next((str(p["invoiceId"]) for p in plans
                           if str(p["patientPackageId"]) == key and p["invoiceId"]), None)
        invoice = invoices.get(invoice_id)
        total = invoice["total"] if invoice else package["price"]
        result[key] = {
            "patientPackageId": key,
            "packageName": package["packageName"],
            "price": to_fixed(amount_of(package["price"])),
            "sittingsPurchased": package["sittingsPurchased"],
            "sittingsCompleted": package["sittingsCompleted"],
            "invoiceId": str(invoice["id"]) if invoice else None,
            "invoiceNumber": invoice["invoiceNumber"] if invoice else None,
            "invoiceStatus": invoice["status"] if invoice else None,
            "total": to_fixed(amount_of(total)),
            "amountPaid": to_fixed(amount_of(invoice["amountPaid"] if invoice else 0)),
            "amountDue": to_fixed(amount_of(invoice["amountDue"])) if invoice else 0,
        }
    return result


def own_procedure_invoices(conn: Connection, tenant_id: str, sitting_ids: list) -> dict:
    """Sittings' own live bills, found by the marker in their notes."""
    ids = list(dict.fromkeys(str(i) for i in sitting_ids if i))
    if not ids:
        return {}
    rows = repo.own_invoices(conn, tenant_id, [f"%[source:procedure:{i}]%" for i in ids])
    result = {}
    for sitting in ids:
        marker = f"[source:procedure:{sitting}]"
        invoice = next((r for r in rows if marker in (r["notes"] or "")), None)
        if invoice:
            result[sitting] = {
                "invoiceId": str(invoice["id"]),
                "invoiceNumber": invoice["invoiceNumber"],
                "status": invoice["status"],
                "total": to_fixed(amount_of(invoice["total"])),
                "amountPaid": to_fixed(amount_of(invoice["amountPaid"])),
                "amountDue": to_fixed(amount_of(invoice["amountDue"])),
            }
    return result


def is_consultation(visit_type, status) -> bool:
    return visit_type not in ("Procedure", "Surgery") and status not in ("cancelled", "no_show")


def _visit_appointment(conn: Connection, tenant_id: str, group_id) -> str | None:
    rows = repo.booking_group_appointments(conn, tenant_id, group_id)
    return next((str(r[0]) for r in rows if is_consultation(r[1], r[2])), None)


# ── Invoice writing ─────────────────────────────────────────────────────────

def _invoice(conn: Connection, tenant_id: str, invoice_id, lock: bool = False):
    return repo.find_invoice(conn, tenant_id, invoice_id, lock)


def _items(conn: Connection, tenant_id: str, invoice_id) -> list[dict]:
    return repo.invoice_items(conn, tenant_id, invoice_id)


def _delete_items(conn: Connection, items: list[dict]) -> None:
    repo.delete_items(conn, [str(i["id"]) for i in items])


def _save_items(conn: Connection, items: list[dict], originals: dict) -> None:
    for item in items:
        if "id" in item:
            save(conn, "patient_invoice_items", originals[item["id"]],
                 {k: item[k] for k in _TAX_KEYS})
        else:
            insert(conn, "patient_invoice_items", item)


def _taxed(invoice, items: list[dict]) -> tuple[dict, float]:
    """The bill's new totals and lines, without writing either."""
    values = dict(invoice)
    total = apply_invoice_tax(values, items)
    return {k: values[k] for k in ("subtotal", "discount", "tax", "total")}, total


def _starts(item: dict, prefixes: list[str]) -> bool:
    return any(item["description"].startswith(p) for p in prefixes)


def _retotal(conn: Connection, tenant_id: str, invoice, items: list[dict], actor,
             paid: float, originals: dict) -> None:
    values, total = _taxed(invoice, items)
    _save_items(conn, items, originals)
    due = to_fixed(max(0, total - paid))
    save(conn, "patient_invoices", invoice, {
        **values, "amountDue": money(due), "status": _status(due, paid),
        "updatedByUserId": actor})


def _new_invoice(engine: Engine, data: dict, marker: str) -> str:
    tenant = data["tenantId"]
    with engine.begin() as conn:
        currency = repo.default_currency(conn, tenant)
        if not currency:
            insert(conn, "payment_gateway_settings",
                   {"tenantId": tenant, "razorpayEnabled": True, "razorpayTestMode": True})
        currency = (currency[0] if currency else None) or "INR"
        day = date.fromisoformat(data["serviceDate"][:10])
        branch = None
        if data.get("appointmentId"):
            branch = repo.appointment_branch(conn, tenant, data["appointmentId"])
        branch = branch or data.get("branchId") or _billing_branch(conn, tenant, data["patientId"])
        prefix = f"INV-{day:%Y%m%d}"
        last = repo.last_invoice_number(conn, prefix)
        digits = (last.split("-")[-1].strip() if last else "0000")
        sequence = (int(digits) if digits.isdigit() else 0) + 1
        return insert(conn, "patient_invoices", {
            "tenantId": tenant, "patientId": data["patientId"], "appointmentId": None,
            "branchId": str(branch) if branch else None,
            "invoiceNumber": f"{prefix}-{sequence:04d}",
            "invoiceDate": datetime(day.year, day.month, day.day, tzinfo=UTC),
            "dueDate": day, "currency": currency, "status": "pending", "subtotal": 0,
            "discount": 0, "tax": 0, "total": 0, "amountPaid": 0, "amountDue": 0,
            "refundStatus": "none", "waived": False,
            "notes": f"{marker} {data['sourceLabel']}",
            "createdByUserId": data["actorUserId"], "updatedByUserId": data["actorUserId"]})


def _billing_branch(conn: Connection, tenant_id: str, patient_id):
    latest = repo.latest_patient_branch(conn, tenant_id, patient_id)
    if latest:
        return latest
    branches = repo.branch_ids(conn, tenant_id)
    return branches[0] if len(branches) == 1 else None


def sync_service_charge(engine: Engine, data: dict) -> None:
    """syncServiceChargeInvoice: one source's lines on its own bill."""
    lines = []
    for line in data["lines"]:
        line = {**line,
                "qty": max(1, int(amount_of(line.get("qty", 1)))),
                "rate": to_fixed(line["amount"] if line.get("rate") is None else line["rate"]),
                "amount": to_fixed(line["amount"])}
        if math.isfinite(line["amount"]) and line["amount"] > 0:
            lines.append(line)
    if not lines:
        return
    tenant, actor = data["tenantId"], data["actorUserId"]
    source_id, label = data["sourceId"], data["sourceLabel"]
    marker = f"[source:{data['sourceType']}:{source_id}]"
    display = (data.get("sourceDisplayId") or "").strip() or source_id
    prefix = f"{label} ({display}) - "
    prefixes = list(dict.fromkeys([prefix, f"{label} ({source_id}) - "]))
    with engine.connect() as conn:
        invoice_id = repo.invoice_id_by_marker(conn, tenant, marker)
    invoice_id = str(invoice_id) if invoice_id else _new_invoice(engine, data, marker)

    with engine.begin() as conn:
        invoice = _invoice(conn, tenant, invoice_id)
        if not invoice:
            raise not_found("Invoice not found")
        existing = _items(conn, tenant, invoice_id)
        originals = {i["id"]: dict(i) for i in existing}
        retained = [i for i in existing if not _starts(i, prefixes)]
        replaced = [i for i in existing if _starts(i, prefixes)]
        if replaced:
            _delete_items(conn, replaced)
        first = max([i["sortOrder"] or 0 for i in retained], default=-1) + 1
        created = [{
            "tenantId": tenant, "invoiceId": invoice_id,
            "serviceType": line.get("serviceType") or "other",
            "description": f"{prefix}{line['description']}", "qty": line["qty"],
            "rate": money(line["rate"]), "amount": money(line["amount"]),
            "sortOrder": first + n, "taxRateId": line.get("taxRateId"),
            "gstPercent": line.get("gstPercent") or "0.00",
            "taxTreatment": line.get("taxTreatment") or "exempt",
            "priceIncludesGst": bool(line.get("priceIncludesGst")),
        } for n, line in enumerate(lines)]
        values, total = _taxed(invoice, retained + created)
        _save_items(conn, retained + created, originals)

        paid = amount_of(invoice["amountPaid"])
        if data["paymentState"] == "paid":
            def gross(item):
                if item.get("priceIncludesGst"):
                    return to_fixed(amount_of(item["amount"]))
                return to_fixed(amount_of(item["amount"]) + amount_of(item.get("cgstAmount"))
                                + amount_of(item.get("sgstAmount")))

            source_total = sum(gross(i) for i in created)
            source_paid = to_fixed(min(source_total, max(0, source_total)))
            previous = sum(gross(i) for i in replaced)
            paid = to_fixed(max(0, paid - previous) + source_paid)
            if source_paid > 0:
                insert(conn, "patient_payments", {
                    "tenantId": tenant, "invoiceId": invoice_id, "amount": money(source_paid),
                    "method": data.get("paymentMethod") or "Cash", "source": "manual",
                    "status": "success",
                    "transactionReference": (data.get("sourceDisplayId") or "").strip()
                    or source_id,
                    "notes": f"Payment recorded from {label}.",
                    "paidAt": datetime.now(UTC), "recordedByUserId": actor})
        due = to_fixed(max(0, total - paid))
        status = _status(due, paid)
        method = invoice["paymentMethod"]
        if data["paymentState"] == "paid":
            method = data.get("paymentMethod") or method or "Cash"
        save(conn, "patient_invoices", invoice, {
            **values, "amountPaid": money(paid), "amountDue": money(due), "status": status,
            "paymentMethod": method,
            "paidAt": (invoice["paidAt"] or datetime.now(UTC)) if status == "paid"
            else invoice["paidAt"],
            "updatedByUserId": actor})

        # The same charges must not stay on the visit's own bill as well.
        if data.get("appointmentId"):
            visit = repo.visit_invoice(conn, tenant, data["appointmentId"])
            if visit and str(visit["id"]) != invoice_id:
                items = _items(conn, tenant, visit["id"])
                originals = {i["id"]: dict(i) for i in items}
                removed = [i for i in items if _starts(i, prefixes)]
                if removed:
                    _delete_items(conn, removed)
                    _retotal(conn, tenant, visit, [i for i in items if not _starts(i, prefixes)],
                             actor, to_fixed(amount_of(visit["amountPaid"])), originals)


# ── A sitting's bill ────────────────────────────────────────────────────────

def _sitting_lines(sitting, procedure) -> list[dict]:
    """visitSittingBillLines: the booked fee, then each extra."""
    lines = []
    fee = to_fixed(amount_of(sitting["totalCost"]))
    if fee > 0:
        name = ((procedure or {}).get("name") or "").strip() or "Procedure"
        for line in procedure_charge_lines(name, fee, procedure):
            lines.append({k: line[k] for k in ("description", "qty", "rate", "taxRateId",
                                               "gstPercent", "taxTreatment", "priceIncludesGst")})
    for extra in sitting["additionalServices"] or []:
        rate = to_fixed(amount_of((extra or {}).get("unitPrice")))
        qty = max(1, js_round(amount_of((extra or {}).get("quantity")) or 1))
        name = ((extra or {}).get("name") or "").strip()
        if name and rate > 0:
            lines.append({"description": name, "qty": qty, "rate": rate, "taxRateId": None,
                          "gstPercent": "0.00", "taxTreatment": "exempt",
                          "priceIncludesGst": False})
    return lines


def _procedure(conn: Connection, procedure_id):
    return repo.procedure(conn, procedure_id)


def _sync_visit_charges(engine: Engine, tenant_id: str, actor: str, group_id) -> None:
    """syncVisitProcedureChargesForGroup: the visit's sittings on its consultation bill."""
    with engine.begin() as conn:
        appointment_id = _visit_appointment(conn, tenant_id, group_id)
        if not appointment_id:
            return
        invoice_id = repo.visit_invoice_id(conn, tenant_id, appointment_id)
        if not invoice_id:
            return
        sittings = repo.group_sittings(conn, tenant_id, group_id)
        sittings = [s for s in sittings
                    if not s["sourceAppointmentId"] and not s["procedureBookingId"]]
        if not sittings:
            return
        standalone = own_procedure_invoices(conn, tenant_id, [s["id"] for s in sittings])
        invoice = _invoice(conn, tenant_id, invoice_id, lock=True)
        if not invoice or invoice["status"] not in ("pending", "partial", "paid"):
            return
        items = _items(conn, tenant_id, invoice_id)
        originals = {i["id"]: dict(i) for i in items}
        changed = False
        for sitting in sittings:
            ref = f"procedure-case:{sitting['id']}"
            wanted = ([] if sitting["status"] in _DROPPED or str(sitting["id"]) in standalone
                      else _sitting_lines(sitting, _procedure(conn, sitting["procedureId"])))
            current = [i for i in items if i["sourceRef"] == ref]
            if len(current) == len(wanted) and all(
                    i["description"] == w["description"] and i["qty"] == w["qty"]
                    and to_fixed(amount_of(i["rate"])) == w["rate"]
                    for i, w in zip(current, wanted)):
                continue
            if current:
                _delete_items(conn, current)
                items = [i for i in items if i["sourceRef"] != ref]
            first = max([i["sortOrder"] for i in items], default=-1) + 1
            for n, line in enumerate(wanted):
                item = {
                    "tenantId": tenant_id, "invoiceId": str(invoice_id), "serviceType": "other",
                    "description": line["description"], "qty": line["qty"],
                    "rate": money(line["rate"]), "amount": money(line["qty"] * line["rate"]),
                    "sortOrder": first + n, "sourceRef": ref, "taxRateId": line["taxRateId"],
                    "gstPercent": line["gstPercent"], "taxTreatment": line["taxTreatment"],
                    "priceIncludesGst": line["priceIncludesGst"]}
                item["id"] = insert(conn, "patient_invoice_items", item)
                originals[item["id"]] = repo.item_by_id(conn, item["id"])
                items.append(item)
            changed = True
        if not changed:
            return
        values, total = _taxed(invoice, items)
        _save_items(conn, items, originals)
        paid = amount_of(invoice["amountPaid"])
        due = to_fixed(max(total - paid, 0))
        status = _status(due, paid)
        save(conn, "patient_invoices", invoice, {
            **values, "amountDue": money(due), "status": status, "updatedByUserId": actor,
            "paidAt": (invoice["paidAt"] or datetime.now(UTC)) if status == "paid" else None})


def _cancel_invoice(engine: Engine, tenant_id: str, actor: str, invoice_id) -> None:
    with engine.begin() as conn:
        invoice = _invoice(conn, tenant_id, invoice_id)
        if not invoice:
            raise not_found("Invoice not found")
        if invoice["status"] == "cancelled":
            return
        if invoice["status"] == "paid" or amount_of(invoice["amountPaid"]) > 0:
            # NestJS asks for a refund of nothing here, which its refund check refuses.
            raise bad_request("Refund amount must be greater than zero.")
        save(conn, "patient_invoices", invoice,
             {"status": "cancelled", "amountDue": "0.00", "updatedByUserId": actor})
        repo.log_invoice_cancel(conn, tenant_id, actor, invoice_id)


def sync_sitting_bill(engine: Engine, tenant_id: str, actor: str, case_id: str) -> None:
    """syncSittingBill: the visit's bill when booked with one, else the sitting's own."""
    with engine.connect() as conn:
        sitting = repo.sitting(conn, tenant_id, case_id)
        if not sitting:
            return
        group = sitting["bookingGroupId"]
        on_visit = bool(
            group and not sitting["sourceAppointmentId"] and not sitting["procedureBookingId"]
            and _visit_appointment(conn, tenant_id, group)
            and not own_procedure_invoices(conn, tenant_id, [sitting["id"]]))
        if not on_visit and sitting["procedureBookingId"]:
            return
        procedure = _procedure(conn, sitting["procedureId"])
        own = own_procedure_invoices(conn, tenant_id, [sitting["id"]]).get(str(sitting["id"]))
    if on_visit:
        _sync_visit_charges(engine, tenant_id, actor, group)
        return
    lines = [] if sitting["status"] in _DROPPED else [
        {**line, "amount": to_fixed(line["qty"] * line["rate"]), "serviceType": "other"}
        for line in _sitting_lines(sitting, procedure)]
    if not lines:
        if own and own["amountPaid"] <= 0:
            _cancel_invoice(engine, tenant_id, actor, own["invoiceId"])
        return
    sync_service_charge(engine, {
        "tenantId": tenant_id, "patientId": str(sitting["patientId"]),
        "appointmentId": str(sitting["sourceAppointmentId"])
        if sitting["sourceAppointmentId"] else None,
        "branchId": str(sitting["branchId"]) if sitting["branchId"] else None,
        "actorUserId": actor, "sourceType": "procedure", "sourceId": str(sitting["id"]),
        "sourceDisplayId": procedure["code"] if procedure else str(sitting["id"]),
        "sourceLabel": "Procedure", "serviceDate": sitting["scheduledDate"].isoformat(),
        "paymentState": "pending", "paymentMethod": None, "lines": lines})
