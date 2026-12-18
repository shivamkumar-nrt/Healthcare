"""TenantPharmacyService: counter checkout and collecting a due."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from app.core import pharmacy_allocate as allocate
from app.core import pharmacy_auto_post as books
from app.core import pharmacy_notices as notices
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_rules as rules
from app.core import pharmacy_pos_view as view
from app.core import pharmacy_rx as rx
from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import assert_record_branch, entity, journal
from app.core.pharmacy_pos_shared import wallet_entry
from app.core.pharmacy_stock import pos_settings, write_tx
from app.core.pharmacy_values import num, round2, utc_today
from app.modules.pharmacy_pos_desk.service.pharmacy_pos_desk_service import customer_name, payment_amounts
from app.modules.pharmacy_pos_billing.repository import pharmacy_pos_billing_repository as repo
from app.modules.pharmacy_pos_rx.service import pharmacy_pos_rx_checkout_service as checkout


def _text(value):
    return None if value is None else str(value)


def sale_response(conn: Connection, tenant: str, sale: dict) -> dict:
    """The bill as TypeORM loads it with `items`, `items.medicine` and `patient`."""
    items = view.sale_items(conn, [sale["id"]])
    medicines = view.medicine_map(conn, tenant, [i["medicineId"] for i in items])
    patient = view.patient_map(conn, [sale["patientId"]]).get(str(sale["patientId"]))
    return {**entity(sale), "patient": entity(patient),
            "items": [{**entity(i), "medicine": entity(medicines.get(str(i["medicineId"])))}
                      for i in items]}


def write_tenders(conn: Connection, tenant: str, sale_id, payments, fallback: str, paid: float,
                  entry_type: str = "Sale", collected_on=None, user_id=None) -> None:
    """writeSaleTenders."""
    if paid <= 0 and not payments:
        return
    stamp = {"entryType": entry_type, "collectedOn": collected_on, "createdByUserId": user_id}
    if payments:
        total = round2(sum(float(p["amount"] or 0) for p in payments))
        if total != round2(paid):
            raise bad_request(f"Split payments add up to {_js(total)}, but {_js(round2(paid))}"
                              " was paid.")
        rows = [(p["method"], round2(p["amount"]), (p.get("referenceNo") or "").strip() or None)
                for p in payments]
    else:
        rows = [(fallback, round2(paid), None)]
    for method, amount, reference in rows:
        repo.insert_tender(conn, {
            "tenantId": tenant, "saleId": sale_id, "method": method, "amount": amount,
            "referenceNo": reference, **stamp})


def _js(value) -> str:
    return rules.js_num(value)


def _item_rows(sale_id, items: list, medicines: dict, batches: list, totals: dict,
               kind: str) -> list:
    """buildPosSaleItemRows: one invoice line per batch a requested line drew from."""
    priced = {x["lineId"]: x for x in totals["gst"]["lines"]}
    rows = []
    for index, item in enumerate(items):
        medicine = medicines[str(item["medicineId"]).lower()]
        lines = batches[index] or [{"batchId": None, "batchNo": medicine["batchNo"],
                                    "expiryDate": medicine["expiryDate"], "qty": item["qty"]}]
        line_price = priced.get(index)
        priced_qty = line_price["qty"] if line_price else item["qty"]

        def share(value, qty):
            return round2(value * qty / priced_qty) if priced_qty > 0 else 0

        for position, line in enumerate(lines):
            last = position == len(lines) - 1
            taken = sum(p["qty"] for p in lines[:position])

            def portion(value):
                return round2(value - share(value, taken)) if last else share(value, line["qty"])

            unit = line_price["unitPrice"] if line_price else num(medicine["sellingPrice"])
            subtotal = round2(unit * line["qty"])
            get = (lambda k, d=0: line_price[k] if line_price else d)
            taxable = portion(get("taxableValue", subtotal))
            cgst, sgst = portion(get("cgst")), portion(get("sgst"))
            igst, cess = portion(get("igst")), portion(get("cessAmount"))
            tax = round2(cgst + sgst + igst + cess)
            rows.append({
                "saleId": sale_id, "medicineId": medicine["id"], "batchId": line["batchId"] or None,
                "batchNo": line["batchNo"], "expiryDate": line["expiryDate"],
                "hsnCode": (line_price["hsnCode"] if line_price else None) or medicine["hsnCode"],
                "medicineCode": medicine["code"], "medicineName": medicine["name"],
                "strength": medicine["strength"], "qty": line["qty"], "unitPrice": unit,
                "gstPercent": line_price["ratePercent"] if line_price else medicine["gstPercent"],
                "subtotal": subtotal, "discountAmount": portion(get("discountAmount")),
                "discountPercent": num(item.get("discountPercent")), "taxableValue": taxable,
                "cgstAmount": cgst, "sgstAmount": sgst, "igstAmount": igst, "cessAmount": cess,
                "gstAmount": tax, "totalAmount": round2(taxable + tax),
                "packageEntitlementId": item.get("packageEntitlementId"),
                "notes": "Corrective adjustment item" if kind == "Adjustment" else None})
    return rows


def money_columns(totals: dict, context: dict, discount_percent, buyer_gstin) -> dict:
    """posSaleMoneyColumns."""
    from app.core import pharmacy_gst as gst
    bill, delivery = totals["gst"], totals["deliveryTax"]
    profile = context["profile"] or {}
    return {
        "discountPercent": num(discount_percent), "discountAmount": totals["discountAmount"],
        "deliveryCharge": totals["deliveryCharge"], "subtotal": totals["subtotal"],
        "gstAmount": totals["gstAmount"], "totalAmount": totals["totalAmount"],
        "itemCount": totals["itemCount"], "buyerGstin": (buyer_gstin or "").strip() or None,
        "placeOfSupplyStateCode": gst.state_from_gstin(buyer_gstin) or profile.get("stateCode"),
        "isInterState": context["isInterState"], "taxableValue": bill["taxableValue"],
        "cgstAmount": round2(bill["cgst"] + delivery["cgst"]),
        "sgstAmount": round2(bill["sgst"] + delivery["sgst"]),
        "igstAmount": round2(bill["igst"] + delivery["igst"]), "cessAmount": bill["cessAmount"],
        "roundOffAmount": bill["roundOff"], "deliveryGstPercent": delivery["percent"],
        "deliveryGstAmount": delivery["amount"]}


def create_sale(conn: Connection, request: Request, user: User, body: dict,
                prepaid: float | None = None, held_prices: dict | None = None,
                require_prescriber: bool = True) -> dict:
    """createPosSaleWithManager, with a linked prescription where one applies."""
    tenant = user.tenant_id
    view.assert_pos_context(conn, request, user, body)
    items = body["items"]
    medicines = price.medicines(conn, tenant, items)
    context = checkout.resolve_context(conn, user, body)
    pricing = medicines if not held_prices else {
        k: {**m, "sellingPrice": held_prices.get(k, m["sellingPrice"])}
        for k, m in medicines.items()}
    rules.assert_schedule(conn, tenant, medicines, bool(context))
    missing = require_prescriber and rules.prescriber_missing(medicines, bool(
        context or body.get("doctorId") or body.get("outsideDoctorId")
        or (body.get("doctorName") or "").strip()))
    if missing:
        raise bad_request(missing)
    for item in items:
        problem = rules.loose_problem(medicines[str(item["medicineId"]).lower()], item["qty"])
        if problem:
            raise bad_request(problem)
    swaps = checkout.substitutions(conn, tenant, body, context)
    rules.assert_discount(conn, user, rules.largest_discount(body),
                          body.get("discountApprovedByUserId"), body.get("discountApprovalPin"))
    linked = {**body, "consultationId": context["consultationId"],
              "prescriptionId": context["prescriptionId"]} if context else body
    claims = rules.entitlement_claims(conn, tenant, linked)
    sold = [{**i, "discountPercent": 100} if n in claims else i for n, i in enumerate(items)]
    sale_body = {**linked, "items": sold}
    location = rules.stock_location(conn, tenant, body.get("pharmacyId"))
    rules.assert_posted_at(conn, user, body.get("pharmacyId"))
    settings = pos_settings(conn, tenant)
    allow_short = settings["allowNegativeStockWarningOnly"] is True
    allocations = []
    for item in sold:
        medicine = medicines[str(item["medicineId"]).lower()]
        checkout.check_line(medicine, item, context)
        allocations.append(allocate.resolve(conn, tenant, medicine, item, location, allow_short))
    who = checkout.prescriber(conn, user, sale_body, context)
    sale = _record(conn, request, user, sale_body, pricing, allocations, who, prepaid)
    loaded = sale_response(conn, tenant, sale)  # as read before the stock moves
    for item, allocation in zip(sold, allocations):
        medicine = medicines[str(item["medicineId"]).lower()]
        for taken in allocation["allocations"]:
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], taken["qty"], {
                "type": "Dispensed" if sale["consultationId"] else "Stock Out",
                "referenceType": "Prescription" if sale["consultationId"] else "POS Sale",
                "referenceId": sale["consultationId"] or sale["id"],
                "referenceCode": (sale["invoiceNumber"] or sale["code"]) if sale["consultationId"]
                else sale["code"],
                "reason": "Dispensed against OPD prescription" if sale["consultationId"]
                else "Completed POS sale",
                "notes": (body.get("notes") or "").strip() or None, "location": location,
                "fefoOverrideReason": allocation["overrideReason"],
                "fefoOverrideNote": allocation["overrideNote"]})
    for index, entitlement in claims.items():
        rules.claim_entitlement(conn, tenant, entitlement, sold[index]["qty"])
    checkout.apply_substitutions(conn, sale["id"], swaps)
    if context:
        checkout.open_refill_delivery(conn, user, context["consultationId"], sale)
        rx.sync_after_dispense(conn, tenant, context["consultationId"], user.id)
    rules.h1_entries(conn, user, sale, view.sale_items(conn, [sale["id"]]), medicines, who)
    books.sale(conn, tenant, sale["id"], user.id)
    journal(conn, request, user, "CREATE", "pharmacy_pos_sale", sale["id"], None, loaded)
    return {**sale, "loaded": loaded, "dispensed": _dispensed(context, items)}


def _dispensed(context: dict | None, items: list) -> dict | None:
    """What the bill dispensed against a prescription: only the lines the prescription named."""
    if not context or not context["pendingByMedicine"]:
        return None
    pending = context["pendingByMedicine"]
    return {"consultationId": context["consultationId"], "lines": [
        {"medicineId": i["medicineId"], "qty": i.get("qty") or 0} for i in items
        if pending.get(str(i.get("substitutedForMedicineId") or i["medicineId"]).lower(), 0) > 0]}


def _record(conn: Connection, request: Request, user: User, body: dict, medicines: dict, allocations: list,
            who: dict | None, prepaid: float | None, kind: str = "Sale") -> dict:
    """createPosSaleRecord."""
    from app.core import pharmacy_gst as gst
    tenant, items = user.tenant_id, body["items"]
    context = price.tax_context(conn, tenant, medicines, body.get("branchId"),
                                body.get("buyerGstin"))
    problem = gst.identity_problem(context["profile"])
    if problem:
        raise bad_request(problem)
    totals = price.totals(medicines, items, body.get("discountPercent") or 0, context,
                          body.get("deliveryCharge") or 0,
                          price.batch_prices(conn, tenant, items))
    wallet = rules.wallet_application(conn, user, body, totals["totalAmount"])
    payable = round2(totals["totalAmount"] - wallet)
    paid, due, status = payment_amounts(
        payable, min(round2(prepaid), payable) if prepaid is not None else body.get("paidAmount"))
    walkin = body["customerType"] == "walkin"
    mobile = ((body.get("customerMobile") or "").strip() or None) if walkin else None
    waived = False
    try:
        mobile = rules.due_allowed({**body, "customerMobile": mobile}, due,
                                   pos_settings(conn, tenant)["allowWalkInDueBilling"] is True)
    except ApiError:
        if not body.get("takenOfflineAt"):
            raise
        waived = True
    code = repo.next_sale_code(conn, tenant)
    profile = context["profile"] or {}
    number, year = rules.invoice_number(conn, tenant, body.get("branchId"),
                                        context["invoiceDate"], profile.get("invoicePrefix"))
    pharmacist = rules.pharmacist(conn, user.id)
    typed = None if body.get("doctorName") is None else body["doctorName"].strip()
    offline = body.get("takenOfflineAt")
    sale = repo.insert_sale(conn, {
        "tenantId": tenant, "code": code, "kind": kind, "parentSaleId": None,
        "branchId": body.get("branchId"), "pharmacyId": body.get("pharmacyId"),
        "customerType": body["customerType"], "patientId": body.get("patientId"),
        "customerName": customer_name(body), "customerMobile": mobile,
        "consultationId": body.get("consultationId"),
        "prescriptionId": body.get("prescriptionId"),
        "doctorId": (who or {}).get("doctorId") or body.get("doctorId"),
        "outsideDoctorId": (who or {}).get("outsideDoctorId"),
        "doctorName": (who or {}).get("name") if (who or {}).get("name") is not None else typed,
        "doctorRegistrationNo": (who or {}).get("registrationNo")
        if (who or {}).get("registrationNo") is not None
        else (None if body.get("doctorRegistrationNo") is None
              else body["doctorRegistrationNo"].strip()),
        "paymentMethod": body.get("paymentMethod") or "Cash",
        "clientRequestId": body.get("clientRequestId"),
        "takenOfflineAt": datetime.fromisoformat(offline.replace("Z", "+00:00"))
        .astimezone().replace(tzinfo=None) if offline else None,
        **money_columns(totals, context, body.get("discountPercent"), body.get("buyerGstin")),
        "paidAmount": round2(paid + wallet), "walletAmount": wallet, "dueAmount": due,
        "paymentStatus": status, "createdBy": user.id,
        "notes": (body.get("notes") or "").strip() or None, "invoiceNumber": number,
        "financialYear": year, "invoiceDate": context["invoiceDate"],
        "gstProfileId": profile.get("id"), "supplierGstin": profile.get("gstin"),
        "supplierStateCode": profile.get("stateCode") or gst.state_from_gstin(profile.get("gstin")),
        "pharmacistUserId": pharmacist["userId"], "pharmacistName": pharmacist["name"],
        "pharmacistRegistrationNo": pharmacist["registrationNo"],
        "discountApprovedByUserId": body.get("discountApprovedByUserId"),
        "discountApprovalNote": (body.get("discountApprovalNote") or "").strip() or None})
    if waived:
        journal(conn, request, user, "CREATE", "pharmacy_pos_sale", sale["id"], None, {
            "note": "Offline bill accepted with a walk-in due the walk-in credit rule would have"
                    " refused; it was already handed over when the counter was offline.",
            "dueAmount": due, "customerMobile": mobile, "takenOfflineAt": {}})
    for row in _item_rows(sale["id"], items, {k.lower(): v for k, v in medicines.items()},
                          [a["allocations"] for a in allocations], totals, kind):
        repo.insert_sale_item(conn, row)
    write_tenders(conn, tenant, sale["id"], body.get("payments"), body.get("paymentMethod") or "Cash",
                  paid, user_id=user.id)
    reference = number or code
    if wallet > 0 and body.get("patientId"):
        wallet_entry(conn, user, body["patientId"], -wallet, "pharmacy_sale", reference,
                     f"Pharmacy bill {reference}")
    if body.get("patientId"):
        rules.award_loyalty(conn, user, body["patientId"], sale["id"], reference,
                            num(sale["totalAmount"]) - wallet)
    return repo.find_sale(conn, tenant, sale["id"])


def by_client_request(conn: Connection, tenant: str, client_request_id) -> dict | None:
    if not client_request_id:
        return None
    return repo.by_client_request(conn, tenant, client_request_id)


# ------------------------------------------------------------------ collecting a due

def collect_due(conn: Connection, request: Request, user: User, sale_id: str, body: dict) -> None:
    tenant = user.tenant_id
    sale = repo.find_sale(conn, tenant, sale_id, lock=True)
    if not sale:
        raise not_found("POS sale not found.")
    assert_record_branch(conn, user, sale["branchId"])
    if sale["kind"] != "Sale":
        raise bad_request("A due is collected against a sale, not a correction record.")
    if sale["cancelledAt"]:
        raise bad_request("This bill is cancelled; nothing is owed on it.")
    if sale["branchId"]:
        from app.core.branches import resolve_branch_for_write
        resolve_branch_for_write(conn, user, str(sale["branchId"]))
    due = round2(num(sale["dueAmount"]))
    if due <= 0:
        raise bad_request("Nothing is due on this bill.")
    payments = body["payments"]
    amount = round2(sum(float(p["amount"] or 0) for p in payments))
    if amount <= 0:
        raise bad_request("A collection must be for something.")
    if amount > due:
        raise bad_request(f"Only ₹{_js(due)} is due on this bill, so ₹{_js(amount)} cannot be"
                          " collected against it.")
    previous = {"paidAmount": num(sale["paidAmount"]), "dueAmount": due,
                "paymentStatus": sale["paymentStatus"]}
    write_tenders(conn, tenant, sale["id"], payments, payments[0]["method"], amount,
                  "Collection", utc_today(), user.id)
    paid = round2(num(sale["paidAmount"]) + amount)
    left = round2(due - amount)
    status = "Paid" if left <= 0 else "Partial" if paid > 0 else "Pending"
    repo.update_sale(conn, sale, {"paidAmount": paid, "dueAmount": left,
                                  "paymentStatus": status})
    books.sale(conn, tenant, sale["id"], user.id)
    journal(conn, request, user, "UPDATE", "pharmacy_pos_sale", sale["id"], previous, {
        "paidAmount": paid, "dueAmount": left, "paymentStatus": status,
        "collection": {"amount": amount, "payments": payments,
                       "notes": (body.get("notes") or "").strip() or None}})


# ------------------------------------------------------------------ request orchestration

def sale_detail(request: Request, tenant: str, sale_id) -> dict:
    with request.app.state.engine.connect() as conn:
        return view.detail(conn, tenant, repo.find_sale(conn, tenant, sale_id))


def checkout_sale(request: Request, user: User, body: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        existing = by_client_request(conn, user.tenant_id, body.get("clientRequestId"))
    if existing:
        return sale_detail(request, user.tenant_id, existing["id"])
    try:
        with write_tx(engine) as conn:
            sale = create_sale(conn, request, user, body)
    except IntegrityError:
        with engine.connect() as conn:
            raced = by_client_request(conn, user.tenant_id, body.get("clientRequestId"))
        if raced:
            return sale_detail(request, user.tenant_id, raced["id"])
        raise
    # After the commit, and never able to fail the sale.
    notices.auto_send_invoice(engine, user, sale["id"])
    notices.notify_pos_prescription_dispensed(engine, user, sale.get("dispensed"))
    return sale_detail(request, user.tenant_id, sale["id"])


def collect_payment(request: Request, user: User, sale_id: str, body: dict) -> dict:
    with write_tx(request.app.state.engine) as conn:
        collect_due(conn, request, user, sale_id, body)
    return sale_detail(request, user.tenant_id, sale_id)
