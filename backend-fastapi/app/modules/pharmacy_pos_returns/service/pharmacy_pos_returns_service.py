"""TenantPharmacyService: raising a credit note, printing it, and cancelling a bill."""

import math
from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_auto_post as books
from app.core import pharmacy_gst as gst
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_rules as rules
from app.core import pharmacy_rx as rx
from app.core import pharmacy_stock as stock
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import (
    assert_record_branch,
    entity,
    find,
    insert,
    journal,
    num,
    update,
)
from app.core.pharmacy_core2 import user_names
from app.core.pharmacy_pos_shared import wallet_entry
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import js_round, locale_key, round2, utc_today
from app.core.pharmacy_values import next_code as series
from app.core.pharmacy_stock import write_tx
from app.core import pharmacy_pos_view as view
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_pos_returns.repository import pharmacy_pos_returns_repository as repo
from app.modules.pharmacy_pos_returns.entity.pharmacy_pos_returns_entity import (
    ADJUST_AGAINST_DUE, HOLD_SUFFIX, NOTE_NUMBERS,
)


def _numbers(row: dict, fields: tuple) -> dict:
    return {**entity(row), **{f: num(row[f]) for f in fields if row.get(f) is not None}}


def note_response(conn: Connection, note_id) -> dict:
    """The note as TypeORM loads it with its `items`."""
    note = repo.find_note(conn, note_id)
    items = repo.note_items(conn, note_id)
    return {**entity(note), "items": [entity(i) for i in items]}


def _journal_note(row: dict, adjusted: bool) -> dict:
    """The saved entity: figures worked out in code are numbers, a column left at its default
    comes back from the insert as text."""
    shown = _numbers(row, NOTE_NUMBERS)
    if not adjusted:
        shown["adjustedAgainstDueAmount"] = entity(row)["adjustedAgainstDueAmount"]
    return shown


def return_share(value, sold: float, before: float, qty: float) -> float:
    """returnShare: rounded on the running total so two returns never add a paisa."""
    def up_to(units):
        return round2(num(value) * units / sold)
    return round2(up_to(before + qty) - up_to(before))


def returned_by_item(conn: Connection, tenant: str, sale_id) -> dict:
    """returnedQtyBySaleItem."""
    return {str(r["saleItemId"]): num(r["qty"])
            for r in repo.returned_quantities(conn, tenant, sale_id)}


def window_days(settings: dict) -> int:
    stored = settings["salesReturnWindowDays"]
    if stored is None:
        return 30
    return min(max(int(stored), 0), 365)


def _hold_batch(conn: Connection, tenant: str, sold_batch_id, condition: str, invoice) -> dict:
    """findOrCreateReturnHoldBatch: unsaleable returns sit on a quarantined batch of their own."""
    sold = find(conn, "pharmacy_medicine_batches", tenant, sold_batch_id)
    if not sold:
        raise bad_request("The batch this line was sold from no longer exists.")
    note = f"Returned {condition.lower()} against {invoice or 'a sale'}; held off sale."
    for attempt in range(1, 21):
        suffix = HOLD_SUFFIX if attempt <= 1 else f"{HOLD_SUFFIX}{attempt}"
        batch_no = f"{sold['batchNo'][:120 - len(suffix)]}{suffix}"
        existing = repo.find_batch_by_number(conn, tenant, sold["medicineId"], batch_no)
        if not existing:
            return insert(conn, "pharmacy_medicine_batches", {
                "tenantId": tenant, "medicineId": sold["medicineId"], "batchNo": batch_no,
                "expiryDate": sold["expiryDate"], "mfgDate": sold["mfgDate"], "stockQty": 0,
                "mrp": sold["mrp"], "purchasePrice": sold["purchasePrice"],
                "sellingPrice": sold["sellingPrice"], "supplierId": sold["supplierId"],
                "supplierInvoiceNo": sold["supplierInvoiceNo"], "receivedAt": datetime.now(),
                "status": "Quarantined", "notes": note})
        if existing["status"] != "Active":
            return update(conn, "pharmacy_medicine_batches", existing, {
                "status": "Quarantined",
                "notes": " | ".join(p for p in (existing["notes"], note) if p)})
    raise bad_request(f"Could not find a free hold batch number for batch {sold['batchNo']}.")


def _note_number(conn: Connection, tenant: str, branch_id, year: str, prefix: str) -> str:
    for _ in range(1000):
        sequence = series(conn, tenant, "CRN", branch_id, year)
        candidate = f"{prefix}/CN/{year}/{sequence:06d}"
        if not repo.note_number_exists(conn, tenant, candidate):
            return candidate
    raise ApiError(409, "Could not find an unused CRN number after 1000 attempts. The numbering"
                        " series needs looking at.")


def _reverse_loyalty(conn: Connection, user: User, patient_id, reference: str, returned) -> None:
    settings = pos_settings(conn, user.tenant_id)
    per = max(0, num(settings["loyaltyRupeesPerPoint"]
                     if settings["loyaltyRupeesPerPoint"] is not None else 100))
    balance = int(num(repo.loyalty_balance(conn, user.tenant_id, patient_id)["total"]))
    if per <= 0:
        return
    earned = math.floor(js_round(max(0, num(returned)) * 100) / js_round(per * 100))
    points = max(0, min(balance, earned))
    if points <= 0:
        return
    insert(conn, "pharmacy_loyalty_entries", {
        "tenantId": user.tenant_id, "patientId": patient_id, "kind": "reverse",
        "points": -points, "reference": reference, "saleId": None, "actorUserId": user.id})


def create_credit_note(conn: Connection, request: Request, user: User, body: dict) -> dict:
    """createPosCreditNote's body: a batch-verified return against the original invoice."""
    tenant = user.tenant_id
    sale = find(conn, "pharmacy_pos_sales", tenant, body["saleId"], lock=True)
    if not sale:
        raise not_found("POS sale not found.")
    assert_record_branch(conn, user, sale["branchId"])
    sale_items = repo.sale_items(conn, sale["id"])
    adjust = (body.get("refundMethod") or "").strip() == ADJUST_AGAINST_DUE
    if body.get("remainderRefundMethod") and not adjust:
        raise bad_request("A remainder refund method only applies when the return is set off"
                          f' against the bill\'s due ("{ADJUST_AGAINST_DUE}").')
    if adjust and round2(num(sale["dueAmount"])) <= 0:
        raise bad_request("This bill has nothing outstanding to set the return off against."
                          " Refund it instead.")
    window = window_days(pos_settings(conn, tenant))
    if sale["invoiceDate"]:
        sold_on = datetime.fromisoformat(f"{str(sale['invoiceDate'])[:10]}T00:00:00")
    else:
        sold_on = sale["createdAt"]
    since = math.floor((datetime.now() - sold_on).total_seconds() * 1000 / 86_400_000)
    if since > window:
        raise bad_request(f"Returns are accepted within {window} days; this invoice is {since}"
                          " days old.")
    by_id = {str(i["id"]): i for i in sale_items}
    already = returned_by_item(conn, tenant, sale["id"])
    note_date = utc_today()
    profile = price.gst_profile(conn, tenant, sale["branchId"])
    year = gst.financial_year(note_date)
    prefix = profile["invoicePrefix"] if profile and profile["invoicePrefix"] is not None else "INV"
    number = _note_number(conn, tenant, sale["branchId"], year, prefix)
    reason = (body.get("reason") or "").strip() or None
    extra = (body.get("notes") or "").strip() or None
    note = insert(conn, "pharmacy_credit_notes", {
        "tenantId": tenant, "noteNumber": number, "financialYear": year, "noteDate": note_date,
        "branchId": sale["branchId"], "gstProfileId": profile["id"] if profile else None,
        "saleId": sale["id"],
        "originalInvoiceNumber": sale["invoiceNumber"] or sale["code"],
        "originalInvoiceDate": str(sale["invoiceDate"])[:10] if sale["invoiceDate"] else None,
        "patientId": sale["patientId"], "customerName": sale["customerName"],
        "buyerGstin": sale["buyerGstin"], "placeOfSupplyStateCode": sale["placeOfSupplyStateCode"],
        "isInterState": sale["isInterState"],
        "reason": reason,
        "refundMethod": body["refundMethod"] if body.get("refundMethod") is not None
        else sale["paymentMethod"],
        "createdByUserId": user.id, "notes": extra})
    lines = []
    for line in body["items"]:
        item = by_id.get(str(line["saleItemId"]).lower())
        if not item:
            raise bad_request("Return line does not belong to this invoice.")
        qty = int(line["qty"])
        if qty <= 0:
            continue
        returnable = num(item["qty"]) - already.get(str(item["id"]), 0)
        if qty > returnable:
            raise bad_request(f"Cannot return {qty} of {item['medicineName']}; only"
                              f" {rules.js_num(returnable)} of that line remain unreturned.")
        if not item["batchId"]:
            raise bad_request(f"{item['medicineName']} was sold before batches were recorded and"
                              " cannot be batch-verified. Post a manual adjustment instead.")
        sold = num(item["qty"]) or 1
        before = already.get(str(item["id"]), 0)

        def share(key, item=item, sold=sold, before=before, qty=qty):
            return return_share(item[key], sold, before, qty)

        condition = line.get("condition") or "Saleable"
        hold = None if condition == "Saleable" else _hold_batch(
            conn, tenant, item["batchId"], condition, sale["invoiceNumber"] or sale["code"])
        lines.append({
            "tenantId": tenant, "creditNoteId": note["id"], "saleItemId": item["id"],
            "medicineId": item["medicineId"], "medicineName": item["medicineName"],
            "batchId": item["batchId"], "batchNo": item["batchNo"],
            "expiryDate": item["expiryDate"], "hsnCode": item["hsnCode"], "qty": qty,
            "unitPrice": num(item["unitPrice"]), "gstPercent": num(item["gstPercent"]),
            "taxableValue": share("taxableValue"), "cgstAmount": share("cgstAmount"),
            "sgstAmount": share("sgstAmount"), "igstAmount": share("igstAmount"),
            "cessAmount": share("cessAmount"), "totalAmount": share("totalAmount"),
            "condition": condition, "heldBatchId": hold["id"] if hold else None})
        medicine = find(conn, "pharmacy_medicines", tenant, item["medicineId"])
        if not medicine:
            raise not_found("Medicine not found")
        why = reason or "Sales return"
        stock.apply_batch_delta(conn, user, medicine, hold["id"] if hold else item["batchId"],
                                -qty, {
            "type": "Returned", "referenceType": "Credit Note", "referenceId": note["id"],
            "referenceCode": number,
            "reason": f"{why} (returned {condition.lower()}, held off sale)" if hold else why,
            "notes": extra, "location": rules.stock_location(conn, tenant, sale["pharmacyId"])})
    if not lines:
        raise bad_request("A credit note needs at least one line.")
    for row in lines:
        insert(conn, "pharmacy_credit_note_items", row)
    if sale["consultationId"]:
        rx.sync_after_dispense(conn, tenant, sale["consultationId"], user.id)

    def total(key):
        return round2(sum(r[key] for r in lines))

    parts = {k: total(k) for k in ("taxableValue", "cgstAmount", "sgstAmount", "igstAmount",
                                   "cessAmount")}
    sub = round2(sum(parts.values()))
    earlier = repo.notes_for_sale(conn, tenant, sale["id"])
    ceiling = round2(num(sale["totalAmount"]) - sum(
        num(e["totalAmount"]) for e in earlier if str(e["id"]) != str(note["id"])))
    rounded = sub if profile and profile["roundToRupee"] is False else gst.rupee_within(sub, ceiling)
    values = {**parts, "roundOffAmount": round2(rounded - sub), "totalAmount": rounded}
    method = body.get("refundMethod")
    wallet_method = method
    if adjust:
        due = round2(num(sale["dueAmount"]))
        adjusted = round2(min(due, rounded))
        values["adjustedAgainstDueAmount"] = adjusted
        remainder = body.get("remainderRefundMethod")
        values["refundedAmount"] = round2(rounded - adjusted) if remainder else 0
        if remainder and values["refundedAmount"] > 0:
            values["notes"] = "\n".join(p for p in (
                note["notes"], f"₹{rules.js_num(values['refundedAmount'])} beyond the due refunded"
                               f" by {remainder}.") if p)
        wallet_method = remainder
        left = round2(due - adjusted)
        paid = round2(num(sale["paidAmount"]))
        update(conn, "pharmacy_pos_sales", sale, {
            "creditAdjustedAmount": round2(num(sale["creditAdjustedAmount"]) + adjusted),
            "dueAmount": left,
            "paymentStatus": "Paid" if left <= 0 else "Partial" if paid > 0 else "Pending"})
    else:
        values["refundedAmount"] = rounded if method else 0
    saved = update(conn, "pharmacy_credit_notes", note, values)
    if sale["patientId"]:
        _reverse_loyalty(conn, user, sale["patientId"], saved["noteNumber"], saved["totalAmount"])
    refunded = round2(num(saved["refundedAmount"]))
    payout = (wallet_method if wallet_method is not None else saved["refundMethod"] or "")
    payout = payout.strip() if isinstance(payout, str) else payout
    if refunded > 0 and payout:
        insert(conn, "pharmacy_credit_note_refunds", {
            "tenantId": tenant, "creditNoteId": saved["id"], "amount": refunded,
            "method": payout, "refundedOn": note_date, "createdByUserId": user.id})
    if (wallet_method or "").strip().lower() == "wallet" and refunded > 0:
        if not sale["patientId"]:
            raise bad_request("Only a registered patient has a wallet. Refund a walk-in in cash,"
                              " card or UPI.")
        wallet_entry(conn, user, sale["patientId"], refunded, "refund", saved["noteNumber"],
                     f"Return {saved['noteNumber']} credited to the patient's advance.")
    books.credit_note(conn, tenant, saved["id"], user.id, note_date, wallet_method)
    journal(conn, request, user, "CREATE", "pharmacy_credit_note", saved["id"], None,
            _journal_note(repo.find_note(conn, saved["id"]), adjust))
    return note_response(conn, saved["id"])


# ------------------------------------------------------------------ cancelling a bill

def cancel_sale(conn: Connection, request: Request, user: User, sale_id: str, body: dict) -> None:
    """cancelPosSale: a credit note for everything not already returned, then the stamp."""
    tenant = user.tenant_id
    reason = body["reason"].strip()
    conditions = {str(c["saleItemId"]).lower(): c["condition"]
                  for c in (body.get("conditions") or [])}
    if len(reason) < 3:
        raise bad_request("Say why the bill is being cancelled.")
    sale = find(conn, "pharmacy_pos_sales", tenant, sale_id, lock=True)
    if not sale:
        raise not_found("POS sale not found.")
    assert_record_branch(conn, user, sale["branchId"])
    if sale["cancelledAt"]:
        raise bad_request(f"{sale['invoiceNumber'] or sale['code']} is already cancelled.")
    items = repo.sale_items(conn, sale["id"])
    back = returned_by_item(conn, tenant, sale["id"])
    lines = [{"saleItemId": str(i["id"]), "qty": num(i["qty"]) - back.get(str(i["id"]), 0),
              "condition": conditions.get(str(i["id"]), "Saleable")} for i in items]
    lines = [line for line in lines if line["qty"] > 0]
    if not lines:
        raise bad_request("Everything on this bill has already been returned; there is nothing"
                          " left to cancel.")
    due = round2(num(sale["dueAmount"]))
    paid = round2(num(sale["paidAmount"]))
    refund_by = body["refundMethod"] if body.get("refundMethod") is not None \
        else sale["paymentMethod"]
    note_body = {"saleId": str(sale["id"]), "items": lines, "reason": f"Bill cancelled: {reason}"}
    if due > 0:
        note_body["refundMethod"] = ADJUST_AGAINST_DUE
        if paid > 0:
            note_body["remainderRefundMethod"] = refund_by
    else:
        note_body["refundMethod"] = refund_by
    note = create_credit_note(conn, request, user, note_body)
    sale = find(conn, "pharmacy_pos_sales", tenant, sale_id)
    update(conn, "pharmacy_pos_sales", sale, {
        "cancelledAt": datetime.now(), "cancelledByUserId": user.id, "cancelReason": reason,
        "cancelCreditNoteId": note["id"]})
    log_activity(conn, request, user, "UPDATE", "pharmacy_pos_sale", str(sale["id"]),
                 {"invoiceNumber": sale["invoiceNumber"], "cancelledAt": None},
                 {"invoiceNumber": sale["invoiceNumber"],
                  "cancelledAt": iso_utc(datetime.utcnow()), "cancelReason": reason,
                  "creditNote": note["noteNumber"], "refundedAmount": num(note["refundedAmount"])})


# ------------------------------------------------------------------ the printed slip

def paid_back(note: dict, payouts: list) -> list:
    recorded = [(p["method"] or "").strip() for p in payouts]
    recorded = [m for m in recorded if m]
    method = (note["refundMethod"] or "").strip()
    from_note = [method] if num(note["refundedAmount"]) > 0 and method \
        and method != ADJUST_AGAINST_DUE else []
    return list(dict.fromkeys(recorded or from_note))


def document(conn: Connection, user: User, note_id: str) -> dict:
    """getCreditNoteDocument: the figures stored on the note, never recomputed."""
    from app.modules.pharmacy_pos_register.service import pharmacy_pos_register_service as register
    tenant = user.tenant_id
    note = find(conn, "pharmacy_credit_notes", tenant, note_id)
    if not note:
        raise not_found("Credit note not found.")
    assert_record_branch(conn, user, note["branchId"])
    invoice = register.invoice(conn, user, str(note["saleId"]))
    names = user_names(conn, [note["createdByUserId"]])
    payouts = repo.refund_methods(conn, tenant, note["id"])
    items = repo.note_items(conn, note["id"])
    items.sort(key=lambda i: (i["createdAt"], locale_key(i["medicineName"])))
    lines = []
    for index, item in enumerate(items):
        medicine = repo.find_medicine(conn, item["medicineId"]) or {}
        batch = repo.find_batch(conn, item["batchId"]) if item["batchId"] else None
        rate = num(item["unitPrice"])
        lines.append({
            "serial": index + 1, "medicineName": item["medicineName"], "batchNo": item["batchNo"],
            "expiryDate": str(item["expiryDate"])[:10] if item["expiryDate"] else None,
            "hsnCode": (item["hsnCode"] or "").strip() or None,
            "packSize": medicine.get("packSize") or None,
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "qty": num(item["qty"]),
            "mrp": num((batch or {}).get("mrp")) or num(medicine.get("mrp")) or rate,
            "rate": rate, "discountAmount": 0, "taxableValue": num(item["taxableValue"]),
            "gstPercent": num(item["gstPercent"]), "cgstAmount": num(item["cgstAmount"]),
            "sgstAmount": num(item["sgstAmount"]), "igstAmount": num(item["igstAmount"]),
            "cessAmount": num(item["cessAmount"]), "totalAmount": num(item["totalAmount"])})
    summary = gst.hsn_summary([{
        "hsnCode": x["hsnCode"], "qty": x["qty"], "taxableValue": x["taxableValue"],
        "ratePercent": x["gstPercent"], "cgst": x["cgstAmount"], "sgst": x["sgstAmount"],
        "igst": x["igstAmount"], "cessAmount": x["cessAmount"], "lineTotal": x["totalAmount"]}
        for x in lines])
    total = round2(num(note["totalAmount"]))
    refunded = round2(num(note["refundedAmount"]))
    adjusted = round2(num(note["adjustedAgainstDueAmount"]))
    cgst, sgst, igst, cess = (round2(num(note[k])) for k in (
        "cgstAmount", "sgstAmount", "igstAmount", "cessAmount"))
    buyer = invoice["buyer"]
    registered = note["buyerGstin"] if note["buyerGstin"] is not None else buyer["gstin"]
    return {
        "creditNoteId": str(note["id"]), "noteNumber": note["noteNumber"],
        "noteDate": str(note["noteDate"])[:10], "financialYear": note["financialYear"],
        "issuedAt": iso_utc(note["createdAt"]) if note["createdAt"] else None,
        "saleId": str(note["saleId"]),
        "originalInvoiceNumber": note["originalInvoiceNumber"],
        "originalInvoiceDate": str(note["originalInvoiceDate"])[:10]
        if note["originalInvoiceDate"] else None,
        "counterName": invoice["counterName"], "supplier": invoice["supplier"],
        "buyer": {**buyer, "name": note["customerName"] or buyer["name"], "gstin": registered,
                  "placeOfSupplyStateCode": note["placeOfSupplyStateCode"]
                  if note["placeOfSupplyStateCode"] is not None
                  else buyer["placeOfSupplyStateCode"],
                  "isRegistered": bool(registered)},
        "lines": lines, "hsnSummary": summary,
        "totals": {"taxableValue": round2(num(note["taxableValue"])), "cgstAmount": cgst,
                   "sgstAmount": sgst, "igstAmount": igst, "cessAmount": cess,
                   "taxAmount": round2(cgst + sgst + igst + cess),
                   "roundOffAmount": round2(num(note["roundOffAmount"])), "totalAmount": total,
                   "amountInWords": gst.amount_in_words(total)},
        "refund": {"method": note["refundMethod"], "paidBackMethods": paid_back(note, payouts),
                   "refundedAmount": refunded, "adjustedAgainstDueAmount": adjusted,
                   "outstandingAmount": max(0, round2(total - refunded - adjusted))},
        "isInterState": bool(note["isInterState"]),
        "reason": (note["reason"] or "").strip() or None,
        "notes": (note["notes"] or "").strip() or None,
        "preparedBy": names.get(str(note["createdByUserId"])) or None}


# ------------------------------------------------------------------ transactions for the routes

def raise_credit_note(request: Request, user: User, body: dict) -> dict:
    with write_tx(request.app.state.engine) as conn:
        return create_credit_note(conn, request, user, body)


def cancel_and_view(request: Request, user: User, sale_id: str, body: dict) -> dict:
    with write_tx(request.app.state.engine) as conn:
        cancel_sale(conn, request, user, sale_id, body)
    with request.app.state.engine.connect() as conn:
        return view.detail(conn, user.tenant_id, find(conn, "pharmacy_pos_sales", user.tenant_id,
                                                      sale_id))
