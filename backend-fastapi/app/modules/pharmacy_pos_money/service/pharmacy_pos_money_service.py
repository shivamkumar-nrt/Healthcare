"""recordCreditNoteRefund, createSupplierBill, createSupplierPayment and the cash closure."""

import re
from datetime import date, datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_auto_post as post
from app.core import pharmacy_day_end as day_end
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso, to_number
from app.core.pharmacy_common import entity, journal, next_code, num
from app.core.pharmacy_core2 import js
from app.core.pharmacy_pos_shared import wallet_entry, write_branch
from app.core.pharmacy_values import round2
from app.modules.pharmacy_pos_money.repository import pharmacy_pos_money_repository as repo
from app.modules.pharmacy_pos_money.entity.pharmacy_pos_money_entity import (ADJUST_AGAINST_DUE, BILL_PARTS, DENOMINATIONS,
                                                   STAMPS, TOLERANCE)


def _stamps(row: dict) -> dict:
    shown = entity(row)
    return {k: shown[k] for k in STAMPS}


# ------------------------------------------------------------------ credit-note refund

def refund(conn: Connection, request: Request, user: User, note_id: str, body: dict) -> dict:
    note = repo.find_credit_note_locked(conn, user.tenant_id, note_id)
    if not note:
        raise not_found("Credit note not found")
    if note["branchId"]:
        assert_branch_allowed(conn, user, str(note["branchId"]))
    already = float(note["refundedAmount"] or 0)
    outstanding = round2(float(note["totalAmount"] or 0) - already
                         - float(note["adjustedAgainstDueAmount"] or 0))
    if outstanding <= 0:
        raise bad_request(f"{note['noteNumber']} is already fully refunded.")
    amount = round2(body["amount"])
    if amount <= 0:
        raise bad_request("A refund must be for something.")
    if amount > outstanding:
        raise bad_request(f"Cannot refund {js(amount)} against {note['noteNumber']}; only"
                          f" {js(outstanding)} is outstanding.")
    method = ((body.get("refundMethod") or "").strip()
              or str(note["refundMethod"] or "").strip() or None)
    if not method or method == ADJUST_AGAINST_DUE:
        raise bad_request("Say how this refund was paid back (Cash, UPI, Card or Wallet):"
                          f' "{ADJUST_AGAINST_DUE}" only applies when the return is raised.')
    total = round2(already + amount)
    changes = {"refundedAmount": total}
    extra = (body.get("notes") or "").strip()
    if extra:
        changes["notes"] = "\n".join(p for p in (note["notes"], extra) if p)
    repo.update_credit_note(conn, note, changes)
    today = day_end.today()
    repo.insert_refund(conn, {
        "tenantId": user.tenant_id, "creditNoteId": note["id"], "amount": amount,
        "method": method, "refundedOn": today, "createdByUserId": user.id})
    if method.strip().lower() == "wallet":
        if not note["patientId"]:
            raise bad_request("Only a registered patient has a wallet. Refund a walk-in in cash,"
                              " card or UPI.")
        wallet_entry(conn, user, note["patientId"], amount, "refund", note["noteNumber"],
                     f"Return {note['noteNumber']} credited to the patient's advance.")
    post.credit_note(conn, user.tenant_id, note["id"], user.id, today, method)
    saved = {**entity(note), "refundedAmount": num(total)}
    journal(conn, request, user, "UPDATE", "pharmacy_credit_note", note["id"], None, saved)
    return saved


# ------------------------------------------------------------------ supplier bills

def _supplier(conn: Connection, tenant: str, supplier_id) -> dict:
    supplier = repo.find_supplier(conn, tenant, supplier_id)
    if not supplier or not supplier["isActive"]:
        raise bad_request("Supplier does not exist in tenant scope.")
    return supplier


def _due_date(bill_date: str, credit_days) -> str | None:
    found = re.match(r"(\d{4})-(\d{2})-(\d{2})", bill_date or "", re.ASCII)
    if not found:
        return None
    start = date(int(found[1]), int(found[2]), 1)
    return (start + timedelta(days=int(found[3]) - 1 + max(0, int(credit_days or 0)))).isoformat()


def present_bill(bill: dict, supplier_name, updated_at) -> dict:
    total, paid = float(bill["totalAmount"] or 0), float(bill["paidAmount"] or 0)
    money = ("subtotal", "discountAmount", "taxableValue", *BILL_PARTS, "roundOffAmount",
             "totalAmount", "paidAmount")
    return {
        **{k: bill[k] for k in ("id", "code", "supplierId")}, "supplierName": supplier_name,
        "supplierBillNo": bill["supplierBillNo"], "billDate": bill["billDate"],
        "dueDate": bill["dueDate"], "purchaseOrderId": bill["purchaseOrderId"],
        **{k: num(bill[k]) for k in money},
        "outstandingAmount": 0 if bill["status"] == "Cancelled"
        else num(max(0, round2(total - paid))),
        "status": bill["status"], "notes": bill["notes"], "updatedAt": updated_at}


def create_bill(conn: Connection, request: Request, user: User, dto: dict, *,
                opening: bool = False, **branch) -> dict:
    """createSupplierBillWithin; `branch_id` passed by the caller overrides the writer's."""
    tenant = user.tenant_id
    supplier = _supplier(conn, tenant, dto["supplierId"])
    number = dto["supplierBillNo"].strip()
    if repo.bill_number_taken(conn, tenant, dto["supplierId"], number):
        raise bad_request(f"This supplier has already been recorded with bill number {number}.")
    if dto.get("dueDate") and dto["dueDate"] < dto["billDate"]:
        raise bad_request("A bill cannot fall due before it was raised.")
    due = dto.get("dueDate")
    if due is None and supplier["creditDays"] is not None:
        due = _due_date(dto["billDate"], supplier["creditDays"])
    subtotal = round2(dto.get("subtotal"))
    discount = round2(dto.get("discountAmount"))
    taxable = round2(subtotal - discount)
    if taxable < 0:
        raise bad_request("Discount cannot exceed the value of the goods.")
    parts = {k: round2(dto.get(k)) for k in BILL_PARTS}
    round_off = round2(dto.get("roundOffAmount"))
    total = round2(taxable + sum(parts.values()) + round_off)
    if total <= 0:
        raise bad_request("A bill must be worth something.")
    values = {
        "tenantId": tenant, "branchId": branch["branch_id"] if "branch_id" in branch
        else write_branch(conn, user, request),
        "code": next_code(conn, tenant, "SBL"), "supplierId": dto["supplierId"],
        "supplierBillNo": number, "billDate": dto["billDate"], "dueDate": due,
        "purchaseOrderId": dto.get("purchaseOrderId"), "subtotal": subtotal,
        "discountAmount": discount, "taxableValue": taxable, **parts,
        "roundOffAmount": round_off, "totalAmount": total, "paidAmount": 0, "status": "Unpaid",
        "notes": (dto.get("notes") or "").strip() or None, "createdBy": user.id}
    row = repo.insert_bill(conn, values)
    post.supplier_bill(conn, tenant, row["id"], user.id, opening)
    # TypeORM reloads the columns that have a default; the rest stay as they were given.
    defaulted = ("subtotal", "discountAmount", "taxableValue", *BILL_PARTS, "roundOffAmount",
                 "totalAmount", "paidAmount")
    saved = {**values, **{k: entity(row)[k] for k in defaulted}, **_stamps(row)}
    journal(conn, request, user, "CREATE", "pharmacy_supplier_bill", row["id"], None, saved)
    return present_bill(saved, None, saved["updatedAt"])


# ------------------------------------------------------------------ supplier payments

def _outstanding(bill: dict) -> float:
    return max(0, round2(float(bill["totalAmount"] or 0) - float(bill["paidAmount"] or 0)))


def _resync_bill(conn: Connection, tenant: str, bill_id) -> None:
    bill = repo.find_bill_locked(conn, tenant, bill_id)
    if not bill:
        return
    rows = repo.bill_allocations(conn, tenant, bill_id)
    paid = round2(sum(float(r["amount"] or 0) for r in rows))
    changes = {"paidAmount": paid}
    if str(bill["status"]) != "Cancelled":
        changes["status"] = ("Unpaid" if paid <= 0 else
                             "Paid" if paid >= float(bill["totalAmount"] or 0)
                             else "Partially Paid")
    repo.update_bill(conn, bill, changes)


def create_payment(conn: Connection, request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    _supplier(conn, tenant, dto["supplierId"])
    amount = round2(dto["amount"])
    wanted = dto.get("debitNotes") or []
    if amount < 0 or (amount == 0 and not wanted):
        raise bad_request("A payment must be for something.")
    bills = repo.supplier_bills_locked(conn, tenant, dto["supplierId"])
    payable = {str(b["id"]): b for b in bills if str(b["status"]) != "Cancelled"}

    credits = []
    for line in wanted:
        note = repo.find_purchase_return_locked(conn, tenant, line["purchaseReturnId"])
        if not note:
            raise not_found("A debit note in this payment does not exist.")
        if str(note["supplierId"]) != str(dto["supplierId"]).lower():
            raise bad_request(f"Debit note {note['noteNumber']} belongs to a different supplier.")
        left = round2(float(note["totalAmount"] or 0) - float(note["settledAmount"] or 0))
        applied = round2(line["amount"])
        if applied <= 0:
            raise bad_request(f"The amount applied from {note['noteNumber']} must be positive.")
        if applied > left:
            raise bad_request(f"Cannot apply {js(applied)} from {note['noteNumber']}; only"
                              f" {js(left)} is still outstanding on it.")
        if any(c[0]["id"] == note["id"] for c in credits):
            raise bad_request(f"{note['noteNumber']} appears twice in this payment.")
        if str(note["status"]) == "Cancelled":
            raise bad_request(f"{note['noteNumber']} is cancelled and cannot settle a bill.")
        credits.append((note, applied))

    credit = round2(sum(c[1] for c in credits))
    settleable = round2(amount + credit)
    if settleable <= 0:
        raise bad_request("A payment has to settle something — cash, a debit note, or both.")

    if dto.get("allocations"):
        running, allocations = 0, []
        for line in dto["allocations"]:
            bill = payable.get(str(line["billId"]))
            if not bill:
                raise bad_request("A bill in this allocation does not belong to this supplier.")
            left = _outstanding(bill)
            applied = round2(line["amount"])
            if applied <= 0:
                raise bad_request(f"Allocation to {bill['supplierBillNo']} must be positive.")
            if applied > left:
                raise bad_request(f"Cannot allocate {js(applied)} to {bill['supplierBillNo']};"
                                  f" only {js(left)} is outstanding.")
            running = round2(running + applied)
            allocations.append({"billId": line["billId"], "amount": applied})
        if running > settleable:
            raise bad_request(
                f"Allocations exceed the payment: {js(amount)} paid plus {js(credit)} in debit"
                f" notes settles {js(settleable)}." if credit > 0
                else "Allocations exceed the value of the payment.")
        unallocated = round2(settleable - running)
    else:
        remaining, allocations = settleable, []
        open_bills = sorted(
            (b for b in payable.values() if _outstanding(b) > 0),
            key=lambda b: (str(b["dueDate"] or b["billDate"]), str(b["billDate"]), b["code"] or "",
                           b["supplierBillNo"]))
        for bill in open_bills:
            if remaining <= 0:
                break
            applied = round2(min(remaining, _outstanding(bill)))
            if applied <= 0:
                continue
            allocations.append({"billId": str(bill["id"]), "amount": applied})
            remaining = round2(remaining - applied)
        unallocated = remaining

    allocated = round2(settleable - unallocated)
    values = {
        "tenantId": tenant, "branchId": write_branch(conn, user, request),
        "code": next_code(conn, tenant, "SPY"), "supplierId": dto["supplierId"],
        "paymentDate": dto["paymentDate"], "method": dto["method"],
        "referenceNo": (dto.get("referenceNo") or "").strip() or None, "amount": amount,
        "creditApplied": credit, "allocatedAmount": allocated,
        "notes": (dto.get("notes") or "").strip() or None, "createdBy": user.id}
    row = repo.insert_payment(conn, values)
    for line in allocations:
        repo.insert_allocation(conn, {
            "tenantId": tenant, "paymentId": row["id"], "billId": line["billId"],
            "amount": line["amount"]})
        _resync_bill(conn, tenant, line["billId"])
    for note, applied in credits:
        repo.insert_payment_credit(conn, {
            "tenantId": tenant, "paymentId": row["id"], "purchaseReturnId": note["id"],
            "amount": applied})
        settled = round2(float(note["settledAmount"] or 0) + applied)
        repo.update_purchase_return(conn, note, {
            "settledAmount": settled,
            "status": "Settled" if settled >= float(note["totalAmount"] or 0) else "Sent"})
    post.supplier_payment(conn, tenant, row["id"], user.id)
    saved = {**values, "amount": num(amount),
             **{k: entity(row)[k] for k in ("creditApplied", "allocatedAmount")}, **_stamps(row)}
    journal(conn, request, user, "CREATE", "pharmacy_supplier_payment", row["id"], None, saved)
    numbers = {k: b["supplierBillNo"] for k, b in payable.items()}
    return {
        **{k: saved[k] for k in ("id", "code", "supplierId", "paymentDate", "method",
                                 "referenceNo", "amount")},
        "creditApplied": num(credit), "allocatedAmount": num(allocated),
        "unallocatedAmount": num(unallocated),
        "allocations": [{"billId": x["billId"], "billNo": numbers.get(str(x["billId"]), ""),
                         "amount": num(x["amount"])} for x in allocations],
        "notes": saved["notes"]}


# ------------------------------------------------------------------ cash closure

def _closure(row: dict | None) -> dict | None:
    if row is None:
        return None
    out = entity(row)
    out["closedAt"] = local_iso(row["closedAt"])
    out["reopenedAt"] = local_iso(row["reopenedAt"])
    return out


def preview(conn: Connection, tenant: str, query: dict) -> dict:
    business = (query.get("date") or "").strip() or day_end.today()
    settlement = day_end.settlement(conn, tenant, business, query.get("branchId"),
                                    query.get("pharmacyId"))
    cash = settlement["methods"][0]
    collected, refunded = round2(cash["collected"]), round2(cash["refunded"])
    before = (date.fromisoformat(business[:10]) - timedelta(days=1)).isoformat()
    previous = repo.closure_on(conn, tenant, query, before)
    carried = round2(max(0, float(previous["countedCash"] or 0))) if previous else None
    existing = repo.closure_on(conn, tenant, query, business)
    banked = round2(query.get("cashBanked"))
    entered = round2(query["openingFloat"]) \
        if carried is None and query.get("openingFloat") is not None else None
    opening = carried if carried is not None else entered if entered is not None else 0
    expected = round2(opening + collected - refunded - banked)
    if existing:
        closed = post.utc_day(existing["closedAt"])
        variance = existing["varianceAmount"]
        said = "balanced drawer" if float(variance) == 0 else f"variance of ₹{variance}"
        note = f"{business} was closed at {closed} with a {said}."
    elif carried is None:
        note = ("No closure exists for the previous day, so the opening float entered here is"
                f" used: ₹{js(opening)}." if entered is not None else
                "No closure exists for the previous day, so the opening float is being taken as"
                " nothing. Enter the change that was actually in the drawer.")
    else:
        note = f"Opening float carried from the previous closure: ₹{js(opening)}."
    return {
        "businessDate": business, "openingFloat": num(opening),
        "openingFloatIsAssumed": carried is None and entered is None,
        "openingFloatEntered": entered is not None, "cashCollected": num(collected),
        "cashRefunded": num(refunded), "cashBanked": num(banked), "expectedCash": num(expected),
        "varianceTolerance": TOLERANCE, "existing": _closure(existing), "note": note}


def _counted(denominations: dict) -> float:
    total = 0
    for value in DENOMINATIONS:
        given = denominations.get(str(value))
        pieces = to_number(0 if given is None else given)
        total += max(0, int(pieces)) * value if pieces == pieces else 0
    return round2(total)


def close_day(conn: Connection, request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    dto = {**dto, "branchId": write_branch(conn, user, request, dto.get("branchId"),
                                           dto.get("pharmacyId"))}
    business = (dto.get("date") or "").strip() or day_end.today()
    if repo.closure_on(conn, tenant, dto, business):
        raise bad_request(f"{business} has already been closed. Reopen it if the count was wrong"
                          " — recounting silently is how a shortfall disappears.")
    figures = preview(conn, tenant, {
        "date": business, **{k: dto.get(k) for k in ("branchId", "pharmacyId", "cashBanked",
                                                     "openingFloat")}})
    stated = dto.get("openingFloat")
    if stated is not None and not figures["openingFloatEntered"] \
            and round2(stated) != figures["openingFloat"]:
        raise bad_request("The opening float is carried from the previous day's closure"
                          f" (₹{js(figures['openingFloat'])}) and cannot be restated. Reopen"
                          " that day if its count was wrong.")
    denominations = dto.get("denominations")
    counted = _counted(denominations) if denominations is not None \
        else round2(dto.get("countedCash"))
    if counted < 0:
        raise bad_request("A drawer cannot hold less than nothing.")
    variance = round2(counted - figures["expectedCash"])
    reason = (dto.get("varianceReason") or "").strip()
    if abs(variance) > TOLERANCE and not reason:
        side = "balanced" if variance == 0 else "over" if variance > 0 else "short"
        raise bad_request(f"The drawer is {side} by ₹{js(abs(variance))}. Record what"
                          " happened — a register of unexplained differences is worse"
                          " evidence than no register.")
    values = {
        "tenantId": tenant, "branchId": dto["branchId"], "pharmacyId": dto.get("pharmacyId"),
        "businessDate": business, "openingFloat": figures["openingFloat"],
        **{k: figures[k] for k in ("cashCollected", "cashRefunded", "cashBanked",
                                   "expectedCash")},
        "countedCash": num(counted), "varianceAmount": num(variance),
        "denominations": denominations, "varianceReason": reason or None,
        "closedByUserId": user.id, "closedAt": datetime.now(),
        "notes": (dto.get("notes") or "").strip() or None}
    row = repo.insert_closure(conn, values)
    saved = {**_closure(row), "businessDate": business}
    journal(conn, request, user, "CREATE", "pharmacy_cash_closure", row["id"], None, saved)
    post.cash_closure(conn, tenant, row["id"], user.id)
    return saved


def reopen(conn: Connection, request: Request, user: User, closure_id: str, reason: str) -> dict:
    if not (reason or "").strip():
        raise bad_request("Say why the day is being reopened.")
    row = repo.find_closure_locked(conn, user.tenant_id, closure_id)
    if not row:
        raise not_found("Cash closure not found")
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    before = _closure(row)
    repo.update_closure(conn, row, {
        "reopenedAt": datetime.now(), "reopenedByUserId": user.id, "reopenReason": reason.strip()})
    saved = _closure(row)
    journal(conn, request, user, "UPDATE", "pharmacy_cash_closure", row["id"], before, saved)
    repo.delete_closure(conn, user.tenant_id, row["id"])
    post.cash_closure(conn, user.tenant_id, row["id"], user.id)
    return saved


def closures(conn: Connection, tenant: str, query: dict) -> dict:
    found = repo.list_closures(conn, tenant, query)
    rows = [{**_closure(r), "reopened": bool(r["reopenedAt"]) or bool(r["deletedAt"])}
            for r in found]
    standing = [r for r in rows if not r["reopened"]]
    short = sum(1 for r in standing if float(r["varianceAmount"]) < 0)
    over = sum(1 for r in standing if float(r["varianceAmount"]) > 0)
    net = round2(sum(float(r["varianceAmount"] or 0) for r in standing))
    extra = len(rows) - len(standing)
    if not standing:
        note = "No day has been closed in this period."
    else:
        note = (f"{len(standing)} day(s) closed — {short} short, {over} over, netting"
                f" ₹{js(net)}. The count of days matters more than the net: offsetting"
                " differences hide each other.")
        if extra:
            note += f" {extra} earlier count(s) were reopened and are listed but not totalled."
    return {"rows": rows, "totals": {"shortDays": short, "overDays": over,
                                     "netVariance": num(net), "reopenedCount": extra},
            "note": note}
