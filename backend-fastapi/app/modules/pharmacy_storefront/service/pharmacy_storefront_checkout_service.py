"""The parts of TenantPharmacyService the storefront calls: GST pricing of a bill, sellable
stock, and holding and releasing a reservation.

Payment links and customer messages are never sent from here.
"""

from datetime import datetime, timedelta

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.core.clock import now_local
from app.core.dto import humanize
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity, journal, next_code
from app.core.pharmacy_stock import batch_balances, fefo_key, pos_settings, sellable
from app.core.pharmacy_values import js_round, locale_key, num, round2, utc_today
from app.modules.pharmacy_storefront.repository import pharmacy_storefront_repository as repo
from app.modules.pharmacy_storefront.entity.pharmacy_storefront_entity import HOLDING  # noqa: F401  (re-exported)


def refuse(message: str):
    """A 400, worded the way NestJS's exception filter rewrites it."""
    return bad_request(humanize(message))


# --- the OTC gate ---------------------------------------------------------------

def is_otc(medicine: dict) -> bool:
    schedule = str(medicine.get("schedule") or "").strip().upper()
    if schedule.startswith("SCHEDULE") and schedule[8:9].isspace():
        schedule = schedule[8:].lstrip()
    return (schedule == "OTC" and medicine.get("prescriptionRequired") is not True
            and medicine.get("isNarcotic") is not True)


# --- GST ------------------------------------------------------------------------

def gst_profile(conn: Connection, tenant_id: str, branch_id) -> dict | None:
    """The branch's billing identity, else the clinic's, else one of the same state."""
    if branch_id:
        found = repo.gst_profile_of_branch(conn, tenant_id, branch_id)
        if found:
            return found
    clinic_wide = repo.gst_profile_clinic_wide(conn, tenant_id)
    if clinic_wide or not branch_id:
        return clinic_wide
    state = repo.branch_state(conn, tenant_id, branch_id)
    if not state:
        return None
    return repo.gst_profile_of_state(conn, tenant_id, state)


def pricing_terms(conn: Connection, tenant_id: str, branch_id) -> dict:
    profile = gst_profile(conn, tenant_id, branch_id) or {}
    return {"priceIncludesGst": bool(profile.get("priceIncludesGst", False)),
            "roundToRupee": profile.get("roundToRupee") is not False}


def _tax_rate(conn: Connection, tenant_id: str, medicine: dict, today: str) -> tuple[float, float]:
    """(GST %, cess %): the newest dated HSN rate, else the item's own percentage."""
    code = str(medicine.get("hsnCode") or "").strip()
    row = repo.tax_rate(conn, tenant_id, code, today) if code else None
    if not row:
        return max(0.0, num(medicine.get("gstPercent"))), 0.0
    if row["isExempt"]:
        return 0.0, 0.0
    return max(0.0, num(row["ratePercent"])), max(0.0, num(row["cessPercent"]))


def price_lines(conn: Connection, tenant_id: str, medicines: dict, items: list,
                profile: dict | None) -> tuple[list[float], float]:
    """computeGstInvoice for a bill with no discount, supplied within the state:
    (each line's total with tax, the bill's total after its round-off)."""
    profile = profile or {}
    today, totals, sub_total, mrp_total = utc_today(), [], [], 0.0
    for item in items:
        medicine = medicines[str(item["medicineId"])]
        qty = item["qty"]
        mrp = max(0.0, num(medicine.get("mrp")))
        price = max(0.0, num(medicine.get("sellingPrice")))
        mrp_total = round2(mrp_total + mrp * qty) if mrp_total is not None and mrp > 0 else None
        rate, cess = _tax_rate(conn, tenant_id, medicine, today)
        inclusive = bool(profile.get("priceIncludesGst")) or (
            str(medicine.get("taxType") or "").strip().lower() == "inclusive")
        # Never sold above the MRP printed on the pack.
        if inclusive:
            price = mrp if 0 < mrp < price else price
        elif 0 < mrp < round2(price * (1 + (rate + cess) / 100)):
            price, inclusive = mrp, True
        net = round2(price * qty)
        if rate == 0 and cess == 0:
            taxable, tax = net, 0.0
        else:
            taxable = round2(net / (1 + (rate + cess) / 100)) if inclusive else net
            cess_amount = round2(taxable * cess / 100)
            half = round2(taxable * rate / 100 / 2)
            tax = round2(half + half + cess_amount)
            if inclusive:
                taxable = round2(net - tax)
        totals.append(round2(taxable + tax))
        sub_total.append((taxable, tax))
    amount = round2(round2(sum(t for t, _ in sub_total)) + round2(sum(x for _, x in sub_total)))
    if profile.get("roundToRupee") is False:
        return totals, amount
    rounded = js_round(amount)
    if mrp_total is not None and rounded > mrp_total:
        rounded = max(0, int(amount // 1))
    return totals, round2(rounded)


def assert_internal_branch(conn: Connection, tenant_id: str, branch_id) -> None:
    """Refuses to bill at a branch whose pharmacy someone else runs, or that has none."""
    if not branch_id:
        return
    row = repo.branch_pharmacy_mode(conn, tenant_id, branch_id)
    if not row:
        return
    mode, operator = (row["bm"], row["bo"]) if row["bm"] else (row["tm"], row["tope"])
    if mode not in ("off", "external"):
        return
    name = repo.tenant_name(conn, operator) if mode == "external" and operator else None
    raise refuse(
        f"{name} runs the pharmacy at this branch, so the hospital's pharmacy cannot bill here."
        " Change it under Administration → Pharmacy." if name else
        "The hospital does not run a pharmacy at this branch. Change it under Administration →"
        " Pharmacy.")


def medicines_by_id(conn: Connection, tenant_id: str, ids: list) -> dict:
    rows = repo.medicines(conn, tenant_id, ids)
    return {str(row["id"]): row for row in rows}


def quote_total(conn: Connection, tenant_id: str, items: list, branch_id) -> float:
    """quotePosBill's total."""
    assert_internal_branch(conn, tenant_id, branch_id)
    ids = list(dict.fromkeys(item["medicineId"] for item in items))
    medicines = medicines_by_id(conn, tenant_id, ids)
    if sum(1 for m in medicines.values() if m["isActive"]) != len(ids):
        raise refuse("One or more medicines are invalid for tenant scope.")
    profile = gst_profile(conn, tenant_id, branch_id)
    if not str((profile or {}).get("gstin") or "").strip():
        missing = ("This branch has no GSTIN in its billing identity, so it cannot issue a tax"
                   " invoice. Add the GSTIN under Settings → Billing identity." if profile else
                   "This branch has no billing identity (GSTIN, address, drug licence), so it"
                   " cannot issue a tax invoice. Set it up under Settings → Billing identity.")
        raise refuse(missing)
    return price_lines(conn, tenant_id, medicines, items, profile)[1]


# --- stock ----------------------------------------------------------------------

def _reserved(conn: Connection, tenant_id: str, batch_ids: list) -> dict:
    rows = repo.reserved_rows(conn, tenant_id, batch_ids)
    return {str(r["batchId"]): num(r["qty"]) for r in rows}


def _batches(conn: Connection, tenant_id: str, medicine_ids: list) -> list[dict]:
    return repo.batches(conn, tenant_id, medicine_ids)


def sellable_quantities(conn: Connection, tenant_id: str, medicine_ids: list,
                        pharmacy_id) -> dict:
    """Units per medicine at the counter (or the batch totals), net of holds."""
    found = {str(i): 0 for i in medicine_ids}
    if not found:
        return found
    batches = _batches(conn, tenant_id, list(found))
    ids = [str(b["id"]) for b in batches]
    if not ids:
        return found
    balances = batch_balances(conn, tenant_id, ids, {
        "type": "pharmacy", "pharmacyId": str(pharmacy_id), "warehouseId": None}) \
        if pharmacy_id else None
    reserved = _reserved(conn, tenant_id, ids)
    for batch in batches:
        key = str(batch["id"])
        on_shelf = balances.get(key, 0) if balances is not None else num(batch["stockQty"])
        available = max(0, on_shelf - reserved.get(key, 0))
        if sellable(batch, available):
            found[str(batch["medicineId"])] += int(available)
    return found


def _allocate(conn: Connection, tenant_id: str, medicine: dict, qty: int, pharmacy_id) -> list:
    """First expiry, first out. [(batch, quantity)]."""
    batches = _batches(conn, tenant_id, [str(medicine["id"])])
    if not batches:
        raise refuse(f"{medicine['name']} has no batches on record. Receive stock before"
                     " dispensing.")
    ids = [str(b["id"]) for b in batches]
    reserved = _reserved(conn, tenant_id, ids)
    if pharmacy_id:
        held = batch_balances(conn, tenant_id, ids, {
            "type": "pharmacy", "pharmacyId": str(pharmacy_id), "warehouseId": None})
    else:
        held = {str(b["id"]): num(b["stockQty"]) for b in batches}
    available = {key: max(0, held.get(key, 0) - reserved.get(key, 0)) for key in ids}
    lines, remaining = [], qty
    for batch in sorted(batches, key=lambda b: (*fefo_key(b)[:2], locale_key(b["batchNo"]))):
        take = min(remaining, int(available[str(batch["id"])]))
        if take > 0 and sellable(batch, take):
            lines.append((batch, take))
            remaining -= take
    if remaining > 0:
        raise refuse(f"Insufficient stock for {medicine['name']}.")
    return lines


# --- reservations ---------------------------------------------------------------

def reserve(conn: Connection, request, actor: User, *, branch_id, pharmacy_id, patient_id: str,
            hold_hours: int, items: list, notes: str) -> tuple[dict, list]:
    """createStockReservation: allocate, price and hold the stock."""
    tenant = actor.tenant_id
    ids = list(dict.fromkeys(item["medicineId"] for item in items))
    medicines = medicines_by_id(conn, tenant, ids)
    if sum(1 for m in medicines.values() if m["isActive"]) != len(ids):
        raise refuse("One or more medicines are invalid for tenant scope.")
    counter = None
    if pos_settings(conn, tenant)["enableMultiplePharmacies"]:
        if not pharmacy_id:
            raise refuse("Active pharmacy is required when multiple pharmacies are enabled.")
        pharmacy = repo.find_pharmacy(conn, pharmacy_id, tenant)
        if not pharmacy:
            raise not_found("Pharmacy not found")
        if not pharmacy["isActive"]:
            raise refuse("Pharmacy must be active.")
        counter = str(pharmacy["id"])
    hours = min(max(hold_hours, 1), 24 * 30)

    lines = []
    for item in items:
        medicine = medicines[item["medicineId"]]
        lines += [(medicine, batch, qty)
                  for batch, qty in _allocate(conn, tenant, medicine, item["qty"], counter)]
    totals, total = price_lines(
        conn, tenant, medicines, [{"medicineId": str(m["id"]), "qty": q} for m, _, q in lines],
        gst_profile(conn, tenant, branch_id))
    code = next_code(conn, tenant, "RSV")
    patient = repo.patient_contact(conn, patient_id)
    values = {
        "tenantId": tenant, "code": code, "branchId": branch_id, "pharmacyId": pharmacy_id,
        "patientId": patient_id, "customerName": patient.get("fullName") or None,
        "customerMobile": patient.get("phone") or None, "reorderRequestId": None,
        "status": "Held", "expiresAt": now_local() + timedelta(hours=hours),
        "totalAmount": total, "paymentStatus": "not_requested", "notes": notes.strip() or None,
        "createdBy": actor.id,
    }
    reservation = repo.insert_reservation(conn, values)
    held = [repo.insert_reservation_item(conn, {
        "tenantId": tenant, "reservationId": reservation["id"], "medicineId": medicine["id"],
        "medicineCode": medicine["code"], "medicineName": medicine["name"], "batchId": batch["id"],
        "batchNo": batch["batchNo"], "expiryDate": batch["expiryDate"], "qty": qty,
        "unitPrice": num(medicine["sellingPrice"]), "amount": round2(totals[index]),
    }) for index, (medicine, batch, qty) in enumerate(lines)]
    journal(conn, request, actor, "CREATE", "pharmacy_stock_reservation", reservation["id"],
            None, entity(reservation))
    return reservation, held


def reservation_items(conn: Connection, tenant_id: str, reservation_ids: list) -> list[dict]:
    if not reservation_ids:
        return []
    return repo.reservation_items(conn, tenant_id, reservation_ids)


def release(conn: Connection, request, actor: User, reservation: dict, reason: str) -> dict:
    """releaseStockReservation. An open payment link is closed on our side only: the
    gateway is not called, and the link stays for Reconcile to settle."""
    tenant = actor.tenant_id
    if reservation["branchId"]:
        assert_branch_allowed(conn, actor, str(reservation["branchId"]))
    if reservation["status"] not in HOLDING:
        raise refuse(f"This reservation is already {reservation['status'].lower()}; there is"
                     " nothing left to release.")
    items = [entity(i) for i in reservation_items(conn, tenant, [reservation["id"]])]
    before = {**entity(reservation), "items": items}
    released_at: datetime = now_local()
    saved = repo.mark_released(conn, reservation["id"], tenant, released_at, reason)
    journal(conn, request, actor, "UPDATE", "pharmacy_stock_reservation", saved["id"], before,
            {**entity(saved), "items": items})
    repo.supersede_payment_links(conn, tenant, actor.id, saved["id"])
    return saved


def multiple_pharmacies(conn: Connection, tenant_id: str) -> bool:
    """A read only: a clinic without settings gets no row from the storefront."""
    return repo.multiple_pharmacies(conn, tenant_id)
