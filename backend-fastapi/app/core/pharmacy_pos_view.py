"""How POS bills and held bills serialise, and the checks a counter write starts with."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_pos_price as price
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import entity, fetch_all, fetch_one, find, insert
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import num, round2
from app.common.interceptors.response import iso_utc
from app.core.tenants import is_operator


def _text(value):
    return None if value is None else str(value)


def medicine_map(conn: Connection, tenant: str, ids) -> dict:
    """The `items.medicine` relation: live rows only."""
    wanted = list({str(i) for i in ids})
    if not wanted:
        return {}
    return {str(r["id"]): r for r in fetch_all(
        conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t'
              ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=wanted)}


def patient_map(conn: Connection, ids) -> dict:
    wanted = list({str(i) for i in ids if i})
    if not wanted:
        return {}
    return {str(r["id"]): r for r in fetch_all(
        conn, 'SELECT * FROM patients WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=wanted)}


def item_response(item: dict, medicine: dict | None, returned: dict | None = None) -> dict:
    """toPosSaleItemResponse: a sold line (it has `taxableValue`) or a held one."""
    medicine = medicine or {}
    qty, unit, gst = num(item["qty"]), num(item["unitPrice"]), num(item["gstPercent"])
    sold = "taxableValue" in item
    out = {}
    if sold:
        out = {k: num(item[k]) for k in ("discountPercent", "discountAmount", "taxableValue",
                                         "cgstAmount", "sgstAmount", "igstAmount")}
        out["packSize"] = medicine.get("packSize") or None
        out["returnedQty"] = (returned or {}).get(str(item["id"]), 0)
    expiry = item.get("expiryDate")
    return {**out, "id": str(item["id"]), "medicineId": str(item["medicineId"]),
            "batchId": _text(item.get("batchId")),
            "batchNo": item.get("batchNo"), "expiryDate": _text(expiry),
            "hsnCode": item.get("hsnCode"), "medicineCode": item["medicineCode"],
            "medicineName": item["medicineName"], "strength": item.get("strength"), "qty": qty,
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
            "unitPrice": unit, "gstPercent": gst,
            "subtotal": num(item["subtotal"]) if sold else unit * qty,
            "gstAmount": num(item["gstAmount"]) if sold else unit * qty * gst / 100,
            "totalAmount": num(item["totalAmount"]) if sold else unit * qty}


# ------------------------------------------------------------------ tenders

def tender_shares(conn: Connection, tenant: str, sales: list) -> dict:
    """loadTenderShares: {saleId: [{method, amount}]}, net of refunds."""
    if not sales:
        return {}
    rows = fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_payments WHERE "tenantId" = :t'
                           ' AND "saleId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt"', t=tenant, ids=[str(s["id"]) for s in sales])
    out = {}
    for sale in sales:
        methods: dict = {}
        for row in rows:
            if str(row["saleId"]) != str(sale["id"]):
                continue
            method = (row["method"] or "").strip() or "Other"
            amount = round2(row["amount"])
            if sale["kind"] == "Adjustment":
                net = round2(-amount)
            elif row["entryType"] in ("Refund", "Return refund"):
                net = round2(-abs(amount))
            else:
                net = amount
            methods[method] = round2(methods.get(method, 0) + net)
        out[str(sale["id"])] = [{"method": m, "amount": a} for m, a in methods.items()
                                if abs(a) >= 0.005]
    return out


def tender_label(shares: list, fallback) -> str:
    if len(shares) > 1:
        return " + ".join(s["method"] for s in shares)
    return shares[0]["method"] if shares else (fallback or "")


# ------------------------------------------------------------------ bills

_SUMMARY_NUMBERS = ("subtotal", "gstAmount", "discountAmount", "discountPercent", "totalAmount",
                    "dueAmount", "itemCount", "walletAmount", "deliveryCharge",
                    "deliveryGstPercent", "deliveryGstAmount", "creditAdjustedAmount",
                    "editCount")
_SUMMARY_PLAIN = ("code", "kind", "customerType", "customerName", "customerMobile",
                  "paymentMethod", "invoiceNumber", "buyerGstin", "lastEditReason",
                  "cancelReason")
_SUMMARY_IDS = ("id", "parentSaleId", "branchId", "pharmacyId", "patientId", "consultationId",
                "prescriptionId")


def summary(sale: dict, patient: dict | None, flags: dict | None = None,
            tenders: list | None = None) -> dict:
    """toPosSaleSummaryResponse."""
    shown = entity(sale)
    paid = num(sale["paidAmount"])
    flags = flags or {}
    return {
        **{k: _text(sale[k]) for k in _SUMMARY_IDS},
        **{k: sale[k] for k in _SUMMARY_PLAIN},
        **{k: num(sale[k]) for k in _SUMMARY_NUMBERS},
        "patientNumber": (patient or {}).get("patientNumber"),
        "tenders": tenders or ([{"method": sale["paymentMethod"], "amount": paid}]
                               if paid > 0 else []),
        "paymentLabel": tender_label(tenders or [], sale["paymentMethod"]),
        "paidAmount": paid, "paymentStatus": sale["paymentStatus"] or "Paid",
        "createdAt": shown["createdAt"], "updatedAt": shown["updatedAt"],
        "lastEditedAt": shown["lastEditedAt"], "cancelledAt": shown["cancelledAt"],
        "invoiceDate": _text(sale["invoiceDate"]),
        "hasAdjustments": flags.get("hasAdjustments", False) or num(sale["editCount"]) > 0,
        "hasReturns": flags.get("hasReturns", False),
        "hasCreditNotes": flags.get("hasCreditNotes", False),
        "statusLabel": flags.get("statusLabel") or sale["kind"],
        "originalItemCount": flags["originalItemCount"] if "originalItemCount" in flags
        else num(sale["itemCount"]),
    }


def _movement(row: dict, medicine: dict | None) -> dict:
    medicine = medicine or {}
    unit = num(row["unitPrice"])
    qty = -num(row["quantity"]) if row["referenceType"] == "POS Return" else num(row["quantity"])
    gst = num(medicine.get("gstPercent"))
    subtotal = unit * abs(qty)
    tax = subtotal * gst / 100
    return {"id": str(row["id"]), "medicineId": str(row["medicineId"]),
            "batchId": _text(row.get("batchId")), "batchNo": row.get("batchNo"),
            "expiryDate": None, "hsnCode": medicine.get("hsnCode"),
            "medicineCode": medicine.get("code") or "",
            "medicineName": medicine.get("name") or "Unknown medicine",
            "strength": medicine.get("strength"), "qty": qty,
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
            "unitPrice": unit, "gstPercent": gst, "subtotal": subtotal, "gstAmount": tax,
            "totalAmount": subtotal + tax}


def history_flags(conn: Connection, tenant: str, sales: list) -> dict:
    """loadPosSaleHistoryFlags: what the stock ledger and the returns say happened."""
    ids = [str(s["id"]) for s in sales]
    if not ids:
        return {}
    noted = {str(r["saleId"]) for r in fetch_all(
        conn, 'SELECT DISTINCT "saleId" FROM pharmacy_credit_notes WHERE "tenantId" = :t'
              ' AND "saleId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)}
    rows = fetch_all(conn, 'SELECT * FROM pharmacy_stock_transactions WHERE "tenantId" = :t'
                           ' AND "referenceId" = ANY(:ids) AND "referenceType"::text IN'
                           " ('POS Sale', 'POS Return') AND \"deletedAt\" IS NULL"
                           ' ORDER BY "createdAt"', t=tenant, ids=ids)
    medicines = medicine_map(conn, tenant, [r["medicineId"] for r in rows])
    out = {}
    for sale in sales:
        own = [r for r in rows if str(r["referenceId"]) == str(sale["id"])]
        # JavaScript compares whole milliseconds.
        stamps = [iso_utc(r["createdAt"]) for r in own]
        first = min((s for r, s in zip(own, stamps) if r["referenceType"] == "POS Sale"),
                    default=None)
        original = [_movement(r, medicines.get(str(r["medicineId"])))
                    for r, s in zip(own, stamps) if r["referenceType"] == "POS Sale" and s == first]
        groups: dict = {}
        for row, stamp in zip(own, stamps):
            if stamp != first:
                groups.setdefault((stamp, row["notes"] or ""), []).append(row)
        events = []
        for (stamp, _), group in groups.items():
            items = [_movement(r, medicines.get(str(r["medicineId"]))) for r in group]
            events.append({"label": "Returned" if all(i["qty"] < 0 for i in items)
                           else "Adjusted", "createdAt": stamp, "items": items})
        returned = any(i["qty"] < 0 for e in events for i in e["items"])
        if sale["kind"] == "Adjustment":
            label = "Adjustment"
        elif returned and num(sale["itemCount"]) == 0:
            label = "Returned"
        else:
            label = "Adjusted" if events else "Sale"
        out[str(sale["id"])] = {
            "originalItems": original,
            "originalItemCount": sum(i["qty"] for i in original), "adjustments": events,
            "hasAdjustments": bool(events), "hasReturns": returned,
            "hasCreditNotes": str(sale["id"]) in noted, "statusLabel": label}
    return out


def sale_items(conn: Connection, sale_ids: list) -> list:
    if not sale_ids:
        return []
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" ='
                           ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     ids=[str(i) for i in sale_ids])


def returned_by_item(conn: Connection, tenant: str, sale_id) -> dict:
    """returnedQtyBySaleItem."""
    return {str(r["saleItemId"]): num(r["qty"]) for r in fetch_all(
        conn, 'SELECT i."saleItemId", SUM(i.qty) AS qty FROM pharmacy_credit_note_items i'
              ' JOIN pharmacy_credit_notes n ON n.id = i."creditNoteId" AND n."deletedAt" IS NULL'
              ' WHERE i."tenantId" = :t AND n."saleId" = :s AND i."deletedAt" IS NULL'
              ' GROUP BY i."saleItemId"', t=tenant, s=sale_id)}


def detail(conn: Connection, tenant: str, sale: dict, *, history: bool = True) -> dict:
    """toPosSaleDetailResponse; `history` False is the response built inside a write."""
    flags = history_flags(conn, tenant, [sale]).get(str(sale["id"])) if history else None
    items = sale_items(conn, [sale["id"]])
    medicines = medicine_map(conn, tenant, [i["medicineId"] for i in items])
    returned = returned_by_item(conn, tenant, sale["id"]) if history else None
    patient = patient_map(conn, [sale["patientId"]]).get(str(sale["patientId"]))
    return {
        **summary(sale, patient, flags, tender_shares(conn, tenant, [sale])[str(sale["id"])]),
        "items": [item_response(i, medicines.get(str(i["medicineId"])), returned) for i in items],
        "originalItems": (flags or {}).get("originalItems", []),
        "adjustments": (flags or {}).get("adjustments", []),
    }


# ------------------------------------------------------------------ settings

def pos_settings_response(row: dict, supply_mode: str) -> dict:
    """toPosSettingsResponse."""
    window = row["salesReturnWindowDays"]
    window = 30 if window is None else min(max(int(window), 0), 365)

    def positive(key, fallback):
        return fallback if row[key] is None else num(row[key])

    return {
        "id": str(row["id"]), "tenantId": str(row["tenantId"]),
        **{k: row[k] for k in (
            "invoicePrefix", "receiptHeaderText", "receiptFooterText", "taxLabel",
            "defaultPaymentMethod", "holdBillExpiryMinutes", "requireAdjustmentReason",
            "enforceScheduleRx", "receiptFormat", "enableMultiplePharmacies", "warehouseMode")},
        "defaultTaxPercent": num(row["defaultTaxPercent"]),
        "defaultDiscountPercent": num(row["defaultDiscountPercent"]),
        "salesReturnWindowDays": window,
        **{k: positive(k, 90) for k in ("nearExpiryDaysMedicine", "nearExpiryDaysCosmeceutical",
                                         "nearExpiryDaysConsumable")},
        **{k: row[k] is True for k in ("allowNegativeStockWarningOnly", "allowWalkInDueBilling",
                                       "allowRefillHomeDelivery", "warehouseManagementEnabled")},
        "invoiceTemplate": row["invoiceTemplate"] or "classic",
        "showHsnSummary": row["showHsnSummary"] is not False,
        "quantityDisplay": row["quantityDisplay"] or "both",
        "grnPrefix": "GRN-" if row["grnPrefix"] is None else row["grnPrefix"],
        "grnStartNumber": positive("grnStartNumber", 1),
        "grnYearlySeries": bool(row["grnYearlySeries"]),
        "grnBranchSeries": bool(row["grnBranchSeries"]),
        "loyaltyEnabled": bool(row["loyaltyEnabled"]),
        "loyaltyRupeesPerPoint": positive("loyaltyRupeesPerPoint", 100),
        "loyaltyPointValue": positive("loyaltyPointValue", 1),
        "loyaltyMinRedeemPoints": positive("loyaltyMinRedeemPoints", 0),
        **{k: _text(row[k]) for k in ("defaultWarehouseId", "defaultPharmacyId", "hubPharmacyId")},
        "stockSupplyMode": supply_mode,
    }


# ------------------------------------------------------------------ prescriptions source

def prescription_source(conn: Connection, tenant: str) -> dict:
    """resolvePrescriptionSource: whose prescriptions this pharmacy fills."""
    row = fetch_one(conn, 'SELECT id, type::text AS type, "hostTenantId" FROM tenants'
                          ' WHERE id = :t AND "deletedAt" IS NULL', t=tenant)
    if not is_operator(row):
        closed = [i for i, (mode, _) in price.branch_modes(conn, tenant).items()
                  if mode != "internal"]
        return {"tenantId": tenant, "hostBranchIds": None, "closedBranchIds": closed}
    host = str(row["hostTenantId"])
    served = [i for i, (_, op) in price.branch_modes(conn, host).items() if op == str(tenant)]
    return {"tenantId": host, "hostBranchIds": served, "closedBranchIds": []}


def branch_served(source: dict, branch_id) -> bool:
    branch = str(branch_id) if branch_id else None
    if source["hostBranchIds"] is None:
        return not (branch and branch in source["closedBranchIds"])
    return bool(branch) and branch in source["hostBranchIds"]


# ------------------------------------------------------------------ counter writes

def assert_pos_context(conn: Connection, request: Request, user: User, body: dict) -> None:
    """assertPosContext."""
    tenant = user.tenant_id
    pharmacy_id, branch_id = body.get("pharmacyId"), body.get("branchId")
    if pos_settings(conn, tenant)["enableMultiplePharmacies"] and not pharmacy_id:
        raise bad_request("Active pharmacy is required when multiple pharmacies are enabled.")
    if branch_id:
        resolve_branch_for_write(conn, user, branch_id)
    price.assert_internal_branch(conn, tenant, branch_id, pharmacy_id)
    if pharmacy_id:
        counter = find(conn, "pharmacy_locations", tenant, pharmacy_id)
        if not counter or not counter["isActive"]:
            raise bad_request("Pharmacy must belong to tenant scope.")
        if branch_id and str(counter["branchId"]) != str(branch_id).lower():
            raise bad_request("Selected pharmacy must belong to the selected branch.")
    patient_id = body.get("patientId")
    if patient_id and not fetch_one(
            conn, 'SELECT id FROM patient_tenant_links WHERE "patientId" = :p AND "tenantId" = :t'
                  ' AND "deletedAt" IS NULL', p=patient_id, t=tenant) \
            and not _link_hospital_patient(conn, user, body):
        raise bad_request("Patient must belong to tenant scope.")


def _link_hospital_patient(conn: Connection, user: User, body: dict) -> bool:
    """An outside operator serves a hospital patient through their prescription only."""
    consultation, prescription_id = body.get("consultationId"), body.get("prescriptionId")
    if not body.get("patientId") or not (consultation or prescription_id):
        return False
    source = prescription_source(conn, user.tenant_id)
    if not source["hostBranchIds"]:
        return False
    column = "appointmentId" if consultation else "id"
    row = fetch_one(
        conn, 'SELECT p."patientId", a."branchId" FROM appointment_prescriptions p JOIN'
              ' appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
              f' WHERE p."tenantId" = :t AND p."{column}" = :v AND p."deletedAt" IS NULL',
        t=source["tenantId"], v=consultation or prescription_id)
    if not row or str(row["patientId"]) != str(body["patientId"]).lower() \
            or not branch_served(source, row["branchId"]):
        return False
    insert(conn, "patient_tenant_links", {
        "patientId": body["patientId"], "tenantId": user.tenant_id, "createdBy": user.id,
        "updatedBy": user.id})
    return True
