"""§13 importers: supplier master, distributor invoices, opening supplier bills, patient credit."""

import math

from fastapi import Request

from app.core import pharmacy_importers as imp
from app.common.filters.errors import ApiError, bad_request
from app.core.tabular import row_error_message
from app.core.pharmacy_common import next_code
from app.core.pharmacy_stock import write_tx
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core2_suppliers.service import pharmacy_core2_suppliers_service as suppliers
from app.modules.pharmacy_imports.repository import pharmacy_imports_repository as repo
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_receiving_service as receiving
from app.modules.pharmacy_pos_money.service import pharmacy_pos_money_service as money
from app.modules.prescription_fulfilment.service.prescription_fulfilment_rules_service import match_medicine


def _message(error: Exception, fallback: str) -> str:
    return row_error_message(error, fallback)


def _fail(result: dict, row: int, message: str) -> None:
    result["failureCount"] += 1
    result["rowErrors"].append({"row": row, "message": message})


# ------------------------------------------------------------------ supplier master

def import_suppliers(engine, filename: str, data: bytes, tenant: str) -> dict:
    rows = imp.parse_import_rows(filename, data, imp.SUPPLIER_SPEC)
    index = imp.build_alias_index(imp.SUPPLIER_ALIASES)
    result = imp.import_result()
    for row in rows:
        try:
            with engine.begin() as conn:
                created = _supplier_row(conn, tenant, imp.read_aliased_row(row, index))
            result["successCount"] += 1
            result["createdCount" if created else "updatedCount"] += 1
        except Exception as error:
            _fail(result, row.number, _message(error, "Failed to import row."))
    return result


def _supplier_row(conn, tenant: str, mapped: dict) -> bool:
    name = imp.scalar_text(mapped.get("name")).strip()
    if not name:
        raise bad_request("Supplier name is required.")
    gstin = imp.scalar_text(mapped.get("gstin")).strip() or None
    existing = repo.find_supplier(conn, tenant, "gstin" if gstin else "name", gstin or name)
    suppliers._assert_unique(
        conn, tenant,
        {"gstin": gstin, "email": imp.nullable_trimmed(mapped.get("email")),
         "phone": imp.nullable_trimmed(mapped.get("phone"))},
        str(existing["id"]) if existing else None, existing)

    def takes(key):
        return not existing or mapped.get(key) is not None

    def field(key):
        return imp.nullable_trimmed(mapped.get(key)) if takes(key) else existing[key]

    values = {"name": name}
    for key in ("contactPerson", "phone", "email", "address"):
        values[key] = field(key)
    if takes("gstin"):
        values["gstin"] = gstin
    for key in ("drugLicense", "drugLicense20", "drugLicense20B", "drugLicense21",
                "drugLicense21B"):
        values[key] = field(key)
    if takes("drugLicenseValidUpto"):
        values["drugLicenseValidUpto"] = imp.imported_optional_date(
            mapped.get("drugLicenseValidUpto"), "Drug licence valid-upto",
            imp.parse_imported_expiry)
    if takes("stateCode"):
        values["stateCode"] = imp.nullable_trimmed(mapped.get("stateCode")) \
            or (gstin[:2] if gstin else None)
    else:
        values["stateCode"] = gstin[:2] if gstin else (existing["stateCode"] if existing else None)
    values["paymentTerms"] = field("paymentTerms")
    credit_days = imp.parse_imported_amount(mapped.get("creditDays"))
    if credit_days is not None:
        values["creditDays"] = math.trunc(credit_days)
    limit = imp.parse_imported_amount(mapped.get("creditLimit"))
    if limit is not None:
        values["creditLimit"] = limit
    discount = imp.parse_imported_amount(mapped.get("defaultDiscountPercent"))
    if discount is not None:
        values["defaultDiscountPercent"] = discount
    if existing:
        repo.update_supplier(conn, existing, values)
        return False
    repo.insert_supplier(conn, {**values, "tenantId": tenant,
                                "code": next_code(conn, tenant, "SUP")})
    return True


# ------------------------------------------------------------------ patient credit balances

def _patient_for_import(conn, tenant: str, number, phone, name):
    def of_clinic(column, value, limit):
        return repo.patients_of_clinic(conn, tenant, column, value, limit)

    if number:
        found = of_clinic("patientNumber", number, 1)
        if found:
            return found[0]
    if phone:
        found = of_clinic("phone", phone, 2)
        if len(found) == 1:
            return found[0]
        if len(found) > 1:
            raise bad_request(
                f"More than one patient has the mobile number {phone}; use the UHID instead.")
    if name:
        found = of_clinic("fullName", name, 2)
        if len(found) == 1:
            return found[0]
        if len(found) > 1:
            raise bad_request(f'More than one patient is called "{name}"; use the UHID instead.')
    return None


def import_credit_balances(engine, filename: str, data: bytes, user) -> dict:
    tenant = user.tenant_id
    rows = imp.parse_import_rows(filename, data, imp.PATIENT_BALANCE_SPEC)
    index = imp.build_alias_index(imp.PATIENT_BALANCE_ALIASES)
    result = imp.import_result()
    for row in rows:
        try:
            mapped = imp.read_aliased_row(row, index)
            amount = imp.parse_imported_amount(mapped.get("amount"))
            if amount is None:
                raise bad_request("Balance amount is missing or could not be read.")
            with engine.begin() as conn:
                patient = _patient_for_import(
                    conn, tenant, imp.nullable_trimmed(mapped.get("patientNumber")),
                    imp.nullable_trimmed(mapped.get("phone")),
                    imp.nullable_trimmed(mapped.get("patientName")))
                if not patient:
                    raise bad_request(
                        "No matching patient — give a UHID, a mobile number or an exact name.")
                if not amount > 0:
                    raise bad_request("A wallet credit has to be a positive amount.")
                balance = float(repo.wallet_balance(conn, tenant, patient["id"]))
                repo.insert_wallet_entry(conn, {
                    "tenantId": tenant, "patientId": patient["id"], "amount": amount,
                    "source": "opening_balance", "reference": filename,
                    "note": imp.nullable_trimmed(mapped.get("notes"))
                    or "Opening balance migrated from the previous system.",
                    "runningBalance": balance + amount, "actorUserId": user.id})
            result["successCount"] += 1
            result["createdCount"] += 1
        except Exception as error:
            _fail(result, row.number, _message(error, "Failed to import row."))
    return result


# ------------------------------------------------------------------ opening supplier bills

def import_opening_bills(engine, request: Request, filename: str, data: bytes, user) -> dict:
    tenant = user.tenant_id
    rows = imp.parse_import_rows(filename, data, imp.SUPPLIER_BILL_SPEC)
    index = imp.build_alias_index(imp.SUPPLIER_BILL_ALIASES)
    result = imp.import_result()
    with engine.connect() as conn:
        found = repo.supplier_names(conn, tenant)
    by_code = {s["code"].strip().lower(): str(s["id"]) for s in found if s["code"]}
    by_name = {s["name"].strip().lower(): str(s["id"]) for s in found}
    for row in rows:
        try:
            mapped = imp.read_aliased_row(row, index)
            bill_no = imp.nullable_trimmed(mapped.get("supplierBillNo"))
            if not bill_no:
                raise bad_request("Bill number is missing — it is what the distributor’s "
                                  "statement is matched on.")
            bill_date = imp.imported_optional_date(mapped.get("billDate"), "Bill date",
                                                   imp.parse_imported_expiry)
            if not bill_date:
                raise bad_request("Bill date is missing.")
            due_date = imp.imported_optional_date(mapped.get("dueDate"), "Due date",
                                                  imp.parse_imported_expiry)
            total = imp.parse_imported_amount(mapped.get("totalAmount"))
            if total is None or total <= 0:
                raise bad_request("Bill amount is missing, zero or could not be read.")
            paid = imp.parse_imported_amount(mapped.get("paidAmount")) or 0
            if paid < 0 or paid > total:
                raise bad_request(f"Paid amount {imp.js_number(paid)} is not between zero and "
                                  f"the bill total {imp.js_number(total)}.")
            code = (imp.nullable_trimmed(mapped.get("supplierCode")) or "").lower()
            name = (imp.nullable_trimmed(mapped.get("supplierName")) or "").lower()
            supplier_id = (by_code.get(code) if code else None) \
                or (by_name.get(name) if name else None)
            if not supplier_id:
                raise bad_request("No matching supplier — give a supplier code or a name exactly "
                                  "as it appears in the supplier master.")
            with engine.connect() as conn:
                if repo.find_supplier_bill(conn, tenant, supplier_id, bill_no):
                    result["successCount"] += 1
                    continue
            with write_tx(engine) as conn:
                bill = money.create_bill(conn, request, user, {
                    "supplierId": supplier_id, "supplierBillNo": bill_no, "billDate": bill_date,
                    "dueDate": due_date, "subtotal": total, "taxableValue": total,
                    "totalAmount": total,
                    "notes": imp.nullable_trimmed(mapped.get("notes"))
                    or "Opening balance migrated from the previous system."}, opening=True)
            if paid > 0:
                with write_tx(engine) as conn:
                    money.create_payment(conn, request, user, {
                        "supplierId": supplier_id, "paymentDate": bill_date,
                        "method": "Adjustment", "amount": paid,
                        "notes": f"Migrated part-payment against {bill_no}.",
                        "allocations": [{"billId": bill["id"], "amount": paid}]})
            result["createdCount"] += 1
            result["successCount"] += 1
        except Exception as error:
            _fail(result, row.number, _message(error, "Row could not be imported."))
    return result


# ------------------------------------------------------------------ distributor invoices

def _gstin_key(value) -> str:
    return "".join(imp.cell_text(value).split()).upper()


def _resolve_supplier(row: dict, form_supplier, by_gstin: dict):
    """(supplier, None) or (None, message)."""
    gstin = _gstin_key(row.get("supplierGstin"))
    named = imp.cell_text(row.get("supplierName")).strip()
    if form_supplier:
        if not gstin:
            return form_supplier, None
        form_gstin = _gstin_key(form_supplier["gstin"])
        if form_gstin and form_gstin != gstin:
            return None, (f"This row's supplier GSTIN {gstin} does not match "
                          f"{form_supplier['name']} (GSTIN {form_gstin}). Choose the right "
                          "supplier or correct the file.")
        owner = by_gstin.get(gstin)
        if not form_gstin and owner and owner["id"] != form_supplier["id"]:
            return None, (f"This row's supplier GSTIN {gstin} belongs to {owner['name']}, "
                          f"not {form_supplier['name']}.")
        return form_supplier, None
    if not gstin:
        return None, ("No supplier was chosen and this row carries no supplier GSTIN — choose the "
                      "supplier on the form, or add a GSTIN column to the file.")
    if gstin not in by_gstin:
        suffix = f" ({named})" if named else ""
        return None, (f"No supplier with GSTIN {gstin}{suffix} is in the supplier master — add "
                      "it there, then re-run this file.")
    if by_gstin[gstin] is None:
        return None, (f"More than one supplier in the master carries GSTIN {gstin} — fix the "
                      "supplier master, or choose the supplier on the form.")
    return by_gstin[gstin], None


def _bill_line_figures(qty, rate, discount, scheme) -> tuple[float, float]:
    def share(value):
        return min(100, max(0, value or 0)) / 100

    qty, rate = max(0, qty or 0), max(0, rate or 0)
    gross = round2(qty * rate)
    scheme_off = round2(gross * share(scheme))
    after = round2(gross - scheme_off)
    discount_off = round2(after * share(discount))
    unit = round2(rate * (1 - share(scheme)) * (1 - share(discount)))
    return unit, round2(after - discount_off)


def import_supplier_invoice(engine, request: Request, filename: str, data: bytes, user,
                            options: dict) -> dict:
    tenant = user.tenant_id
    rows = imp.parse_import_rows(filename, data, imp.SUPPLIER_INVOICE_SPEC)
    index = imp.build_alias_index(imp.SUPPLIER_INVOICE_ALIASES)
    mapped_rows = []
    for position, row in enumerate(rows):
        number = row.number or position + 2
        try:
            mapped_rows.append({**imp.read_supplier_invoice_row(row, index), "__row": number})
        except Exception as error:
            mapped_rows.append({"__row": number, "__error": str(error) or "Failed to read row."})
    result = imp.import_result(receipts=[])

    with engine.connect() as conn:
        listed = [{**s, "id": str(s["id"])} for s in repo.active_suppliers(conn, tenant)]
        catalogue = repo.medicine_catalogue(conn, tenant)
    by_gstin = {}
    for supplier in listed:
        key = _gstin_key(supplier["gstin"])
        if key:
            by_gstin[key] = None if key in by_gstin else supplier
    form_supplier = None
    if options.get("supplierId"):
        form_supplier = next((s for s in listed if s["id"] == options["supplierId"].lower()), None)
        if not form_supplier:
            raise bad_request("Supplier does not exist in tenant scope.")

    attributed = []
    for row in mapped_rows:
        if isinstance(row.get("__error"), str):
            _fail(result, int(row["__row"] or 0), row["__error"])
            continue
        supplier, message = _resolve_supplier(row, form_supplier, by_gstin)
        if message:
            _fail(result, int(row["__row"] or 0), message)
            continue
        attributed.append((supplier, row))

    # One group per supplier, then per invoice number (blank numbers share one group).
    per_supplier: dict = {}
    for supplier, row in attributed:
        per_supplier.setdefault(supplier["id"], (supplier, []))[1].append(row)
    groups = []
    for supplier, grouped in per_supplier.values():
        invoices: dict = {}
        for row in grouped:
            key = imp.cell_text(row.get("supplierInvoiceNo")).strip() or "__unnamed__"
            invoices.setdefault(key, []).append(row)
        groups += [(supplier, None if key == "__unnamed__" else key, members)
                   for key, members in invoices.items()]

    for supplier, invoice_no, members in groups:
        if invoice_no:
            with engine.connect() as conn:
                already = repo.find_goods_receipt(conn, tenant, supplier["id"], invoice_no)
            if already:
                for row in members:
                    _fail(result, int(row["__row"] or 0),
                          f"Invoice {invoice_no} from {supplier['name']} was already received as "
                          f"{already['code']}; skipped so the stock is not added twice.")
                continue
        numbers, items = [], []
        for row in members:
            number = int(row["__row"] or 0)
            try:
                items.append(_invoice_line(row, catalogue))
                numbers.append(number)
            except Exception as error:
                _fail(result, number, _message(error, "Failed to read row."))
        if not items:
            continue
        invoice_date = next((d for d in (imp.parse_imported_date(r.get("supplierInvoiceDate"))
                                         for r in members) if d), None)
        dto = {"supplierId": supplier["id"], "supplierInvoiceNo": invoice_no,
               "supplierInvoiceDate": invoice_date, "warehouseId": options.get("warehouseId"),
               "pharmacyId": options.get("pharmacyId"), "notes": f"Imported from {filename}",
               "items": items}
        try:
            with write_tx(engine) as conn:
                receipt = receiving.receive_direct(conn, request, user, dto)
            result["successCount"] += len(items)
            result["createdCount"] += 1
            if receipt.get("goodsReceiptCode"):
                result["receipts"].append(receipt["goodsReceiptCode"])
        except Exception as error:
            message = _message(error, f"Invoice {invoice_no or '(no number)'} could not be "
                                      "received.")
            for number in numbers:
                _fail(result, number, message)
    return result


def _invoice_line(row: dict, catalogue: list) -> dict:
    name = imp.scalar_text(row.get("medicineName")).strip()
    match = match_medicine(name, None, catalogue)
    if not match:
        raise bad_request(f'"{name}" is not in the item master — add it, then re-run this file.')
    batch_no = imp.scalar_text(row.get("batchNo")).strip()
    expiry = imp.imported_optional_date(row.get("expiryDate"), "Expiry", imp.parse_imported_expiry)
    imp.imported_optional_date(row.get("supplierInvoiceDate"), "Invoice date")
    qty = imp.parse_imported_amount(row.get("qty"))
    free = max(0, math.trunc(imp.parse_imported_amount(row.get("freeQty")) or 0))
    if not batch_no or not expiry or qty is None or qty < 0 or math.trunc(qty) + free <= 0:
        raise bad_request("Batch, expiry and a quantity (or free quantity) are all required on a "
                          "receipt line.")
    charged = math.trunc(qty)
    bill_rate = imp.parse_imported_amount(row.get("purchaseRate"))
    if charged > 0 and not (bill_rate is not None and bill_rate > 0):
        raise bad_request(
            f"Rate for {name} must be more than zero for the {charged} charged. Goods supplied "
            "free go in the free quantity, not at rate 0.")
    bill_rate = bill_rate or 0
    discount = imp.parse_imported_amount(row.get("discountPercent"))
    scheme = imp.parse_imported_amount(row.get("schemePercent"))
    unit, amount = _bill_line_figures(charged, bill_rate, discount, scheme)
    mrp_pack = imp.parse_imported_amount(row.get("mrp"))
    pack = max(1, math.trunc(float(match["unitsPerPurchaseUnit"] or 0)) or 1)
    return {"medicineId": str(match["id"]), "batchNo": batch_no, "expiryDate": expiry,
            "qty": charged, "freeQty": free, "unitPrice": unit if unit > 0 else bill_rate,
            "mrp": round2(mrp_pack / pack) if mrp_pack is not None and mrp_pack > 0 else None,
            "amount": amount, "billRate": bill_rate, "discountPercent": discount,
            "schemePercent": scheme}
