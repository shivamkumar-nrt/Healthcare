"""TenantPharmacyService.adjustPosSale (service layer): editing a bill in place (Marg's "modify bill")."""

import math
import re
from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_allocate as allocate
from app.core import pharmacy_auto_post as books
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_rules as rules
from app.core import pharmacy_pos_view as view
from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.pharmacy_common import (
    assert_record_branch,
    entity,
    find,
    journal,
    update,
)
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import num, round2, utc_today
from app.modules.pharmacy_pos_billing.service import pharmacy_pos_billing_service as billing
from app.modules.pharmacy_pos_edit.repository import pharmacy_pos_edit_repository as repo
from app.modules.pharmacy_pos_edit.entity.pharmacy_pos_edit_entity import REFUND_METHODS
from app.modules.pharmacy_pos_desk.service.pharmacy_pos_desk_service import customer_name


def _numbers(row: dict, keys) -> dict:
    """The saved entity keeps the JS numbers it was given, not the decimal strings of a reload."""
    return {k: (float(v) if k in keys and isinstance(v, str) and re.fullmatch(r"-?\d+\.\d+", v)
                else v) for k, v in row.items()}


def js(value) -> str:
    return rules.js_num(value)


def qty_of(value) -> int:
    return int(num(value))


def plan_line_reuse(original: list, requested: list) -> dict:
    """planLineReuse: which medicines the edit leaves alone."""
    by_medicine: dict = {}
    for row in original:
        by_medicine.setdefault(str(row["medicineId"]), []).append(row)
    lines: dict = {}
    for index, line in enumerate(requested):
        lines.setdefault(str(line["medicineId"]).lower(), []).append(index)
    reused: dict = {}
    touched: list = []
    for medicine in list(dict.fromkeys([*by_medicine, *lines])):
        rows, indexes = by_medicine.get(medicine, []), lines.get(medicine, [])
        if not rows or not indexes:
            touched.append(medicine)
            continue
        sold = sum(qty_of(r["qty"]) for r in rows)
        only = requested[indexes[0]] if len(indexes) == 1 else None
        if only and not only.get("batchId") and qty_of(only["qty"]) == sold:
            reused[indexes[0]] = list(rows)
            continue
        if len(indexes) == len(rows):
            unmatched, matched = list(rows), {}
            for index in indexes:
                line = requested[index]
                at = next((n for n, row in enumerate(unmatched)
                           if line.get("batchId") and str(row["batchId"]) == str(line["batchId"])
                           and qty_of(row["qty"]) == qty_of(line["qty"])), None)
                if at is None:
                    break
                matched[index] = [unmatched.pop(at)]
            if len(matched) == len(indexes) and not unmatched:
                reused.update(matched)
                continue
        touched.append(medicine)
    return {"reused": reused, "touched": touched}


def edit_settlement(already_paid, wallet, new_total, body: dict, method: str) -> dict:
    """resolveEditSettlement."""
    paid_before, wallet, total = round2(already_paid), round2(wallet), round2(new_total)
    if total < wallet:
        raise bad_request(f"The corrected bill (₹{js(total)}) is less than the ₹{js(wallet)}"
                          " settled from the patient's advance. Raise a return instead.")
    payments = [p for p in (body.get("payments") or []) if num(p.get("amount")) != 0]
    collect_all = bool(body.get("collectMethod")) and total > paid_before
    if collect_all and payments:
        raise bad_request("Send either a collection method or split payments with an edit, not"
                          " both.")
    handed = round2(sum(num(p.get("amount")) for p in payments))
    floor = round2(min(paid_before, total))
    asked = body.get("paidAmount")
    target = round2(total if collect_all else float(asked) if asked is not None
                    else paid_before + handed if payments else floor)
    if not math.isfinite(target) or target > total:
        raise bad_request(f"Paid amount cannot exceed the corrected total of ₹{js(total)}.")
    if target < floor:
        raise bad_request(f"₹{js(paid_before)} has already been paid on this bill, so at least"
                          f" ₹{js(floor)} must stay recorded as paid.")
    collected = round2(max(0, target - paid_before))
    refunded = round2(max(0, paid_before - total))
    collection: list = []
    if collect_all:
        collection = [{"method": body["collectMethod"], "amount": collected,
                       "referenceNo": (body.get("collectReferenceNo") or "").strip() or None}]
    elif payments:
        if handed != collected:
            raise bad_request(
                f"Payments add up to ₹{js(handed)}, but ₹{js(collected)} is being collected on"
                " this edit." if collected > 0 else
                "Nothing is being collected on this edit, so no payments should be sent with it.")
        collection = [{"method": p["method"], "amount": round2(num(p["amount"])),
                       "referenceNo": p.get("referenceNo")} for p in payments]
    elif collected > 0:
        collection = [{"method": method, "amount": collected, "referenceNo": None}]
    refund = None
    if refunded > 0:
        how = body.get("refundMethod")
        if how not in REFUND_METHODS:
            raise bad_request(f"The corrected bill is ₹{js(refunded)} less than what was paid."
                              " Choose how that is refunded: Cash, Card or UPI.")
        refund = {"method": how, "amount": -refunded, "referenceNo": None}
    due = round2(max(0, total - target))
    return {"paid": target, "due": due,
            "status": "Paid" if due <= 0 else "Partial" if target > 0 else "Pending",
            "collected": collected, "refunded": refunded, "collection": collection,
            "refund": refund}


def reversal(rows: list, qty: float, medicine: dict) -> dict:
    """allocateReturnToOriginalBatches."""
    allocations, remaining = [], max(0, int(qty))
    for line in reversed(rows):
        if remaining <= 0:
            break
        take = min(remaining, num(line["qty"]))
        if take <= 0:
            continue
        allocations.append({"batchId": line["batchId"] or "", "qty": take})
        remaining -= take
    if any(not a["batchId"] for a in allocations):
        raise bad_request(f"Original sale line for {medicine['name']} has no batch recorded and"
                          " cannot be returned. Post a manual stock adjustment against the"
                          " correct batch instead.")
    if remaining > 0:
        raise bad_request(f"Return quantity for {medicine['name']} exceeds what the original"
                          " sale dispensed.")
    return {"allocations": allocations, "overrideReason": None, "overrideNote": None}


def _move(conn: Connection, user: User, medicine: dict, allocation: dict, direction: int,
          reference: dict) -> None:
    """applyPosStockDelta for a bill edit."""
    giving_back = direction < 0
    for line in allocation["allocations"]:
        stock.apply_batch_delta(conn, user, medicine, line["batchId"], line["qty"] * direction, {
            "type": "Returned" if giving_back else (
                "Dispensed" if reference["referenceType"] == "Prescription" else "Stock Out"),
            "referenceType": reference["referenceType"], "referenceId": reference["referenceId"],
            "referenceCode": reference["referenceCode"],
            "reason": "Returned into stock from POS adjustment" if giving_back
            else ("Dispensed against OPD prescription"
                  if reference["referenceType"] == "Prescription" else "Completed POS sale"),
            "notes": reference["notes"], "location": reference["location"],
            "fefoOverrideReason": allocation["overrideReason"],
            "fefoOverrideNote": allocation["overrideNote"]})


def adjust_sale(conn: Connection, request: Request, user: User, sale_id: str, body: dict,
                may_edit_paid: bool) -> None:
    tenant = user.tenant_id
    sale = find(conn, "pharmacy_pos_sales", tenant, sale_id, lock=True)
    if not sale:
        raise not_found("POS sale not found.")
    assert_record_branch(conn, user, sale["branchId"])
    original = repo.sale_items(conn, sale["id"])
    old_tenders = repo.sale_tenders(conn, tenant, sale["id"])
    previous = {**entity(sale), "items": [entity(i) for i in original],
                "tenders": [entity(t) for t in old_tenders]}
    before = dict(sale)
    if sale["kind"] != "Sale":
        raise bad_request("Only a sale can be edited, not a correction record.")
    if sale["cancelledAt"]:
        raise bad_request("A cancelled bill cannot be edited.")
    expected = body.get("expectedEditCount")
    if expected is not None and expected != num(sale["editCount"]):
        raise ApiError(409, "This bill was changed on another screen after you opened it."
                            " Reload it and make your change again.")
    today = utc_today()
    if sale["invoiceDate"]:
        invoice_date = str(sale["invoiceDate"])[:10]
    else:
        invoice_date = sale["createdAt"].astimezone(timezone.utc).date().isoformat()
    if invoice_date[:7] != today[:7]:
        raise bad_request("Bills from an earlier GST month cannot be edited — raise a return"
                          " instead.")
    if repo.has_corrections(conn, tenant, sale["id"]):
        raise bad_request("This bill already has corrections recorded against it — raise a"
                          " return instead.")
    if repo.has_credit_notes(conn, tenant, sale["id"]):
        raise bad_request("This bill has returns — raise a return instead.")
    items = body["items"]
    if any(i["packageEntitlementId"] for i in original) \
            or any(i.get("packageEntitlementId") for i in items):
        raise bad_request("Lines drawn from a treatment package cannot be edited — raise a"
                          " return instead.")

    def changed(key):
        return key in body and (body[key] or None) != (
            str(sale[key]) if sale[key] else None)

    if changed("branchId") or changed("pharmacyId"):
        raise bad_request("A bill cannot be moved to another branch or counter.")
    if body["customerType"] != sale["customerType"] or (
            sale["customerType"] == "patient" and changed("patientId")):
        raise bad_request(
            "The patient on a bill cannot be changed — raise a return and bill the right"
            " patient." if sale["customerType"] == "patient" else
            "A walk-in bill cannot be turned into a patient bill — raise a return and bill the"
            " patient.")
    if changed("consultationId") or changed("prescriptionId"):
        raise bad_request("The prescription a bill was dispensed against cannot be changed.")
    if sale["consultationId"]:
        def totals_of(lines):
            out: dict = {}
            for line in lines:
                key = str(line["medicineId"]).lower()
                out[key] = out.get(key, 0) + qty_of(line["qty"])
            return out
        sold, asked = totals_of(original), totals_of(items)
        if any(sold.get(k, 0) != asked.get(k, 0) for k in {*sold, *asked}):
            raise bad_request("Quantities on a bill dispensed against a prescription cannot be"
                              " changed here — raise a return instead.")
    settings = pos_settings(conn, tenant)
    reason = (body.get("reason") or "").strip() or None
    if settings["requireAdjustmentReason"] is not False and not reason:
        raise bad_request("Say why the bill is being edited.")
    if sale["paymentStatus"] == "Paid" and not may_edit_paid:
        raise forbidden("Editing a paid bill needs refund permission. Ask a manager, or raise a"
                        " return instead.")
    view.assert_pos_context(conn, request, user, {
        **body, "branchId": sale["branchId"], "pharmacyId": sale["pharmacyId"],
        "customerType": sale["customerType"], "patientId": sale["patientId"],
        "consultationId": sale["consultationId"], "prescriptionId": sale["prescriptionId"]})

    plan = plan_line_reuse(original, items)
    touched = set(plan["touched"])
    changed_lines = [i for i in items if str(i["medicineId"]).lower() in touched]
    catalogue = dict(price.medicines(conn, tenant, changed_lines)) if changed_lines else {}
    other = list(dict.fromkeys(
        k for k in [*(str(i["medicineId"]) for i in original),
                    *(str(i["medicineId"]).lower() for i in items)] if k not in catalogue))
    if other:
        found = repo.medicines_by_ids(conn, tenant, other)
        if len(found) != len(other):
            raise bad_request("A medicine on this bill no longer exists for this clinic.")
        for row in found:
            catalogue[str(row["id"])] = row
    sold_price: dict = {}
    for item in original:
        sold_price.setdefault(str(item["medicineId"]), num(item["unitPrice"]))
    pricing: dict = {}
    for line in items:
        key = str(line["medicineId"]).lower()
        medicine = catalogue.get(key)
        if not medicine:
            raise bad_request("Medicine not found for POS line item.")
        pricing[key] = medicine if key not in sold_price else {
            **medicine, "sellingPrice": sold_price[key]}
    discount = body["discountPercent"] if body.get("discountPercent") is not None \
        else num(sale["discountPercent"])
    rules.assert_schedule(conn, tenant, pricing, bool(
        sale["consultationId"] if sale["consultationId"] is not None else sale["prescriptionId"]))
    rules.assert_discount(conn, user, rules.largest_discount(
        {"discountPercent": discount, "items": items}),
        body.get("discountApprovedByUserId"), body.get("discountApprovalPin"))
    buyer_gstin = body["buyerGstin"] if "buyerGstin" in body else sale["buyerGstin"]
    context = price.tax_context(conn, tenant, pricing, sale["branchId"], buyer_gstin,
                                invoice_date)
    delivery = body["deliveryCharge"] if body.get("deliveryCharge") is not None \
        else num(sale["deliveryCharge"])
    totals = price.totals(pricing, items, discount, context, delivery)
    method = body.get("paymentMethod") or sale["paymentMethod"]
    settlement = edit_settlement(sale["paidAmount"], sale["walletAmount"], totals["totalAmount"],
                                 body, method)
    if settlement["refunded"] > 0 and not may_edit_paid:
        raise forbidden(f"This edit hands back ₹{js(settlement['refunded'])}, which needs refund"
                        " permission. Ask a manager, or raise a return instead.")
    name = customer_name(body, sale["patientId"]) if "customerName" in body \
        and body["customerName"] is not None else sale["customerName"]
    if sale["customerType"] != "walkin":
        typed = None
    else:
        typed = body.get("customerMobile") if "customerMobile" in body else sale["customerMobile"]
    mobile = rules.due_allowed({"customerType": sale["customerType"], "customerMobile": typed},
                               settlement["due"], settings["allowWalkInDueBilling"] is True)
    location = rules.stock_location(conn, tenant, sale["pharmacyId"])
    reversals = []
    for medicine_id in plan["touched"]:
        rows = [i for i in original if str(i["medicineId"]) == medicine_id]
        medicine = catalogue.get(medicine_id)
        if not rows or not medicine:
            continue
        reversals.append((medicine, reversal(rows, sum(num(r["qty"]) for r in rows), medicine)))

    number = num(sale["editCount"]) + 1
    note = f"Bill edit #{js(number)}: {reason or 'no reason given'}"
    reference = {"referenceId": sale["id"], "referenceCode": sale["code"], "notes": note,
                 "location": location}
    for medicine, allocation in reversals:
        _move(conn, user, medicine, allocation, -1, {**reference, "referenceType": "POS Return"})
    allow_short = settings["allowNegativeStockWarningOnly"] is True
    batches: list = []
    for index, line in enumerate(items):
        kept = plan["reused"].get(index)
        if kept:
            batches.append([{"batchId": r["batchId"], "batchNo": r["batchNo"],
                             "expiryDate": r["expiryDate"], "qty": num(r["qty"])} for r in kept])
            continue
        medicine = catalogue.get(str(line["medicineId"]).lower())
        if not medicine:
            raise bad_request("Medicine not found for POS line item.")
        allocation = allocate.resolve(conn, tenant, medicine, line, location, allow_short)
        _move(conn, user, medicine, allocation, 1, {**reference, "referenceType": "POS Sale"})
        batches.append(allocation["allocations"])

    repo.delete_sale_items(conn, sale["id"])
    rows = billing._item_rows(sale["id"], items, pricing, batches, totals, "Sale")
    swaps = {str(i["medicineId"]): i for i in original
             if i["substitutionId"] or i["substitutedForMedicineId"]}
    saved_rows = []
    for row in rows:
        source = swaps.get(str(row["medicineId"]))
        if source:
            row["substitutedForMedicineId"] = source["substitutedForMedicineId"]
            row["substitutedForName"] = source["substitutedForName"]
            row["substitutionId"] = source["substitutionId"]
        saved_rows.append(repo.insert_sale_item(conn, row))
    if settlement["collection"]:
        billing.write_tenders(conn, tenant, sale["id"], settlement["collection"], method,
                              settlement["collected"], "Collection", today, user.id)
    if settlement["refund"]:
        billing.write_tenders(conn, tenant, sale["id"], [settlement["refund"]],
                              settlement["refund"]["method"], settlement["refund"]["amount"],
                              "Refund", today, user.id)
    approver_note = (body.get("discountApprovalNote") or "").strip() or None
    columns = billing.money_columns(totals, context, discount, buyer_gstin)
    saved = update(conn, "pharmacy_pos_sales", sale, {
        **columns,
        "customerName": name, "customerMobile": mobile, "paymentMethod": method,
        "paidAmount": settlement["paid"], "dueAmount": settlement["due"],
        "paymentStatus": settlement["status"],
        "notes": ((body["notes"].strip() or None) if body.get("notes") is not None
                  else sale["notes"]) if "notes" in body else sale["notes"],
        "discountApprovedByUserId": body.get("discountApprovedByUserId")
        or sale["discountApprovedByUserId"],
        "discountApprovalNote": approver_note or sale["discountApprovalNote"],
        "editCount": number, "lastEditedAt": datetime.now(), "lastEditedByUserId": user.id,
        "lastEditReason": reason})
    stamp = {"entry_date": today, "notes": note}
    medicines = {k: v for k, v in catalogue.items()}
    on_touched = lambda rows_: [r for r in rows_ if str(r["medicineId"]) in touched]  # noqa: E731
    rules.h1_entries(conn, user, before, on_touched(original), medicines, None, sign=-1, **stamp)
    rules.h1_entries(conn, user, saved, on_touched(saved_rows), medicines, None, sign=1, **stamp)
    books.sale(conn, tenant, sale["id"], user.id, today)
    journal(conn, request, user, "UPDATE", "pharmacy_pos_sale", sale["id"], previous, {
        **_numbers(entity(saved), {*columns, "paidAmount", "dueAmount"}),
        "items": [_numbers(entity(r), {"unitPrice"}) for r in saved_rows],
        "edit": {"number": number, "reason": reason, "collected": settlement["collected"],
                 "refunded": settlement["refunded"],
                 "refundMethod": (settlement["refund"] or {}).get("method"),
                 "touchedMedicineIds": list(plan["touched"])}})
