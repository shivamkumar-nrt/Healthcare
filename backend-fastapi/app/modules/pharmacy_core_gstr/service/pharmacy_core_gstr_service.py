"""Loads the documents of a period for the GST returns and the Tally export."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core import pharmacy_hsn
from app.core import pharmacy_stock as stock
from app.common.filters.errors import ApiError
from app.core.pharmacy_common import num
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_gstr.repository import pharmacy_core_gstr_repository as repo
from app.modules.pharmacy_core_gstr.service import pharmacy_core_gstr_gstr_service as gstr
from app.modules.pharmacy_core_gstr.service import pharmacy_core_gstr_tally_service as tally
from app.modules.pharmacy_core_gstr.entity.pharmacy_core_gstr_entity import (
    CREDIT_NOTE_ITEMS, CREDIT_NOTES, DELIVERY_SAC_CODE, PURCHASE_ORDER_ITEMS, SALE_ITEMS, SALES)


def _utc_day(value: datetime) -> str:
    """Date.toISOString of a timestamp-without-zone that node reads as local time."""
    return value.astimezone(UTC).date().isoformat()


def _profile(conn, tenant_id: str, branch_id: str | None) -> dict | None:
    """resolveGstProfile: the branch's, else the clinic-wide, else one of the same state."""
    if branch_id:
        found = repo.branch_profile(conn, tenant_id, branch_id)
        if found:
            return found
    wide = repo.clinic_profile(conn, tenant_id)
    if wide or not branch_id:
        return wide
    branch = repo.branch_state(conn, tenant_id, branch_id)
    state = ((branch or {}).get("state") or "").strip().lower()
    if not state:
        return None
    return repo.profile_in_state(conn, tenant_id, state)


# ------------------------------------------------------------------ documents

def _sales(conn, tenant_id: str, query: dict) -> list:
    """(sale, lines) for every bill of the period."""
    sales = repo.period_rows(conn, SALES,
                             'COALESCE("invoiceDate", CAST("createdAt" AS date))', tenant_id,
                             query, '"invoiceNumber"', " AND kind::text = 'Sale'")
    return [(s, repo.children(conn, SALE_ITEMS, "saleId", s["id"])) for s in sales]


def _sale_date(sale: dict) -> str:
    return sale["invoiceDate"].isoformat() if sale["invoiceDate"] else _utc_day(sale["createdAt"])


def _line(item: dict) -> dict:
    return {"hsnCode": item["hsnCode"], "description": item["medicineName"], "uqc": "NOS",
            "qty": num(item["qty"]), "ratePercent": num(item["gstPercent"]),
            "taxableValue": num(item["taxableValue"]), "cgst": num(item["cgstAmount"]),
            "sgst": num(item["sgstAmount"]), "igst": num(item["igstAmount"]),
            "cess": num(item["cessAmount"]), "totalAmount": num(item["totalAmount"])}


def _delivery_line(sale: dict) -> list:
    """The delivery charge is quoted inclusive of its own tax."""
    if num(sale["deliveryGstAmount"]) <= 0:
        return []
    gross = round2(max(0, num(sale["deliveryCharge"])))
    percent = max(0, num(sale["deliveryGstPercent"]))
    cgst = sgst = igst = 0
    if gross == 0 or percent == 0:
        percent, taxable = 0, gross
    else:
        taxable = round2(gross * 100 / (100 + percent))
        amount = round2(gross - taxable)
        if sale["isInterState"]:
            igst = amount
        else:
            paise = round(amount * 100)
            sgst, cgst = (paise // 2) / 100, (paise - paise // 2) / 100
    return [{"hsnCode": DELIVERY_SAC_CODE, "description": "Delivery charge", "uqc": "OTH",
             "qty": 1, "ratePercent": percent, "taxableValue": taxable, "cgst": cgst,
             "sgst": sgst, "igst": igst, "cess": 0, "totalAmount": gross}]


def _invoices(conn, sales: list) -> list:
    out = []
    for sale, items in sales:
        lines = []
        for item in items:
            medicine = repo.medicine_units(conn, item["medicineId"]) or {}
            lines.append({
                **_line(item), "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)})
        out.append({
            "invoiceNumber": sale["invoiceNumber"] or sale["code"],
            "invoiceDate": _sale_date(sale), "invoiceValue": num(sale["totalAmount"]),
            "buyerGstin": sale["buyerGstin"], "buyerName": sale["customerName"],
            "placeOfSupplyStateCode": sale["placeOfSupplyStateCode"],
            "isInterState": bool(sale["isInterState"]), "lines": lines + _delivery_line(sale)})
    return out


def _credit_notes(conn, tenant_id: str, query: dict) -> list:
    notes = repo.period_rows(conn, CREDIT_NOTES, '"noteDate"', tenant_id, query,
                             '"noteNumber"')
    out = []
    for note in notes:
        items = repo.children(conn, CREDIT_NOTE_ITEMS, "creditNoteId", note["id"])
        original = note["originalInvoiceDate"]
        out.append({
            "invoiceNumber": note["noteNumber"], "invoiceDate": note["noteDate"].isoformat(),
            "invoiceValue": num(note["totalAmount"]), "buyerGstin": note["buyerGstin"],
            "buyerName": note["customerName"],
            "placeOfSupplyStateCode": note["placeOfSupplyStateCode"],
            "isInterState": bool(note["isInterState"]),
            "originalInvoiceNumber": note["originalInvoiceNumber"],
            "originalInvoiceDate": original.isoformat() if original else None,
            "lines": [_line(i) for i in items]})
    return out


def _purchases(conn, tenant_id: str, query: dict) -> list:
    bills = repo.supplier_bills(conn, tenant_id, query)
    out = []
    for bill in bills:
        gstin = (bill["supplierGstin"] or "").strip() or None
        igst, cgst, sgst, cess, taxable = (round2(num(bill[f])) for f in (
            "igstAmount", "cgstAmount", "sgstAmount", "cessAmount", "taxableValue"))
        out.append({
            "supplierName": "Unknown supplier" if bill["supplierName"] is None
            else bill["supplierName"],
            "supplierGstin": gstin, "invoiceNumber": bill["supplierBillNo"],
            "invoiceDate": bill["billDate"].isoformat() if bill["billDate"] else None,
            "taxableValue": taxable, "igst": igst, "cgst": cgst, "sgst": sgst, "cess": cess,
            "totalAmount": round2(taxable + igst + cgst + sgst + cess),
            **gstr.itc_eligibility(gstin)})
    return out


def _unbilled(conn, tenant_id: str) -> dict:
    """findUnbilledReceipts, as far as the register reports it: how many and what they are worth."""
    receipts = repo.recent_receipts(conn, tenant_id)
    bills = repo.open_supplier_bill_keys(conn, tenant_id)
    billed = {(b["supplierId"], (b["supplierBillNo"] or "").strip().lower()) for b in bills}
    values, ordered = [], set()
    for receipt in receipts:
        if receipt["purchaseOrderId"]:
            ordered.add(receipt["purchaseOrderId"])
        number = (receipt["supplierInvoiceNo"] or "").strip() or receipt["code"]
        if (receipt["supplierId"], number.lower()) not in billed:
            values.append(round2(num(receipt["totalValue"])))
    orders = repo.received_orders(conn, tenant_id)
    for order in orders:
        if order["id"] in ordered:
            continue
        lines = repo.children(conn, PURCHASE_ORDER_ITEMS, "purchaseOrderId", order["id"])
        values.append(round2(sum(max(0, round2(num(x["unitPrice"]) * num(x["receivedQty"])))
                                 for x in lines)))
    return {"count": len(values), "totalValue": round2(sum(values))}


# ------------------------------------------------------------------ GST returns

def _describer(conn, tenant_id: str):
    rates = repo.active_tax_rates(conn, tenant_id)
    by_code: dict = {}
    for rate in rates:
        description = (rate["description"] or "").strip()
        if description:
            by_code.setdefault(rate["hsnCode"], description)

    def describe(code: str):
        if code in by_code:
            return by_code[code]
        entry = pharmacy_hsn.find_entry(code)
        return entry["description"] if entry else None
    return describe


def _period(query: dict) -> dict:
    return {"from": query["dateFrom"], "to": query["dateTo"]}


def gstr1(conn: Connection, tenant_id: str, query: dict) -> dict:
    invoices = _invoices(conn, _sales(conn, tenant_id, query))
    notes = _credit_notes(conn, tenant_id, query)
    profile = _profile(conn, tenant_id, query.get("branchId"))
    registered, unregistered = gstr.credit_debit_notes(notes)
    return {
        "period": _period(query), "gstin": profile["gstin"] if profile else None,
        "b2b": gstr.b2b(invoices), "b2cs": gstr.b2cs(invoices), "cdnr": registered,
        "cdnur": unregistered,
        "hsn": gstr.hsn(invoices, profile["hsnDigits"] if profile else 4,
                        _describer(conn, tenant_id)),
        "documents": gstr.document_series(
            [("Invoices for outward supply", x["invoiceNumber"]) for x in invoices]
            + [("Credit Note", x["invoiceNumber"]) for x in notes]),
        "counts": {"invoices": len(invoices), "creditNotes": len(notes)}}


def gstr3b(conn: Connection, tenant_id: str, query: dict) -> dict:
    # The purchases side takes no branch, as in NestJS.
    return {"period": _period(query), **gstr.summary_3b(
        _invoices(conn, _sales(conn, tenant_id, query)), _credit_notes(conn, tenant_id, query),
        _purchases(conn, tenant_id, query))}


def purchase_register(conn: Connection, tenant_id: str, query: dict) -> dict:
    return {"period": _period(query), **gstr.register(_purchases(conn, tenant_id, query)),
            "unbilledReceipts": _unbilled(conn, tenant_id)}


# ------------------------------------------------------------------ Tally

def ledger_map(conn: Connection, tenant_id: str) -> dict:
    row = repo.ledger_map_row(conn, tenant_id)
    stored = (row or {}).get("tallyLedgerMap") or {}
    return {**tally.DEFAULT_MAP, **stored,
            "salesByRate": {**tally.DEFAULT_MAP["salesByRate"],
                            **(stored.get("salesByRate") or {})}}


def save_ledger_map(conn: Connection, tenant_id: str, changes: dict) -> dict:
    settings = stock.pos_settings(conn, tenant_id)
    by_rate = changes.get("salesByRate")
    merged = {**ledger_map(conn, tenant_id), **changes,
              "salesByRate": {**tally.DEFAULT_MAP["salesByRate"],
                              **(by_rate if isinstance(by_rate, dict) else {})}}
    repo.save_settings(conn, settings, {"tallyLedgerMap": merged})
    return merged


def _sale_source(sale: dict, items: list) -> dict:
    rates: dict = {}
    for item in items:
        rate = num(item["gstPercent"])
        rates[rate] = rates.get(rate, 0) + num(item["taxableValue"])
    return {
        "invoiceNumber": sale["invoiceNumber"] or sale["code"], "invoiceDate": _sale_date(sale),
        "customerName": sale["customerName"], "buyerGstin": sale["buyerGstin"],
        "isInterState": bool(sale["isInterState"]), "paymentMethod": sale["paymentMethod"],
        **{f: num(sale[f]) for f in (
            "totalAmount", "roundOffAmount", "deliveryCharge", "deliveryGstAmount", "cgstAmount",
            "sgstAmount", "igstAmount", "cessAmount")},
        "rateLines": [{"ratePercent": k, "taxableValue": round2(v)} for k, v in rates.items()]}


def _note_source(note: dict) -> dict:
    lines = note["lines"]
    totals = {f"{k}Amount": sum(x[k] for x in lines) for k in ("cgst", "sgst", "igst", "cess")}
    parts = round2(sum(x["taxableValue"] for x in lines) + sum(totals.values()))
    return {
        "invoiceNumber": note["invoiceNumber"], "invoiceDate": note["invoiceDate"],
        "customerName": "Walk-in" if note["buyerName"] is None else note["buyerName"],
        "buyerGstin": note["buyerGstin"], "isInterState": note["isInterState"],
        "paymentMethod": "Cash", "totalAmount": note["invoiceValue"],
        "roundOffAmount": round2(note["invoiceValue"] - parts), "rateLines": lines, **totals}


def tally_export(conn: Connection, tenant_id: str, query: dict) -> dict:
    ledgers = ledger_map(conn, tenant_id)
    profile = _profile(conn, tenant_id, query.get("branchId"))
    sales = _sales(conn, tenant_id, query)
    notes = _credit_notes(conn, tenant_id, query)
    purchases = _purchases(conn, tenant_id, query)
    sources = [_sale_source(s, items) for s, items in sales]
    if (query.get("mode") or "summary") == "summary":
        vouchers = tally.day_summaries(sources, ledgers,
                                       profile["invoicePrefix"] if profile else "PHARMACY")
    else:
        vouchers = [tally.sales_voucher(s, ledgers) for s in sources]
    vouchers += [tally.credit_note_voucher(_note_source(n), ledgers) for n in notes]
    vouchers += [tally.purchase_voucher(
        {**p, "number": p["invoiceNumber"] or "PO",
         "date": p["invoiceDate"] or query["dateFrom"]}, ledgers) for p in purchases]
    write_offs = repo.approved_write_offs(conn, tenant_id, query)
    vouchers += [tally.write_off_journal(
        w["code"], _utc_day(w["approvedAt"]) if w["approvedAt"] else query["dateFrom"],
        w["medicineName"], w["batchNo"], num(w["totalCost"]), ledgers) for w in write_offs]
    wrong = tally.unbalanced(vouchers)
    if wrong:
        raise ApiError(422, f"Refusing to export {len(wrong)} unbalanced voucher(s): "
                            f"{', '.join(wrong)}. Tally rejects the whole file rather than the"
                            " offending voucher.")
    company = query.get("companyName")
    if company is None:
        company = profile["legalName"] if profile else "Pharmacy"
    return {
        "xml": tally.xml(vouchers, company), "csv": tally.csv(vouchers),
        "voucherCount": len(vouchers),
        "totals": {"invoices": len(sales), "creditNotes": len(notes),
                   "purchases": len(purchases), "writeOffs": len(write_offs)}}


# ------------------------------------------------------------------ request transactions

def run_in_transaction(request, act):
    """Runs `act(conn)` in one transaction on the app's engine."""
    with request.app.state.engine.begin() as conn:
        return act(conn)
