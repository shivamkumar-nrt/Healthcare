"""Supplier bills, ageing, payment plan, statements, rate variance and unbilled deliveries."""

import re
from datetime import date, datetime

from app.core import clock
from app.core.pharmacy_common import num, plain
from app.core.pharmacy_core2 import js, require, total
from app.core.pharmacy_values import locale_key, round2, utc_today
from app.modules.pharmacy_core2_payables.repository import pharmacy_core2_payables_repository as repo
from app.modules.pharmacy_core2_payables.entity.pharmacy_core2_payables_entity import BUCKETS, KIND_ORDER, UNKNOWN as _UNKNOWN


def _day(value) -> str | None:
    return value.isoformat() if value else None

def bill_response(bill) -> dict:
    amount, paid = num(bill["totalAmount"]), num(bill["paidAmount"])
    money = ("subtotal", "discountAmount", "taxableValue", "cgstAmount", "sgstAmount",
             "igstAmount", "cessAmount", "freightAmount", "otherCharges", "roundOffAmount")
    return {
        "id": str(bill["id"]), "code": bill["code"], "supplierId": str(bill["supplierId"]),
        "supplierName": bill["supplierName"], "supplierBillNo": bill["supplierBillNo"],
        "billDate": _day(bill["billDate"]), "dueDate": _day(bill["dueDate"]),
        "purchaseOrderId": plain("id", bill["purchaseOrderId"]),
        **{k: num(bill[k]) for k in money}, "totalAmount": amount, "paidAmount": paid,
        "outstandingAmount": 0 if bill["status"] == "Cancelled"
        else max(0, round2(amount - paid)),
        "status": bill["status"], "notes": bill["notes"],
        "updatedAt": plain("updatedAt", bill["updatedAt"])}


def list_bills(conn, tenant: str, query: dict) -> list:
    where, params = "", {}
    for key, clause in (("supplierId", ' AND b."supplierId" = :supplierId'),
                        ("status", " AND b.status = :status"),
                        ("dateFrom", ' AND b."billDate" >= :dateFrom'),
                        ("dateTo", ' AND b."billDate" <= :dateTo')):
        if query.get(key):
            where += clause
            params[key] = query[key]
    rows = [bill_response(b) for b in repo.bills(
        conn, tenant, where + ' ORDER BY b."billDate" DESC, b.code DESC', **params)]
    return [r for r in rows if r["outstandingAmount"] > 0] if query.get("outstandingOnly") else rows


# ------------------------------------------------------------------ ageing



def _overdue(due: str, as_of: str) -> int:
    try:
        return (date.fromisoformat(as_of) - date.fromisoformat(due)).days
    except ValueError:
        return 0


def _bucket_of(overdue: int) -> str:
    for limit, name in ((0, "notDue"), (30, "days1To30"), (60, "days31To60"), (90, "days61To90")):
        if overdue <= limit:
            return name
    return "over90"


def _empty_buckets() -> list:
    return [{"bucket": k, "label": label, "billCount": 0, "outstanding": 0}
            for k, label in BUCKETS]


def ageing(conn, tenant: str, query: dict) -> dict:
    as_of = query["asOfDate"] if query.get("asOfDate") is not None else utc_today()
    supplier = query.get("supplierId")
    bills = repo.bills(conn, tenant, ' AND b."supplierId" = :s' if supplier else "",
                   **({"s": supplier} if supplier else {}))
    claimed: dict = {}
    for note in repo.sent_returns(conn, tenant, supplier):
        entry = claimed.setdefault(str(note["supplierId"]), {
            "supplierName": note["supplierName"] or _UNKNOWN, "amount": 0})
        entry["amount"] = round2(entry["amount"] + num(note["totalAmount"])
                                 - num(note["settledAmount"]))
    pending = sorted(({"supplierId": k, "supplierName": v["supplierName"],
                       "claimedAmount": v["amount"]} for k, v in claimed.items()
                      if v["amount"] > 0), key=lambda r: -r["claimedAmount"])
    suppliers: dict = {}
    totals, book = _empty_buckets(), 0.0
    for bill in bills:
        owed = 0 if bill["status"] == "Cancelled" else max(
            0, round2(num(bill["totalAmount"]) - num(bill["paidAmount"])))
        if owed <= 0:
            continue
        overdue = _overdue(_day(bill["dueDate"] or bill["billDate"]), as_of[:10])
        key = str(bill["supplierId"])
        entry = suppliers.setdefault(key, {
            "supplierId": key, "supplierName": bill["supplierName"] or _UNKNOWN,
            "outstanding": 0, "buckets": _empty_buckets(), "oldestOverdueDays": 0})
        entry["outstanding"] = round2(entry["outstanding"] + owed)
        entry["oldestOverdueDays"] = max(entry["oldestOverdueDays"], 0, overdue)
        name = _bucket_of(overdue)
        for target in (entry["buckets"], totals):
            row = next(r for r in target if r["bucket"] == name)
            row["billCount"] += 1
            row["outstanding"] = round2(row["outstanding"] + owed)
        book = round2(book + owed)
    return {
        "asOfDate": as_of, "pendingReturnCredits": pending,
        "pendingReturnTotal": total(pending, "claimedAmount"),
        "pendingReturnNote": "No returns are awaiting credit." if not pending else
        "Shown separately, not subtracted: a return the supplier has not yet credited is money"
        " claimed, not money agreed.",
        "suppliers": sorted(suppliers.values(), key=lambda s: (
            -s["oldestOverdueDays"], -s["outstanding"], locale_key(s["supplierName"]))),
        "totals": totals, "outstanding": book}


# ------------------------------------------------------------------ payment plan

def due_schedule(conn, tenant: str, query: dict) -> dict:
    as_of = query["asOfDate"] if query.get("asOfDate") is not None else utc_today()
    within = query.get("withinDays")
    horizon = max(1, int(30 if within is None else within))
    supplier_id = query.get("supplierId")
    extra = ' AND b.status <> \'Cancelled\' AND b."totalAmount" > b."paidAmount"'
    params = {}
    if supplier_id:
        extra += ' AND b."supplierId" = :s'
        params["s"] = supplier_id
    credit: dict = {}
    for note in repo.sent_returns(conn, tenant, supplier_id):
        owed = round2(num(note["totalAmount"]) - num(note["settledAmount"]))
        if owed > 0:
            key = str(note["supplierId"])
            credit[key] = round2(credit.get(key, 0) + owed)
    buckets: dict = {}
    suppliers: dict = {}
    for bill in repo.bills(conn, tenant, extra, **params):
        owed = round2(num(bill["totalAmount"]) - num(bill["paidAmount"]))
        if owed <= 0:
            continue
        due = _day(bill["dueDate"])
        days = (date.fromisoformat(due) - date.fromisoformat(as_of[:10])).days if due else None
        if days is None:
            key = "undated"
        elif days < 0:
            key = "overdue"
        elif days <= 7:
            key = "due-now"
        else:
            key = "due-soon" if days <= horizon else "later"
        bucket = buckets.setdefault(key, {"count": 0, "amount": 0})
        bucket["count"] += 1
        bucket["amount"] = round2(bucket["amount"] + owed)
        supplier = str(bill["supplierId"])
        entry = suppliers.setdefault(supplier, {
            "supplierId": supplier, "supplierName": bill["supplierName"] or _UNKNOWN,
            "dueWithinHorizon": 0, "overdue": 0, "earliestDueDate": None, "bills": []})
        if key == "overdue":
            entry["overdue"] = round2(entry["overdue"] + owed)
        if key in ("overdue", "due-now", "due-soon"):
            entry["dueWithinHorizon"] = round2(entry["dueWithinHorizon"] + owed)
            entry["bills"].append({
                "billId": str(bill["id"]), "billNo": bill["supplierBillNo"],
                "billDate": _day(bill["billDate"]), "dueDate": due, "outstanding": owed,
                "daysToDue": days})
            if due and (entry["earliestDueDate"] is None or due < entry["earliestDueDate"]):
                entry["earliestDueDate"] = due
    planned = []
    for entry in suppliers.values():
        if entry["dueWithinHorizon"] <= 0:
            continue
        available = credit.get(entry["supplierId"], 0)
        planned.append({**entry, "availableCredit": available,
                        "cashRequired": round2(max(0, entry["dueWithinHorizon"]
                                                   - max(0, available))),
                        "bills": sorted(entry["bills"],
                                        key=lambda b: b["dueDate"] or "9999-12-31")})
    planned.sort(key=lambda e: e["earliestDueDate"] or "9999-12-31")
    totals = {k: total(planned, k) for k in ("dueWithinHorizon", "overdue", "availableCredit",
                                             "cashRequired")}
    labels = {"overdue": "Already overdue", "due-now": "Due within 7 days",
              "due-soon": f"Due within {horizon} days", "later": "Beyond the horizon",
              "undated": "No due date recorded"}
    undated = buckets.get("undated")
    return {
        "asOf": as_of, "horizonDays": horizon,
        "buckets": [{"key": k, "label": label, "billCount": buckets.get(k, {}).get("count", 0),
                     "amount": buckets.get(k, {}).get("amount", 0)}
                    for k, label in labels.items()],
        "suppliers": planned, "totals": totals,
        "note": f"{undated['count']} bill(s) worth ₹{js(undated['amount'])} carry no due date, so"
        " they cannot be planned. Set credit days on the supplier, or a due date on the bill."
        if undated else
        f"₹{js(totals['cashRequired'])} has to leave the bank in the next {horizon} days, after"
        f" setting off ₹{js(totals['availableCredit'])} of debit notes."}


# ------------------------------------------------------------------ statement



def _discount_not_in_cost(subtotal: float, discount: float) -> dict:
    subtotal, discount = max(0, subtotal), max(0, discount)
    amount = round2(min(discount, subtotal))
    return {"amount": amount, "percent": round2(amount / subtotal * 100) if subtotal > 0 else 0}


def statement(conn, tenant: str, supplier_id: str, query: dict) -> dict:
    supplier = require(repo.supplier(conn, tenant, supplier_id), "Supplier not found")
    bills = repo.supplier_bills(conn, tenant, supplier_id)
    payments = repo.supplier_payments(conn, tenant, supplier_id)
    returns = repo.supplier_returns(conn, tenant, supplier_id)
    start, end = query["dateFrom"], query["dateTo"]
    entries: list = []
    opening = 0.0

    def add(day, kind, reference, narration, credit, debit):
        if day <= end:
            entries.append({"date": day, "kind": kind, "reference": reference,
                            "narration": narration, "credit": credit, "debit": debit})

    for bill in bills:
        if bill["status"] == "Cancelled":
            continue
        day, amount = _day(bill["billDate"]), num(bill["totalAmount"])
        if day < start:
            opening = round2(opening + amount)
        else:
            add(day, "Bill", bill["supplierBillNo"], bill["notes"], amount, 0)
    for note in returns:
        day, amount = _day(note["noteDate"]), num(note["totalAmount"])
        if day < start:
            opening -= amount
        else:
            tail = f" — {note['notes']}" if note["notes"] else ""
            add(day, "Debit Note", note["noteNumber"], f"{note['reason']}{tail}", 0, amount)
    for payment in payments:
        day, amount = _day(payment["paymentDate"]), num(payment["amount"])
        if day < start:
            opening = round2(opening - amount)
        else:
            add(day, "Payment", payment["referenceNo"] or payment["code"], payment["notes"], 0,
                amount)
    entries.sort(key=lambda e: (e["date"], KIND_ORDER[e["kind"]], locale_key(e["reference"])))
    balance = round2(opening)
    credits = debits = 0.0
    for entry in entries:
        balance = round2(balance + entry["credit"] - entry["debit"])
        credits = round2(credits + entry["credit"])
        debits = round2(debits + entry["debit"])
        entry["balance"] = balance
    window = sum(_discount_not_in_cost(num(b["subtotal"]), num(b["discountAmount"]))["amount"]
                 for b in bills)
    lost = _discount_not_in_cost(sum(num(b["subtotal"]) for b in bills), window)
    note = "No trade discount was allowed on these bills."
    if lost["amount"] > 0:
        note = (f"₹{js(lost['amount'])} of trade discount ({js(lost['percent'])}% of goods) was"
                " allowed on these bills. A bill has no lines here, so this does not reach the"
                " cost of the batches — stock from this supplier is valued that much above what"
                " was paid. Scheme quantity is handled: free goods already lower the batch rate.")
    return {"supplierId": supplier_id, "supplierName": supplier["name"],
            "period": {"from": start, "to": end}, "openingBalance": opening,
            "discountNotInCost": {**lost, "note": note}, "rows": entries,
            "closingBalance": balance, "totalCredit": credits, "totalDebit": debits}


# ------------------------------------------------------------------ rate variance

def rate_variance(conn, tenant: str) -> dict:
    found = repo.rate_variance(conn, tenant)
    groups: dict = {}
    for r in found:
        last = r["lastPurchasedOn"]
        groups.setdefault(str(r["medicineId"]), []).append({
            "supplierId": str(r["supplierId"]), "supplierName": r["supplierName"],
            "medicineId": str(r["medicineId"]), "medicineName": r["medicineName"],
            "purchaseUnitLabel": r["purchaseUnitLabel"],
            "salesUnitLabel": r["salesUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, num(r["unitsPerPurchaseUnit"]) or 1),
            "lastRate": num(r["lastRate"]),
            # A raw date column reads as local midnight.
            "lastPurchasedOn": clock.iso(datetime(last.year, last.month, last.day))
            if last else None,
            "quantityPurchased": num(r["quantityPurchased"])})
    rows = []
    for group in groups.values():
        if len(group) < 2:
            continue
        ordered = sorted(group, key=lambda r: r["lastRate"])
        best, worst = ordered[0], ordered[-1]
        spread = round2(worst["lastRate"] - best["lastRate"])
        if spread <= 0:
            continue
        rows.append({
            "medicineId": best["medicineId"], "medicineName": best["medicineName"],
            "purchaseUnitLabel": next((r["purchaseUnitLabel"] for r in group
                                       if r["purchaseUnitLabel"]), None),
            "salesUnitLabel": next((r["salesUnitLabel"] for r in group
                                    if r["salesUnitLabel"]), None),
            "unitsPerPurchaseUnit": group[0]["unitsPerPurchaseUnit"],
            "bestRate": best["lastRate"], "bestSupplierName": best["supplierName"],
            "worstRate": worst["lastRate"], "worstSupplierName": worst["supplierName"],
            "spread": spread,
            "spreadPercent": round2(spread / best["lastRate"] * 100) if best["lastRate"] > 0 else 0,
            "suppliers": ordered})
    rows.sort(key=lambda r: -r["spreadPercent"])
    return {"rows": rows}


# ------------------------------------------------------------------ delivered, never billed

def _state_code(value) -> str | None:
    digits = re.sub(r"\D", "", str(value or ""))
    return digits[:2] if len(digits) >= 2 else None


def _gstin_state(gstin) -> str | None:
    value = str(gstin or "").strip()
    return value[:2] if re.match(r"\d\d", value) else None


def _tax(lines: list, inter_state: bool) -> dict:
    taxable = cgst = sgst = igst = 0.0
    for amount, rate in lines:
        amount, rate = max(0, amount), max(0, rate)
        taxable += amount
        if inter_state:
            igst += round2(amount * rate / 100)
        else:
            half = round2(amount * rate / 100 / 2)
            cgst += half
            sgst += half
    return {"taxableValue": round2(taxable), "cgst": round2(cgst), "sgst": round2(sgst),
            "igst": round2(igst)}


def _clinic_state(conn, tenant: str):
    profile = repo.clinic_gst_profile(conn, tenant)
    if not profile:
        return None
    return profile["stateCode"] if profile["stateCode"] is not None \
        else _gstin_state(profile["gstin"])


def unbilled_receipts(conn, tenant: str) -> dict:
    receipts = repo.receipts(conn, tenant)
    billed = {(str(b["supplierId"]), (b["supplierBillNo"] or "").strip().lower())
              for b in repo.bills(conn, tenant) if b["status"] != "Cancelled"}
    mine = _state_code(_clinic_state(conn, tenant))

    def inter(gstin) -> bool:
        theirs = _state_code(_gstin_state(gstin))
        return bool(theirs and mine and theirs != mine)

    order_ids = list({str(r["purchaseOrderId"]) for r in receipts if r["purchaseOrderId"]})
    rates = {}
    if order_ids:
        for line in repo.order_items_of(conn, order_ids):
            rates[(line["purchaseOrderId"], line["medicineId"])] = num(line["gstPercent"])
    rows, with_receipts = [], set()
    for receipt in receipts:
        order = receipt["purchaseOrderId"]
        if order:
            with_receipts.add(order)
        invoice = (receipt["supplierInvoiceNo"] or "").strip()
        if (str(receipt["supplierId"]), (invoice or receipt["code"]).lower()) in billed:
            continue
        items = repo.receipt_items(conn, receipt["id"])
        tax = _tax([(num(i["amount"]), rates.get((order, i["medicineId"]), num(i["gstPercent"])))
                    for i in items], inter(receipt["supplierGstin"]))
        rows.append({
            "source": "receipt", "id": str(receipt["id"]), "code": receipt["code"],
            "receivedOn": _day(receipt["receiptDate"]), "supplierId": str(receipt["supplierId"]),
            "supplierName": receipt["supplierName"] or _UNKNOWN,
            "supplierInvoiceNo": receipt["supplierInvoiceNo"],
            "value": round2(num(receipt["totalValue"])), "cgst": tax["cgst"], "sgst": tax["sgst"],
            "igst": tax["igst"]})
    orders = repo.received_orders(conn, tenant)
    for order in orders:
        if order["id"] in with_receipts:
            continue
        items = repo.order_items(conn, order["id"])
        tax = _tax([(round2(num(i["unitPrice"]) * num(i["receivedQty"])), num(i["gstPercent"]))
                    for i in items], inter(order["supplierGstin"]))
        rows.append({
            "source": "purchase-order", "id": str(order["id"]), "code": order["code"],
            "receivedOn": _day(order["receivedDate"] or order["orderDate"]),
            "supplierId": str(order["supplierId"]),
            "supplierName": order["supplierName"] or _UNKNOWN, "supplierInvoiceNo": None,
            "value": tax["taxableValue"], "cgst": tax["cgst"], "sgst": tax["sgst"],
            "igst": tax["igst"]})
    rows.sort(key=lambda r: r["receivedOn"], reverse=True)
    note = "Every delivery taken in has a supplier bill against it."
    if rows:
        word = "delivery" if len(rows) == 1 else "deliveries"
        note = (f"{len(rows)} {word} have been taken into stock with no supplier bill against them,"
                " so they are missing from the ageing, the statement and the payment plan. Enter"
                " each bill from the supplier's own invoice. The values here are an indication"
                " only, and they are not even on one basis: a receipt carries the goods value"
                " alone, while an order total includes the tax that was estimated on it.")
    return {"rows": rows, "totalValue": total(rows, "value"), "note": note}
