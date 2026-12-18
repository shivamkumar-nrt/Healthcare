"""HSN audit, stock valuation, tax rates and the GST billing identity."""

import math
from datetime import UTC, datetime

from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.core.branches import resolve_scope
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import (assert_record_branch, entity, find, insert,
                                      journal, num, update)
from app.core.pharmacy_hsn import CATALOGUE, check_hsn, find_entry
from app.modules.pharmacy_core_medicines.service.pharmacy_core_medicines_service import round2
from app.modules.pharmacy_core_tax.repository import pharmacy_core_tax_repository as repo
from app.modules.pharmacy_core_tax.entity.pharmacy_core_tax_entity import BASES, PROFILES, RATES, TRIMMED



def hsn_audit(conn, tenant_id: str) -> dict:
    medicines = repo.active_medicines(conn, tenant_id)
    mismatches, malformed = [], []
    for m in medicines:
        code = (m["hsnCode"] or "").strip()
        entry = find_entry(code)
        charged = num(m["gstPercent"])
        if entry and charged != entry["suggestedGstRate"]:
            expected = entry["suggestedGstRate"]
            other = next((c for c in CATALOGUE if c["suggestedGstRate"] == charged
                          and c["kind"] != entry["kind"]), None)
            start = f"Billed at {charged}% under a {expected}% heading. "
            mismatches.append({
                "medicineId": str(m["id"]), "medicineName": m["name"], "medicineCode": m["code"],
                "category": m["category"], "hsnCode": code, "chargedGstRate": charged,
                "expectedGstRate": expected, "headingDescription": entry["description"],
                "suggestion": start + (
                    f"A {other['kind'].lower()} at {charged}% usually sits on {other['code']}"
                    f" — {other['description']}." if other else
                    "Check which of the two is wrong before the next return is filed.")})
        check = check_hsn(m["hsnCode"])
        if not check["valid"]:
            malformed.append({
                "medicineId": str(m["id"]), "medicineName": m["name"], "medicineCode": m["code"],
                "hsnCode": m["hsnCode"] or "", "problem": check["message"]})
    mismatches.sort(key=lambda row: row["medicineName"].casefold())
    return {"checkedCount": len(medicines), "mismatches": mismatches, "malformed": malformed,
            "totals": {"mismatchCount": len(mismatches), "malformedCount": len(malformed)}}


# ------------------------------------------------------------------ valuation

def _location_quantities(conn, tenant_id: str, query: dict) -> dict | None:
    """What each batch holds at the named place or branch; None reads the batch totals."""
    pharmacy, warehouse = query.get("pharmacyId"), query.get("warehouseId")
    branch = None if pharmacy or warehouse else query.get("branchId")
    if not (pharmacy or warehouse or branch):
        return None
    rows = repo.stock_by_batch(conn, tenant_id, pharmacy, warehouse, branch)
    return {str(r["batchId"]): num(r["qty"]) for r in rows if num(r["qty"]) != 0}


def _value(item: dict) -> dict:
    batches = [b for b in item["batches"] if b["stockQty"] > 0]
    quantity = sum(b["stockQty"] for b in batches)
    costed = [b for b in batches if b["unitCost"] > 0]
    costed_quantity = sum(b["stockQty"] for b in costed)
    average = (sum(b["stockQty"] * b["unitCost"] for b in costed) / costed_quantity
               if costed_quantity > 0 else item["currentPurchasePrice"])
    remaining, fifo = quantity, 0
    for batch in sorted(batches, key=lambda b: b["receivedAt"] or "", reverse=True):
        if remaining <= 0:
            break
        take = min(remaining, batch["stockQty"])
        fifo += take * batch["unitCost"]
        remaining -= take
    return {
        "medicineId": item["medicineId"], "medicineName": item["medicineName"],
        "medicineCode": item["medicineCode"], "category": item["category"], "stockQty": quantity,
        "salesUnitLabel": item["salesUnitLabel"], "purchaseUnitLabel": item["purchaseUnitLabel"],
        "unitsPerPurchaseUnit": item["unitsPerPurchaseUnit"],
        "weightedAverageUnitCost": num(math.floor(average * 10000 + 0.5) / 10000),
        "values": {
            "BatchActual": round2(sum(b["stockQty"] * b["unitCost"] for b in batches)),
            "WeightedAverage": round2(quantity * average), "Fifo": round2(fifo),
            "Replacement": round2(quantity * item["currentPurchasePrice"])},
        "hasUncostedStock": costed_quantity < quantity}


def valuation(conn, tenant_id: str, query: dict) -> dict:
    batches = repo.valuation_batches(conn, tenant_id)
    places = None
    if stock.pos_settings(conn, tenant_id)["enableMultiplePharmacies"] is True:
        places = _location_quantities(conn, tenant_id, query)
    items: dict = {}
    for b in batches:
        key = str(b["id"])
        if query.get("category") and b["category"] != query["category"]:
            continue
        if places is not None and key not in places:
            continue
        item = items.setdefault(str(b["medicineId"]), {
            "medicineId": str(b["medicineId"]), "medicineName": b["name"],
            "medicineCode": b["code"], "category": b["category"],
            "salesUnitLabel": b["salesUnitLabel"] or None,
            "purchaseUnitLabel": b["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, int(b["unitsPerPurchaseUnit"] or 1)),
            "currentPurchasePrice": num(b["current"]), "batches": []})
        item["batches"].append({
            "stockQty": places.get(key, 0) if places is not None else num(b["stockQty"]),
            "unitCost": num(b["purchasePrice"]),
            "receivedAt": local_iso(b["receivedAt"])[:10] if b["receivedAt"] else None})
    rows = [row for row in map(_value, items.values()) if row["stockQty"] > 0]
    rows.sort(key=lambda r: -r["values"]["BatchActual"])
    totals = {basis: round2(sum(r["values"][basis] for r in rows)) for basis in BASES}
    spread = max(totals.values()) - min(totals.values())
    anchor = totals["BatchActual"]
    return {"rows": rows, "totals": totals, "itemCount": len(rows),
            "stockQty": sum(r["stockQty"] for r in rows),
            "uncostedItemCount": sum(1 for r in rows if r["hasUncostedStock"]),
            "basisSpreadPercent": num(math.floor(spread / anchor * 10000 + 0.5) / 100)
            if anchor > 0 else 0}


# ------------------------------------------------------------------ tax rates

def _rate(row: dict, current: dict, effective=None) -> dict:
    return {
        "id": str(row["id"]), "hsnCode": row["hsnCode"], "description": row["description"],
        "ratePercent": num(row["ratePercent"]), "cessPercent": num(row["cessPercent"]),
        "isExempt": row["isExempt"], "effectiveFrom": effective or str(row["effectiveFrom"]),
        "isActive": row["isActive"], "isCurrent": current.get(row["hsnCode"]) == row["id"],
        "notes": row["notes"]}


def list_rates(conn, tenant_id: str, query: dict) -> list:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    if (query.get("hsnCode") or "").strip():
        where.append('"hsnCode" = :h')
        params["h"] = query["hsnCode"].strip()
    if not query.get("includeInactive"):
        where.append('"isActive"')
    rows = repo.tax_rates(conn, where, params)
    as_of = (query.get("asOf") or "").strip() or str(datetime.now(UTC).date())
    current: dict = {}
    for row in rows:
        if str(row["effectiveFrom"]) <= as_of:
            current.setdefault(row["hsnCode"], row["id"])
    out = [_rate(row, current) for row in rows]
    return [r for r in out if r["isCurrent"]] if query.get("asOf") else out


def create_rate(conn, user: User, dto: dict) -> dict:
    code = dto["hsnCode"].strip()
    if not code:
        raise bad_request("HSN code is required.")
    effective = dto["effectiveFrom"]
    if repo.rate_exists(conn, user.tenant_id, code, effective):
        raise bad_request(f"A rate for HSN {code} effective {effective} already exists.")

    def given(key, fallback):
        return fallback if dto.get(key) is None else dto[key]

    row = insert(conn, RATES, {
        "tenantId": user.tenant_id, "hsnCode": code,
        "description": (dto.get("description") or "").strip() or None,
        "ratePercent": dto["ratePercent"], "cessPercent": given("cessPercent", 0),
        "isExempt": given("isExempt", False), "effectiveFrom": effective, "isActive": True,
        "notes": (dto.get("notes") or "").strip() or None})
    # The saved object keeps the date text exactly as it was sent.
    return _rate(row, {}, effective)


def update_rate(conn, user: User, rate_id: str, dto: dict) -> dict:
    row = find(conn, RATES, user.tenant_id, rate_id, lock=True)
    if not row:
        raise not_found("Tax rate not found")
    patch = {key: (dto[key] or "").strip() or None for key in ("description", "notes") if key in dto}
    if "isActive" in dto:
        patch["isActive"] = dto["isActive"]
    return _rate(update(conn, RATES, row, patch), {})


# ------------------------------------------------------------------ GST profiles

def _profile(conn, tenant_id: str, where: str, **params) -> dict | None:
    return repo.find_profile(conn, tenant_id, where, **params)


def _with_address(profile: dict, branch: dict | None) -> dict:
    street = ((branch or {}).get("street") or "").strip()
    if not street:
        return profile
    return {**profile, "addressLine": street,
            "city": (branch["city"] or "").strip() or profile["city"],
            "pincode": (branch["zip"] or "").strip() or profile["pincode"]}


def get_profile(conn, tenant_id: str, branch_id: str | None) -> dict | None:
    """resolveGstProfile: the branch's own, the clinic-wide one, or one in the same state."""
    if branch_id:
        own = _profile(conn, tenant_id, '"branchId" = :b', b=branch_id)
        if own:
            return entity(own)
    wide = _profile(conn, tenant_id, '"branchId" IS NULL')
    if not branch_id:
        return entity(wide)
    branch = find(conn, "branches", tenant_id, branch_id)
    if wide:
        return entity(_with_address(wide, branch))
    state = ((branch or {}).get("state") or "").strip().lower()
    if not state:
        return None
    same = repo.profile_in_state(conn, tenant_id, state)
    return entity(_with_address(same, branch)) if same else None


def list_profiles(conn, tenant_id: str) -> list:
    rows = repo.profiles(conn, tenant_id)
    branches = {str(r["id"]): entity(r) for r in repo.branches(conn, tenant_id)}
    return [{**entity(r), "branch": branches.get(str(r["branchId"]))} for r in rows]


def save_profile(conn, request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    branch_id = dto.get("branchId")
    if branch_id:
        if not find(conn, "branches", tenant, branch_id):
            raise bad_request("Branch not found for this tenant.")
        assert_record_branch(conn, user, branch_id)
    elif not resolve_scope(conn, user).tenant_wide:
        raise forbidden("Only a clinic-wide user can set the default billing identity.")
    existing = repo.profile_for_update(conn, tenant, branch_id)

    def text_of(key):
        return (dto.get(key) or "").strip() or None

    def given(key, fallback):
        return fallback if dto.get(key) is None else dto[key]

    gstin = dto.get("gstin")
    digits = str(gstin or "").strip()[:2]
    state_code = (dto.get("stateCode") or "").strip() or (
        digits if len(digits) == 2 and all("0" <= c <= "9" for c in digits) else None)
    delivery = given("deliveryChargeGstPercent",
                     num(existing["deliveryChargeGstPercent"]) if existing else 0)
    values = {
        "tenantId": tenant, "branchId": branch_id, "legalName": dto["legalName"].strip(),
        **{key: text_of(key) for key in TRIMMED},
        "gstin": (gstin or "").strip().upper() or None, "stateCode": state_code,
        "cin": (dto.get("cin") or "").strip().upper() or None,
        "invoicePrefix": (dto.get("invoicePrefix") or "").strip().upper() or "INV",
        "priceIncludesGst": given("priceIncludesGst", False),
        "roundToRupee": given("roundToRupee", True), "hsnDigits": given("hsnDigits", 4),
        "deliveryChargeGstPercent": delivery,
        "eInvoiceEnabled": given("eInvoiceEnabled", False), "isActive": given("isActive", True)}
    if existing:
        action = "UPDATE"
        saved = update(conn, PROFILES, existing, values)
    else:
        action = "CREATE"
        saved = insert(conn, PROFILES, values)
    shown = entity(saved)
    if existing:  # a new row is read back after the insert; an updated one keeps the number
        shown["deliveryChargeGstPercent"] = delivery
    # NestJS assigns onto the loaded row before journalling, so old and new are the same.
    journal(conn, request, user, action, "pharmacy_gst_profile", saved["id"],
            shown if existing else None, shown)
    return shown
