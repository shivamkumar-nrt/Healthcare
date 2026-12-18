"""The pricing steps the quote, held bills and checkout share."""

from sqlalchemy.engine import Connection

from app.core import pharmacy_gst as gst
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import fetch_all, fetch_one
from app.core.pharmacy_values import num, round2, utc_today


def _active(conn, table: str, where: str, **params) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {table} WHERE {where} AND "deletedAt" IS NULL LIMIT 1',
                     **params)


def _with_branch_address(profile: dict, branch: dict | None) -> dict:
    street = ((branch or {}).get("street") or "").strip()
    if not street:
        return profile
    return {**profile, "addressLine": street,
            "city": (branch.get("city") or "").strip() or profile["city"],
            "pincode": (branch.get("zip") or "").strip() or profile["pincode"]}


def gst_profile(conn: Connection, tenant: str, branch_id=None) -> dict | None:
    """resolveGstProfile: the branch's own, else the clinic's, else one of the same state."""
    table = "pharmacy_gst_profiles"
    if branch_id:
        own = _active(conn, table, '"tenantId" = :t AND "branchId" = :b AND "isActive"',
                      t=tenant, b=branch_id)
        if own:
            return own
    wide = _active(conn, table, '"tenantId" = :t AND "branchId" IS NULL AND "isActive"', t=tenant)
    if not branch_id:
        return wide
    branch = _active(conn, "branches", 'id = :b AND "tenantId" = :t', t=tenant, b=branch_id)
    if wide:
        return _with_branch_address(wide, branch)
    state = ((branch or {}).get("state") or "").strip().lower()
    if not state:
        return None
    same = fetch_one(
        conn, 'SELECT p.* FROM pharmacy_gst_profiles p LEFT JOIN branches o ON o.id = p."branchId"'
              ' AND o."deletedAt" IS NULL WHERE p."tenantId" = :t AND p."isActive"'
              " AND LOWER(TRIM(COALESCE(o.state, p.state, ''))) = :s"
              ' AND p."deletedAt" IS NULL ORDER BY p."createdAt" LIMIT 1', t=tenant, s=state)
    return _with_branch_address(same, branch) if same else None


def tax_rates(conn: Connection, tenant: str, hsn_codes) -> dict:
    codes = list(dict.fromkeys(c.strip() for c in hsn_codes if c and c.strip()))
    out: dict = {}
    if not codes:
        return out
    for row in fetch_all(conn, 'SELECT * FROM pharmacy_tax_rates WHERE "tenantId" = :t'
                               ' AND "hsnCode" = ANY(:codes) AND "isActive"'
                               ' AND "deletedAt" IS NULL ORDER BY "effectiveFrom" DESC',
                         t=tenant, codes=codes):
        out.setdefault(row["hsnCode"], []).append({
            "ratePercent": num(row["ratePercent"]), "cessPercent": num(row["cessPercent"]),
            "effectiveFrom": str(row["effectiveFrom"])[:10], "isExempt": row["isExempt"]})
    return out


def tax_context(conn: Connection, tenant: str, medicines: dict, branch_id=None,
                buyer_gstin=None, invoice_date: str | None = None) -> dict:
    profile = gst_profile(conn, tenant, branch_id)
    supplier = (profile or {}).get("stateCode")
    if supplier is None:
        supplier = gst.state_from_gstin((profile or {}).get("gstin"))
    return {"profile": profile, "invoiceDate": invoice_date or utc_today(),
            "isInterState": gst.inter_state(supplier, gst.state_from_gstin(buyer_gstin)),
            "rates": tax_rates(conn, tenant, [m.get("hsnCode") for m in medicines.values()])}


def medicines(conn: Connection, tenant: str, items: list) -> dict:
    """resolvePosMedicines: every line names an active item of this clinic."""
    ids = list(dict.fromkeys(str(i["medicineId"]).lower() for i in items))
    rows = fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t'
                           ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     t=tenant, ids=ids)
    found = {str(r["id"]): r for r in rows if r["isActive"]}
    if len(found) != len(ids):
        raise bad_request("One or more medicines are invalid for tenant scope.")
    return found


def batch_prices(conn: Connection, tenant: str, items: list) -> dict:
    ids = list(dict.fromkeys(str(i["batchId"]).lower() for i in items if i.get("batchId")))
    if not ids:
        return {}
    return {str(r["id"]): r for r in fetch_all(
        conn, 'SELECT id, mrp, "sellingPrice" FROM pharmacy_medicine_batches'
              ' WHERE "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', t=tenant, ids=ids)}


def _invoice(catalogue: dict, items: list, discount_percent: float, context: dict,
             prices: dict) -> dict:
    lines, mrp_total = [], 0.0
    profile = context["profile"] or {}
    for index, item in enumerate(items):
        medicine = catalogue.get(str(item["medicineId"]).lower())
        if not medicine:
            continue
        qty = item["qty"]
        batch = prices.get(str(item["batchId"]).lower()) if item.get("batchId") else None
        mrp = num(batch["mrp"]) if batch and num(batch["mrp"]) > 0 else num(medicine.get("mrp"))
        selling = num(batch["sellingPrice"]) if batch and num(batch["sellingPrice"]) > 0 \
            else num(medicine.get("sellingPrice"))
        mrp_total = round2(mrp_total + mrp * qty) if mrp_total is not None and mrp > 0 else None
        hsn = (medicine.get("hsnCode") or "").strip() or None
        rate = gst.resolve_rate(context["rates"].get(hsn, []), context["invoiceDate"]) if hsn else None
        if not rate:
            percent, cess = num(medicine.get("gstPercent")), 0
        elif rate["isExempt"]:
            percent, cess = 0, 0
        else:
            percent, cess = rate["ratePercent"], rate["cessPercent"]
        inclusive = bool(profile.get("priceIncludesGst")) \
            or (medicine.get("taxType") or "").strip().lower() == "inclusive"
        unit, includes = gst.mrp_safe(selling, mrp, percent, cess, inclusive)
        own = min(100, max(0, float(item.get("discountPercent") or 0)))
        lines.append({"lineId": index, "hsnCode": hsn, "qty": qty, "unitPrice": unit,
                      "ratePercent": percent, "cessPercent": cess,
                      "discountAmount": round2(unit * qty * (own / 100)),
                      "priceIncludesGst": includes})
    gross = sum(round2(x["unitPrice"] * x["qty"]) for x in lines)
    percent = min(100, max(0, discount_percent))
    return gst.invoice(lines, context["isInterState"], round2(gross * percent / 100),
                       profile.get("roundToRupee", True), mrp_total)


def totals(catalogue: dict, items: list, discount_percent, context: dict, delivery_charge=0,
           prices: dict | None = None) -> dict:
    """computePosTotals."""
    bill = _invoice(catalogue, items, float(discount_percent or 0), context, prices or {})
    delivery = round2(max(0, float(delivery_charge or 0)))
    tax = gst.delivery_tax(delivery, (context["profile"] or {}).get("deliveryChargeGstPercent"),
                           context["isInterState"])
    return {"subtotal": bill["grossAmount"],
            "gstAmount": round2(bill["taxAmount"] + tax["amount"]),
            "discountAmount": bill["discountAmount"], "deliveryCharge": delivery,
            "deliveryTax": tax, "totalAmount": round2(bill["invoiceTotal"] + delivery),
            "itemCount": sum(int(i["qty"]) for i in items), "gst": bill}


# ------------------------------------------------------------------ which branches bill here

def branch_modes(conn: Connection, tenant: str) -> dict:
    """loadBranchPharmacyModes: {branchId: (mode, operatorId)}."""
    clinic = fetch_one(conn, 'SELECT "pharmacyMode"::text AS mode, "pharmacyOperatorId" AS op'
                             ' FROM tenants WHERE id = :t AND "deletedAt" IS NULL', t=tenant)
    out: dict = {}
    if not clinic:
        return out
    for branch in fetch_all(conn, 'SELECT id, "pharmacyMode"::text AS mode, "pharmacyOperatorId"'
                                  ' AS op FROM branches WHERE "tenantId" = :t'
                                  ' AND "deletedAt" IS NULL', t=tenant):
        source = branch if branch["mode"] else clinic
        mode = source["mode"] if source["mode"] in ("off", "external") else "internal"
        operator = str(source["op"]) if mode == "external" and source["op"] else None
        out[str(branch["id"])] = (mode, operator)
    return out


def assert_internal_branch(conn: Connection, tenant: str, branch_id=None,
                           pharmacy_id=None) -> None:
    if not branch_id and not pharmacy_id:
        return
    modes = branch_modes(conn, tenant)
    closed = {i for i, (mode, _) in modes.items() if mode != "internal"}
    if not closed:
        return
    counter = None
    if pharmacy_id:
        row = _active(conn, "pharmacy_locations", 'id = :i AND "tenantId" = :t',
                      i=pharmacy_id, t=tenant)
        counter = str(row["branchId"]) if row and row["branchId"] else None
    named = str(branch_id).lower() if branch_id else None
    closed_id = named if named in closed else (counter if counter in closed else None)
    if not closed_id:
        return
    operator_id = modes[closed_id][1]
    operator = _active(conn, "tenants", "id = :i", i=operator_id) if operator_id else None
    if operator:
        raise bad_request(f"{operator['name']} runs the pharmacy at this branch, so the hospital's"
                          " pharmacy cannot bill here. Change it under Administration → Pharmacy.")
    raise bad_request("The hospital does not run a pharmacy at this branch. Change it under"
                      " Administration → Pharmacy.")
