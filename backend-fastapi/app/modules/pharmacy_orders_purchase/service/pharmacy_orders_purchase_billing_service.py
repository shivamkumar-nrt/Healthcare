"""The documents a delivery writes: the goods receipt note and the supplier bill it implies.

The supplier bill here is only what a delivery needs (createSupplierBillWithin); the
supplier-bill routes and their auto-posting service belong to another module.
"""

from datetime import date, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_auto_post as posting
from app.core.branches import resolve_scope
from app.common.filters.errors import bad_request, forbidden
from app.core.pharmacy_common import conflict, entity, journal, next_code, num
from app.core.pharmacy_orders import active_supplier
from app.core.pharmacy_values import js_round, round2
from app.modules.pharmacy_accounting.service.pharmacy_accounting_rules_service import financial_year_of
from app.modules.pharmacy_orders_purchase.repository import pharmacy_orders_purchase_billing_repository as repo


def write_receipt(conn: Connection, request: Request, user, *, location: dict | None,
                  order_id, supplier_id, receipt_date: str, invoice_no, invoice_date, notes,
                  lines: list, cash_discount=None) -> dict:
    """writeGoodsReceipt. `lines` keys are columns of pharmacy_goods_receipt_items."""
    tenant = user.tenant_id
    charged = sum(line["chargedQty"] for line in lines)
    free = sum(line["freeQty"] for line in lines)
    total = round2(sum(float(line["amount"] or 0) for line in lines))
    kind = location["type"] if location else None
    receipt = repo.insert_receipt(conn, {
        "tenantId": tenant, "code": _entry_number(conn, request, user, location, receipt_date),
        "purchaseOrderId": order_id, "supplierId": supplier_id, "receiptDate": receipt_date,
        "supplierInvoiceNo": (invoice_no or "").strip() or None,
        "supplierInvoiceDate": invoice_date, "chargedQty": charged, "freeQty": free,
        "totalValue": total, "cashDiscountPercent": cash_discount, "lineCount": len(lines),
        "receivedBy": user.id, "notes": (notes or "").strip() or None,
        "locationType": kind if kind in ("warehouse", "pharmacy") else None,
        "warehouseId": location["warehouseId"] if kind == "warehouse" else None,
        "pharmacyId": location["pharmacyId"] if kind == "pharmacy" else None})
    for line in lines:
        repo.insert_receipt_item(conn, {**line, "goodsReceiptId": receipt["id"]})
    journal(conn, request, user, "CREATE", "pharmacy_goods_receipt", receipt["id"], None,
            {"code": receipt["code"], "chargedQty": charged, "freeQty": free,
             "totalValue": num(total)})
    return receipt


def _entry_number(conn, request, user, location, receipt_date: str) -> str:
    tenant = user.tenant_id
    settings = repo.pos_settings(conn, tenant) or {}
    prefix = (settings.get("grnPrefix") or "").strip() or "GRN-"
    start = int(settings.get("grnStartNumber") or 1) or 1
    per_branch = bool(settings.get("grnBranchSeries"))
    branch_id, branch_code = None, None
    if per_branch:
        if location and location["type"] == "pharmacy":
            shop = repo.pharmacy_location(conn, location["pharmacyId"], tenant)
            branch_id = str(shop["branchId"]) if shop and shop["branchId"] else None
        elif not location:
            branch_id = (request.headers.get("x-active-branch-id") or "").strip() or None
        if branch_id:
            branch = repo.branch_by_id(conn, branch_id)
            branch_code = branch["code"] if branch else None
    year = financial_year_of(receipt_date[:10]) if settings.get("grnYearlySeries") else None
    for _ in range(1000):
        counter = repo.lock_grn_counter(conn, tenant, branch_id, year)
        sequence = max((counter["lastNumber"] if counter else 0) + 1, max(1, start))
        if counter:
            repo.set_counter(conn, counter["id"], sequence)
        else:
            repo.insert_counter(conn, {
                "tenantId": tenant, "scope": "GRN", "branchId": branch_id, "financialYear": year,
                "lastNumber": sequence})
        code = prefix
        if per_branch and (branch_code or "").strip():
            code += f"{branch_code.strip().upper()}/"
        if year:
            code += f"{year}/"
        code += f"{sequence:06d}"
        if not repo.receipt_code_taken(conn, tenant, code):
            return code
    raise conflict("Could not find an unused purchase entry number after 1000 attempts. The"
                   " numbering settings need looking at.")


def clinic_state(conn, tenant: str) -> str | None:
    """resolvePurchaseTaxState."""
    profile = repo.gst_profile(conn, tenant)
    if not profile:
        return None
    return profile["stateCode"] if profile["stateCode"] is not None \
        else gstin_state(profile["gstin"])


def gstin_state(gstin) -> str | None:
    value = str(gstin or "").strip()
    return value[:2] if value[:2].isdigit() and len(value) >= 2 else None


def inter_state(supplier_state, buyer_state) -> bool:
    def normal(value):
        digits = "".join(c for c in str(value or "") if c.isdigit())
        return digits[:2] if len(digits) >= 2 else None

    a, b = normal(supplier_state), normal(buyer_state)
    return bool(a and b and a != b)


def _write_branch(conn, request: Request, user) -> str | None:
    scope = resolve_scope(conn, user)
    active = (request.headers.get("x-active-branch-id") or "").strip()
    if active and active in scope.branch_ids:
        return active
    if not scope.tenant_wide:
        if not scope.branch_ids:
            raise forbidden("You are not assigned to any branch. Ask an admin to add you to one.")
        return scope.branch_ids[0]
    return None


def bill_receipt(conn: Connection, request: Request, user, receipt_id) -> None:
    """billGoodsReceipt."""
    tenant = user.tenant_id
    receipt = repo.find_receipt(conn, receipt_id, tenant)
    if not receipt or not receipt["supplierId"]:
        return
    bill_no = (receipt["supplierInvoiceNo"] or "").strip() or receipt["code"]
    if repo.supplier_bill_exists(conn, tenant, receipt["supplierId"], bill_no):
        return
    rates = {}
    if receipt["purchaseOrderId"]:
        for line in repo.order_item_rates(conn, tenant, receipt["purchaseOrderId"]):
            rates[str(line["medicineId"])] = float(line["gstPercent"] or 0)
    items = repo.receipt_items_with_gst(conn, receipt_id)
    keep = 1 - min(100, max(0, float(receipt["cashDiscountPercent"] or 0))) / 100
    goods = round2(sum(float(i["amount"] or 0) for i in items))
    if goods <= 0:
        return
    supplier = repo.find_supplier(conn, receipt["supplierId"]) or {}
    across = inter_state(clinic_state(conn, tenant), gstin_state(supplier.get("gstin")))
    cgst = sgst = igst = 0.0
    for item in items:
        amount = max(0, round2(float(item["amount"] or 0) * keep))
        rate = rates.get(str(item["medicineId"]))
        rate = max(0, float(item["itemGst"] or 0) if rate is None else rate)
        if across:
            igst += round2((amount * rate) / 100)
        else:
            half = round2((amount * rate) / 100 / 2)
            cgst += half
            sgst += half
    cgst, sgst, igst = round2(cgst), round2(sgst), round2(igst)
    discount = round2(goods - goods * keep)
    before = round2(goods - discount + cgst + sgst + igst)
    note = "" if (receipt["supplierInvoiceNo"] or "").strip() \
        else " (no supplier invoice number on the delivery)"
    branch = {}
    if receipt["pharmacyId"]:
        shop = repo.pharmacy_location(conn, receipt["pharmacyId"], tenant)
        branch = {"branch_id": shop["branchId"] if shop else None}
    create_bill(conn, request, user, {
        "supplierId": str(receipt["supplierId"]), "supplierBillNo": bill_no,
        "billDate": (receipt["supplierInvoiceDate"] or receipt["receiptDate"]).isoformat(),
        "purchaseOrderId": str(receipt["purchaseOrderId"]) if receipt["purchaseOrderId"] else None,
        "subtotal": goods, "discountAmount": discount, "cgstAmount": cgst, "sgstAmount": sgst,
        "igstAmount": igst, "roundOffAmount": round2(js_round(before) - before),
        "notes": f"From {receipt['code']}{note}."}, **branch)


_MONEY = ("subtotal", "discountAmount", "taxableValue", "cgstAmount", "sgstAmount", "igstAmount",
          "cessAmount", "freightAmount", "otherCharges", "roundOffAmount", "totalAmount")


def create_bill(conn: Connection, request: Request, user, dto: dict, *, opening: bool = False,
                **branch) -> dict:
    """createSupplierBillWithin. Returns the row written."""
    tenant = user.tenant_id
    supplier = active_supplier(conn, tenant, dto["supplierId"])
    bill_no = dto["supplierBillNo"].strip()
    if repo.supplier_bill_exists(conn, tenant, dto["supplierId"], bill_no):
        raise bad_request(f"This supplier has already been recorded with bill number {bill_no}.")
    due = dto.get("dueDate")
    if due and due < dto["billDate"]:
        raise bad_request("A bill cannot fall due before it was raised.")
    if due is None and supplier["creditDays"] is not None:
        due = (date.fromisoformat(dto["billDate"][:10])
               + timedelta(days=max(0, int(supplier["creditDays"])))).isoformat()
    money = {key: round2(dto.get(key) or 0) for key in _MONEY}
    money["taxableValue"] = round2(money["subtotal"] - money["discountAmount"])
    if money["taxableValue"] < 0:
        raise bad_request("Discount cannot exceed the value of the goods.")
    money["totalAmount"] = round2(sum(money[k] for k in (
        "taxableValue", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "freightAmount",
        "otherCharges", "roundOffAmount")))
    if money["totalAmount"] <= 0:
        raise bad_request("A bill must be worth something.")
    values = {
        "tenantId": tenant,
        "branchId": branch["branch_id"] if "branch_id" in branch
        else _write_branch(conn, request, user),
        "code": next_code(conn, tenant, "SBL"), "supplierId": dto["supplierId"],
        "supplierBillNo": bill_no, "billDate": dto["billDate"], "dueDate": due,
        "purchaseOrderId": dto.get("purchaseOrderId"), **money, "paidAmount": 0,
        "status": "Unpaid", "notes": (dto.get("notes") or "").strip() or None,
        "createdBy": user.id}
    row = repo.insert_supplier_bill(conn, values)
    _post_bill(conn, tenant, row, user.id, opening)
    shown = entity(row)
    saved = {k: shown[k] for k in [*values, "id", "createdAt", "updatedAt", "deletedAt"]}
    journal(conn, request, user, "CREATE", "pharmacy_supplier_bill", row["id"], None, saved)
    return row


def _post_bill(conn, tenant: str, bill: dict, actor: str, opening: bool) -> None:
    """syncSupplierBill, on the primitives of the auto-posting core."""
    number, total = bill["supplierBillNo"], round2(bill["totalAmount"])
    try:
        books = posting.chart(conn, tenant)
        party = posting.supplier_party(conn, tenant, bill["supplierId"])
        if opening:
            entries = [("SUSPENSE", total), (posting.PARTY, -total, number)]
        else:
            entries = [(ledger, round2(bill[column])) for ledger, column in (
                ("PURCHASE", "taxableValue"), ("CGST_INPUT", "cgstAmount"),
                ("SGST_INPUT", "sgstAmount"), ("IGST_INPUT", "igstAmount"),
                ("CESS_INPUT", "cessAmount"), ("FREIGHT_INWARD", "freightAmount"),
                ("PURCHASE_CHARGES", "otherCharges"), ("ROUND_OFF", "roundOffAmount"))]
            entries.append((posting.PARTY, -total, number))
        lines = posting.net_lines(entries)
        if len(lines) < 2:
            return
        written = posting.write_voucher(
            conn, tenant, books, branch_id=bill["branchId"], author=actor, actor=actor,
            source_type="Supplier Bill", source_id=bill["id"], event="created",
            voucher_type="Journal" if opening
            else posting.pick_type("Purchase", lines, books, party["group"]),
            voucher_date=bill["billDate"].isoformat(),
            narration=(f"Opening balance: supplier bill {number} ({bill['code']})" if opening
                       else f"Supplier bill {number} ({bill['code']})"),
            lines=lines, reference=number, party=party)
    except posting.Skip:
        return
    if written and bill["dueDate"]:
        repo.set_against_due_date(conn, bill["dueDate"], tenant, bill["id"], party["id"])
