"""TenantPharmacyService: the sales register, dashboard, export, one bill and its invoice."""

import base64
from functools import reduce

from sqlalchemy.engine import Connection

from app.core import pharmacy_gst as gst
from app.core import pharmacy_pos_view as view
from app.core.pharmacy_common import entity, with_costs
from app.core.pharmacy_core2 import js
from app.core.pharmacy_values import num, round2, utc_today
from app.common.filters.errors import not_found
from app.common.guards.auth import User
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_pos_register.repository import pharmacy_pos_register_repository as repo
from app.modules.pharmacy_pos_register.entity.pharmacy_pos_register_entity import LICENCES, LINE_AMOUNTS, TREND


def _find(conn: Connection, tenant: str, query: dict) -> list:
    """buildPosSalesQuery, newest first."""
    return repo.find_sales(conn, tenant, query)


def _return_totals(conn: Connection, tenant: str, ids: list) -> dict:
    return {str(r["saleId"]): r for r in repo.return_totals(conn, tenant, ids)} if ids else {}


def _returned_items(conn: Connection, tenant: str, ids: list) -> dict:
    out: dict = {}
    if not ids:
        return out
    for row in repo.returned_item_rows(conn, tenant, ids):
        out.setdefault(str(row["saleId"]), []).append(
            {"medicineName": row["medicineName"], "qty": num(row["qty"])})
    return out


def list_sales(conn: Connection, user: User, query: dict) -> list:
    tenant = user.tenant_id
    sales = _find(conn, tenant, query)
    ids = [str(s["id"]) for s in sales]
    flags = view.history_flags(conn, tenant, sales)
    tenders = view.tender_shares(conn, tenant, sales)
    totals = _return_totals(conn, tenant, ids)
    items = _returned_items(conn, tenant, ids)
    patients = view.patient_map(conn, [s["patientId"] for s in sales])
    out = []
    for sale in sales:
        key = str(sale["id"])
        returns = totals.get(key) or {}
        returned = round2(returns.get("returned"))
        out.append({
            **view.summary(sale, patients.get(str(sale["patientId"])), flags.get(key),
                           tenders.get(key)),
            "returnedAmount": returned,
            "returnRefundedAmount": round2(returns.get("refunded")),
            "returnAdjustedAmount": round2(returns.get("adjusted")),
            "netAmount": round2(num(sale["totalAmount"]) - returned),
            "returnedItems": items.get(key, [])})
    return out


def get_sale(conn: Connection, user: User, sale_id: str) -> dict:
    sale = repo.find_sale(conn, user.tenant_id, sale_id)
    if not sale:
        raise not_found("POS sale not found.")
    return view.detail(conn, user.tenant_id, sale)


# ------------------------------------------------------------------ dashboard

def _add(values) -> float:
    """JavaScript's plain left-to-right addition (sum() compensates, which differs)."""
    return reduce(lambda a, b: a + b, values, 0)


def _returns(conn: Connection, tenant: str, query: dict) -> list:
    rows = repo.return_rows(conn, tenant, query)
    notes: dict = {}
    for r in rows:
        note = notes.setdefault(str(r["id"]), {
            "noteDate": r["noteDate"], "totalAmount": num(r["totalAmount"]),
            "refundedAmount": num(r["refundedAmount"]), "returnedMargin": 0})
        qty, sold = num(r["qty"]), num(r["soldQty"])
        revenue = (num(r["soldSubtotal"]) - num(r["soldDiscount"])) * qty / sold if sold > 0 \
            else num(r["taxableValue"])
        note["returnedMargin"] = round2(note["returnedMargin"] + revenue
                                        - qty * num(r["purchasePrice"]))
    return list(notes.values())


def dashboard(conn: Connection, user: User, query: dict) -> dict:
    tenant = user.tenant_id
    sales = _find(conn, tenant, query)
    items: dict = {}
    for item in view.sale_items(conn, [s["id"] for s in sales]):
        items.setdefault(item["saleId"], []).append(item)
    medicines = view.medicine_map(conn, tenant, [i["medicineId"] for v in items.values()
                                                 for i in v])

    def cost(item):
        return num(item["qty"]) * num((medicines.get(str(item["medicineId"])) or {})
                                      .get("purchasePrice"))

    held = repo.held_bill_count(conn, tenant, query)
    returns = _returns(conn, tenant, query)

    own = [s for s in sales if s["kind"] == "Sale"]
    gross = _add(num(s["totalAmount"]) for s in own)
    refunded = _add(n["refundedAmount"] for n in returns)
    discounts = _add(num(s["discountAmount"]) for s in own)
    taxes = _add(num(s["gstAmount"]) for s in own)
    taxable = reduce(lambda a, s: a + num(s["subtotal"]) - num(s["discountAmount"]), own, 0)
    cogs = _add(_add(cost(i) for i in items.get(s["id"], [])) for s in own)
    profit = taxable - cogs - _add(n["returnedMargin"] for n in returns)
    adjustments = _add(num(s["totalAmount"]) for s in sales if s["kind"] == "Adjustment")
    return_total = _add(n["totalAmount"] for n in returns)
    net = gross - adjustments - return_total

    methods: dict = {}
    customers: dict = {}
    trend: dict = {}
    best: dict = {}
    for sale in sales:
        amount = num(sale["totalAmount"])
        for bucket, key in ((methods, sale["paymentMethod"]), (customers, sale["customerType"])):
            state = bucket.setdefault(key, {"label": key, "count": 0, "amount": 0})
            state["count"] += 1
            state["amount"] += amount
        day = trend.setdefault(str(sale["createdAt"])[:10], dict.fromkeys(TREND, 0))
        lines = items.get(sale["id"], [])
        if sale["kind"] == "Adjustment":
            day["adjustmentTotal"] += amount
        else:
            spent = _add(cost(i) for i in lines)
            margin = num(sale["subtotal"]) - num(sale["discountAmount"]) - spent
            day["grossSales"] += amount
            day["totalDiscountGiven"] += num(sale["discountAmount"])
            day["totalTaxPaid"] += num(sale["gstAmount"])
            day["costOfGoodsSold"] += spent
            day["profitAmount"] += max(margin, 0)
            day["lossAmount"] += max(-margin, 0)
            day["billCount"] += 1
        day["netSales"] = day["grossSales"] - day["adjustmentTotal"] - day["returnTotal"]
        for item in lines:
            medicine = medicines.get(str(item["medicineId"])) or {}
            value, spent = num(item["totalAmount"]), cost(item)
            row = best.setdefault(str(item["medicineId"]), {
                "medicineId": str(item["medicineId"]), "medicineName": item["medicineName"],
                "qty": 0, "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
                "amount": 0, "costAmount": 0, "profitAmount": 0, "lossAmount": 0})
            row["qty"] += num(item["qty"])
            row["amount"] += value
            row["costAmount"] += spent
            row["profitAmount"] += max(value - spent, 0)
            row["lossAmount"] += max(-(value - spent), 0)
    for note in returns:
        day = trend.setdefault(note["noteDate"], dict.fromkeys(TREND, 0))
        day["returnTotal"] += note["totalAmount"]
        day["netSales"] = day["grossSales"] - day["adjustmentTotal"] - day["returnTotal"]
        margin = day["profitAmount"] - day["lossAmount"] - note["returnedMargin"]
        day["profitAmount"], day["lossAmount"] = max(margin, 0), max(-margin, 0)

    data = {
        "kpis": {"grossSales": gross, "totalSaleAmount": net,
                 "collectedAmount": _add(num(s["paidAmount"]) for s in own) - refunded,
                 "dueAmount": _add(num(s["dueAmount"]) for s in own),
                 "totalDiscountGiven": discounts, "totalTaxPaid": taxes, "costOfGoodsSold": cogs,
                 "profitAmount": max(profit, 0), "lossAmount": max(-profit, 0),
                 "adjustmentTotal": adjustments, "returnTotal": return_total, "netSales": net,
                 "billCount": len(own),
                 "averageBillValue": net / len(own) if own else 0, "heldBillCount": held},
        "paymentMethodBreakdown": list(methods.values()),
        "customerTypeBreakdown": list(customers.values()),
        "trend": [{"date": k, **v} for k, v in sorted(trend.items())],
        "topMedicines": sorted(best.values(), key=lambda r: -r["qty"])[:5],
    }
    return with_costs(conn, user, data)


# ------------------------------------------------------------------ export

def _cell(value) -> str:
    text = str(value)
    if "," in text or '"' in text or "\n" in text:
        return '"' + text.replace('"', '""') + '"'
    return text


def _figure(value) -> str:
    return js(value)


def export(conn: Connection, user: User, query: dict) -> dict:
    sales = _find(conn, user.tenant_id, query)
    tenders = view.tender_shares(conn, user.tenant_id, sales)
    rows = [["Code", "Date", "Type", "Customer", "Customer Type", "Payment Method", "Branch Id",
             "Bill Count", "Subtotal", "GST", "Discount", "Total", "Paid", "Due",
             "Payment Status", "Prescription Linked"]]
    for sale in sales:
        shares = tenders.get(str(sale["id"]), [])
        method = " + ".join(f"{s['method']} {s['amount']:.2f}" for s in shares) \
            if len(shares) > 1 else sale["paymentMethod"]
        rows.append([sale["code"], iso_utc(sale["createdAt"]), sale["kind"], sale["customerName"],
                     sale["customerType"], method, sale["branchId"] or "", sale["itemCount"],
                     _figure(sale["subtotal"]), _figure(sale["gstAmount"]),
                     _figure(sale["discountAmount"]), _figure(sale["totalAmount"]),
                     _figure(sale["paidAmount"]), _figure(sale["dueAmount"]),
                     sale["paymentStatus"] or "Paid", "Yes" if sale["prescriptionId"] else "No"])
    csv = "\n".join(",".join(_cell(c) for c in row) for row in rows)
    return {"fileName": f"pharmacy-pos-sales-{utc_today()}.csv", "contentType": "text/csv",
            "base64": base64.b64encode(csv.encode()).decode()}


# ------------------------------------------------------------------ invoice

def _row(conn: Connection, table: str, tenant: str, row_id) -> dict:
    return (repo.find_row(conn, table, tenant, row_id) if row_id else None) or {}


def invoice(conn: Connection, user: User, sale_id: str) -> dict:
    """loadSaleInvoice: every figure read from the stored bill."""
    tenant = user.tenant_id
    sale = repo.find_sale(conn, tenant, sale_id)
    if not sale:
        raise not_found("POS sale not found.")
    items = view.sale_items(conn, [sale["id"]])
    medicines = view.medicine_map(conn, tenant, [i["medicineId"] for i in items])
    shares = view.tender_shares(conn, tenant, [sale])[str(sale["id"])]
    branding = repo.branding_of(conn, tenant) or {}
    profile = _row(conn, "pharmacy_gst_profiles", tenant, sale["gstProfileId"])
    branch = _row(conn, "branches", tenant, sale["branchId"])
    counter = _row(conn, "pharmacy_locations", tenant, sale["pharmacyId"])
    patient = view.patient_map(conn, [sale["patientId"]]).get(str(sale["patientId"])) or {}

    lines = []
    for index, item in enumerate(items):
        medicine = medicines.get(str(item["medicineId"])) or {}
        batch = _row(conn, "pharmacy_medicine_batches", tenant, item["batchId"])
        lines.append({
            "serial": index + 1,
            "medicineName": " ".join(p for p in (item["medicineName"], item["strength"]) if p),
            "batchNo": item["batchNo"],
            "expiryDate": str(item["expiryDate"]) if item["expiryDate"] else None,
            "hsnCode": (item["hsnCode"] or "").strip() or None,
            "packSize": medicine.get("packSize") or None,
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
            "qty": num(item["qty"]),
            "mrp": num(batch.get("mrp")) or num(medicine.get("mrp")) or num(item["unitPrice"]),
            "rate": num(item["unitPrice"]), "taxableValue": num(item["taxableValue"]),
            **{k: num(item[k]) for k in LINE_AMOUNTS}})
    summary = gst.hsn_summary([{
        "hsnCode": x["hsnCode"], "qty": x["qty"], "taxableValue": x["taxableValue"],
        "ratePercent": x["gstPercent"], "cgst": x["cgstAmount"], "sgst": x["sgstAmount"],
        "igst": x["igstAmount"], "cessAmount": x["cessAmount"], "lineTotal": x["totalAmount"]}
        for x in lines])

    delivery = gst.delivery_tax(num(sale["deliveryCharge"]), num(sale["deliveryGstPercent"]),
                                bool(sale["isInterState"]))
    goods = {key: round2(num(sale[f"{key}Amount"]) - delivery[key])
             for key in ("cgst", "sgst", "igst")}
    flags = view.history_flags(conn, tenant, [sale]).get(str(sale["id"]), {})

    def first(*values):
        return next((v.strip() for v in values if v and v.strip()), None)

    paid = num(sale["paidAmount"])
    shown = entity(sale)
    return {
        "saleId": str(sale["id"]), "invoiceNumber": sale["invoiceNumber"], "code": sale["code"],
        "invoiceDate": str(sale["invoiceDate"]) if sale["invoiceDate"] else None,
        "financialYear": sale["financialYear"], "issuedAt": shown["createdAt"],
        "counterName": counter.get("name"),
        "supplier": {
            "legalName": profile.get("legalName"), "tradeName": profile.get("tradeName"),
            "gstin": sale["supplierGstin"] if sale["supplierGstin"] is not None
            else profile.get("gstin"),
            "stateCode": sale["supplierStateCode"] if sale["supplierStateCode"] is not None
            else profile.get("stateCode"),
            "address": ", ".join(profile[k] for k in ("addressLine", "city", "state", "pincode")
                                 if profile.get(k)) or None,
            "drugLicenses": [profile[k] for _, k in LICENCES if profile.get(k)],
            "drugLicenceForms": [{"form": form, "number": profile[k].strip()}
                                 for form, k in LICENCES if (profile.get(k) or "").strip()],
            "terms": gst.invoice_terms(profile),
            "phone": first(counter.get("phone"), branch.get("phone")),
            "email": first(counter.get("email"), branch.get("email")),
            "cin": profile.get("cin"), "upiId": profile.get("upiId"),
            "brandColor": branding.get("primaryColor"),
        },
        "buyer": {"name": sale["customerName"], "mobile": sale["customerMobile"],
                  "gstin": sale["buyerGstin"],
                  "placeOfSupplyStateCode": sale["placeOfSupplyStateCode"],
                  "isRegistered": bool(sale["buyerGstin"]),
                  "patientNumber": patient.get("patientNumber")},
        "pharmacist": {"name": sale["pharmacistName"],
                       "registrationNo": sale["pharmacistRegistrationNo"]},
        "prescriber": {"name": sale["doctorName"],
                       "registrationNo": sale["doctorRegistrationNo"]},
        "lines": lines, "hsnSummary": summary,
        "totals": {
            "grossAmount": num(sale["subtotal"]), "discountAmount": num(sale["discountAmount"]),
            "taxableValue": num(sale["taxableValue"]), "cgstAmount": goods["cgst"],
            "sgstAmount": goods["sgst"], "igstAmount": goods["igst"],
            "cessAmount": num(sale["cessAmount"]),
            "taxAmount": round2(goods["cgst"] + goods["sgst"] + goods["igst"]
                                + num(sale["cessAmount"])),
            "roundOffAmount": num(sale["roundOffAmount"]),
            "deliveryCharge": num(sale["deliveryCharge"]),
            "deliveryGstPercent": num(sale["deliveryGstPercent"]),
            "deliveryGstAmount": num(sale["deliveryGstAmount"]),
            "invoiceTotal": num(sale["totalAmount"]),
            "amountInWords": gst.amount_in_words(num(sale["totalAmount"])),
        },
        "payment": {"method": view.tender_label(shares, sale["paymentMethod"]),
                    "paidAmount": paid, "dueAmount": num(sale["dueAmount"]),
                    "status": sale["paymentStatus"],
                    "tenders": shares or ([{"method": sale["paymentMethod"], "amount": paid}]
                                          if paid > 0 else [])},
        "isInterState": bool(sale["isInterState"]),
        "isAdjusted": flags.get("hasAdjustments", False) or num(sale["editCount"]) > 0,
        "remark": (sale["notes"] or "").strip() or None,
    }
