"""The patient portal's OTC storefront and the pharmacy's controls for it.
Port of PharmacyStorefrontService and PharmacyStorefrontPatientService."""

import json
import logging
import re

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden, not_found
from app.core.pharmacy_common import entity, journal, num
from app.core.pharmacy_values import js_round, round2
from app.common.guards.tenancy import resolve_subdomain
from app.modules.notifications.service import notifications_notices_service as notices
from app.modules.pharmacy_storefront.repository import pharmacy_storefront_repository as repo
from app.modules.pharmacy_storefront.service import pharmacy_storefront_checkout_service as checkout
from app.modules.pharmacy_storefront.entity.pharmacy_storefront_entity import (
    COUNTER_MESSAGE, HOLDING, MAX_LINE_QTY, NON_TENANT_HOSTS, PINCODE, SLUG)
from app.modules.pharmacy_storefront.service.pharmacy_storefront_checkout_service import is_otc, refuse

logger = logging.getLogger("klinivate")

# --- settings -------------------------------------------------------------------

def _settings(conn: Connection, tenant_id: str) -> dict | None:
    return repo.settings(conn, tenant_id)


def _settings_response(row: dict | None, multiple: bool) -> dict:
    source = row or {"enabled": False, "deliveryCharge": 0, "freeDeliveryAbove": None,
                     "minOrderValue": 0, "serviceablePincodes": [], "allowPickup": True,
                     "allowHomeDelivery": False, "holdHours": 48}
    branch, pharmacy = source.get("fulfilmentBranchId"), source.get("fulfilmentPharmacyId")
    free = source["freeDeliveryAbove"]
    return {
        "enabled": bool(source["enabled"]),
        "fulfilmentBranchId": str(branch) if branch else None,
        "fulfilmentPharmacyId": str(pharmacy) if pharmacy else None,
        "deliveryCharge": num(source["deliveryCharge"]),
        "freeDeliveryAbove": None if free is None else num(free),
        "minOrderValue": num(source["minOrderValue"]),
        "serviceablePincodes": list(source["serviceablePincodes"] or []),
        "allowPickup": bool(source["allowPickup"]),
        "allowHomeDelivery": bool(source["allowHomeDelivery"]),
        "holdHours": source["holdHours"],
        "notes": source.get("notes"),
        "multiplePharmacies": multiple,
        "updatedAt": entity(row)["updatedAt"] if row else None,
    }


def get_settings(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        return _settings_response(_settings(conn, tenant_id),
                                  checkout.multiple_pharmacies(conn, tenant_id))


def _pincodes(values: list) -> list[str]:
    valid, invalid = set(), []
    for raw in values:
        code = re.sub(r"\s+", "", str(raw))
        if not code:
            continue
        if PINCODE.fullmatch(code):
            valid.add(code)
        else:
            invalid.append(raw)
    if invalid:
        raise refuse("serviceablePincodes: not a 6-digit PIN code: " + ", ".join(invalid[:5]))
    return sorted(valid)


def update_settings(request: Request, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        multiple = checkout.multiple_pharmacies(conn, tenant)
        pincodes = _pincodes(body["serviceablePincodes"])
        branch = body.get("fulfilmentBranchId")
        pharmacy = body.get("fulfilmentPharmacyId")
        if pharmacy:
            found = repo.find_pharmacy_counter(conn, pharmacy, tenant)
            if not found:
                raise refuse("fulfilmentPharmacyId: that pharmacy counter does not exist.")
            if not found["isActive"]:
                raise refuse("fulfilmentPharmacyId: that pharmacy counter is inactive.")
            # The counter decides the branch, so stock is held and billed in one place.
            branch = str(found["branchId"])
        elif branch:
            if not repo.branch_exists(conn, branch, tenant):
                raise refuse("fulfilmentBranchId: that branch does not exist.")
        if not multiple:
            pharmacy = None
        if body["enabled"]:
            if not body["allowPickup"] and not body["allowHomeDelivery"]:
                raise refuse("allowPickup: offer pickup, home delivery or both before opening"
                             " the storefront.")
            if multiple and not pharmacy:
                raise refuse("fulfilmentPharmacyId: choose the counter that fulfils online"
                             " orders.")
        existing = _settings(conn, tenant)
        values = {
            "enabled": body["enabled"], "fulfilmentBranchId": branch,
            "fulfilmentPharmacyId": pharmacy, "deliveryCharge": body["deliveryCharge"],
            "freeDeliveryAbove": body.get("freeDeliveryAbove"),
            "minOrderValue": body["minOrderValue"], "serviceablePincodes": pincodes,
            "allowPickup": body["allowPickup"], "allowHomeDelivery": body["allowHomeDelivery"],
            "holdHours": int(body["holdHours"]),
            "notes": (body.get("notes") or "").strip() or None, "updatedBy": user.id,
        }
        if existing:
            # updatedAt stays: NestJS's save() writes the loaded value back.
            row = repo.update_settings(conn, existing["id"], values, json.dumps(pincodes))
            before = entity(existing)
            journal(conn, request, user, "UPDATE", "pharmacy_storefront_settings", row["id"],
                    before, {**before, **values})
        else:
            row = repo.insert_settings(conn, {
                "tenantId": tenant, "createdBy": user.id, **values,
                "serviceablePincodes": json.dumps(pincodes)})
            made = entity(row)
            # Columns with a database default read back as stored (numerics as text).
            journal(conn, request, user, "CREATE", "pharmacy_storefront_settings", row["id"],
                    None, {**values, **{k: made[k] for k in (
                        "tenantId", "createdBy", "id", "createdAt", "updatedAt", "deletedAt",
                        "deliveryCharge", "minOrderValue")}})
        return _settings_response(row, multiple)


# --- catalogue ------------------------------------------------------------------

def _counter_for_reads(settings: dict | None, multiple: bool):
    return settings["fulfilmentPharmacyId"] if multiple and settings else None


def staff_catalogue(engine: Engine, tenant_id: str, query: dict) -> tuple[list, dict, dict]:
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_staff_catalogue(conn, query, tenant_id)
        counter = _counter_for_reads(_settings(conn, tenant_id),
                                     checkout.multiple_pharmacies(conn, tenant_id))
        available = checkout.sellable_quantities(
            conn, tenant_id, [str(r["id"]) for r in rows], counter)
    items = []
    for row in rows:
        otc = is_otc(row)
        items.append({
            "id": str(row["id"]), "code": row["code"], "name": row["name"],
            "genericName": row["genericName"], "strength": row["strength"] or "",
            "dosageForm": row["dosageForm"], "packSize": row["packSize"] or "",
            "manufacturer": row["manufacturer"], "schedule": row["schedule"], "otc": otc,
            "onlineListed": bool(row["onlineListed"]),
            "notListableReason": None if otc else COUNTER_MESSAGE,
            "mrp": num(row["mrp"]), "sellingPrice": num(row["sellingPrice"]),
            "availableQty": available[str(row["id"])],
            "salesUnitLabel": row["salesUnitLabel"] or None,
            "purchaseUnitLabel": row["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, num(row["unitsPerPurchaseUnit"]) or 1),
            "updatedAt": entity(row)["updatedAt"],
        })
    return items, meta, links


def update_listing(request: Request, user: User, ids: list[str], listed: bool) -> dict:
    tenant = user.tenant_id
    unique = list(dict.fromkeys(ids))
    with request.app.state.engine.begin() as conn:
        medicines = list(checkout.medicines_by_id(conn, tenant, unique).values())
        if len(medicines) != len(unique):
            raise not_found("One or more items were not found.")
        if listed:
            refused = [m["name"] for m in medicines if not m["isActive"] or not is_otc(m)]
            if refused:
                more = f" and {len(refused) - 5} more" if len(refused) > 5 else ""
                raise refuse("Only active OTC items can be sold online. Not listed: "
                             f"{', '.join(refused[:5])}{more}.")
        changing = [m for m in medicines if bool(m["onlineListed"]) != listed]
        if changing:
            repo.set_listed(conn, listed, tenant, [str(m["id"]) for m in changing])
            for medicine in changing:
                journal(conn, request, user, "UPDATE", "pharmacy_medicine", medicine["id"],
                        {"onlineListed": not listed}, {"onlineListed": listed})
    return {"updated": len(changing), "listed": listed}


# --- orders, staff --------------------------------------------------------------

def _order_page(conn: Connection, query: dict, where: list, params: dict):
    return repo.order_page(conn, query, where, params)


def staff_orders(engine: Engine, tenant_id: str, query: dict) -> tuple[list, dict, dict]:
    with engine.connect() as conn:
        rows, reservations, meta, links = _order_page(
            conn, query, ['o."tenantId" = :t'], {"t": tenant_id})
    orders = []
    for row in rows:
        reservation = reservations.get(str(row["reservationId"])) or {}
        order = entity(row)
        orders.append({
            "id": order["id"], "reservationId": order["reservationId"],
            "code": reservation.get("code") or "",
            "customerName": reservation.get("customerName"), "fulfilment": order["fulfilment"],
            "deliveryAddress": order["deliveryAddress"], "pincode": order["pincode"],
            "status": reservation.get("status") or "Held",
            "paymentStatus": reservation.get("paymentStatus") or "not_requested",
            "subtotal": num(row["subtotal"]), "deliveryCharge": num(row["deliveryCharge"]),
            "totalAmount": num(row["totalAmount"]), "notes": order["notes"],
            "createdAt": order["createdAt"], "updatedAt": order["updatedAt"],
        })
    return orders, meta, links


def order_summary(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        rows = repo.order_summary_rows(conn, tenant_id)
    counts = {key.lower(): int(rows[key]["count"]) if key in rows else 0
              for key in ("Held", "Paid", "Collected", "Released", "Expired")}
    live = sum(float(rows[key]["value"]) for key in HOLDING if key in rows)
    value = js_round(live * 100) / 100
    return {**counts, "openValue": int(value) if value == int(value) else value}


# --- the patient ----------------------------------------------------------------

def scope(engine: Engine, request: Request, patient: User) -> User:
    """The patient acting at one of their own clinics, never one named only by the request."""
    with engine.connect() as conn:
        clinics = repo.patient_clinics(conn, patient.id)
    if not clinics:
        raise forbidden("You are not registered with a clinic.")
    host = (resolve_subdomain(request, request.app.state.settings.root_domains) or "")
    preferred = host.strip().lower()
    if not preferred or preferred in NON_TENANT_HOSTS:
        asked = (request.query_params.getlist("tenantSlug") or [""])[0].strip().lower()
        preferred = asked if SLUG.fullmatch(asked) else None
    clinic = next((c for c in clinics if c["slug"].lower() == preferred), None) if preferred \
        else clinics[0]
    if not clinic:
        raise forbidden("You are not registered with this clinic.")
    return User(patient.id, "PATIENT", str(clinic["id"]))


def _fulfilment(conn: Connection, tenant_id: str, settings: dict) -> dict:
    """The counter and branch an order is held against, checked now."""
    if not checkout.multiple_pharmacies(conn, tenant_id):
        branch = settings["fulfilmentBranchId"]
        return {"branchId": str(branch) if branch else None, "pharmacyId": None, "name": None}
    wanted = settings["fulfilmentPharmacyId"]
    pharmacy = repo.fulfilment_pharmacy(conn, wanted, tenant_id) if wanted else None
    if not pharmacy or not pharmacy["isActive"]:
        raise refuse("Online ordering is paused while the pharmacy updates its setup.")
    return {"branchId": str(pharmacy["branchId"]), "pharmacyId": str(pharmacy["id"]),
            "name": pharmacy["name"]}


def _pricing_branch(conn: Connection, tenant_id: str, settings: dict) -> tuple:
    """(branch whose GST profile prices the order, counter name); a paused counter
    still leaves the configured branch."""
    try:
        found = _fulfilment(conn, tenant_id, settings)
    except ApiError:
        branch = settings["fulfilmentBranchId"]
        return str(branch) if branch else None, None
    return found["branchId"], found["name"]


def storefront(engine: Engine, patient: User) -> dict:
    tenant = patient.tenant_id
    with engine.connect() as conn:
        settings = _settings(conn, tenant)
        if not settings or not settings["enabled"]:
            return {"enabled": False, "allowPickup": False, "allowHomeDelivery": False,
                    "deliveryCharge": 0, "freeDeliveryAbove": None, "minOrderValue": 0,
                    "restrictsPincodes": False, "holdHours": 0, "notes": None,
                    "pharmacyName": None, "roundToRupee": True}
        branch, name = _pricing_branch(conn, tenant, settings)
        terms = checkout.pricing_terms(conn, tenant, branch)
    free = settings["freeDeliveryAbove"]
    return {
        "enabled": True, "allowPickup": settings["allowPickup"],
        "allowHomeDelivery": settings["allowHomeDelivery"],
        "deliveryCharge": num(settings["deliveryCharge"]),
        "freeDeliveryAbove": None if free is None else num(free),
        "minOrderValue": num(settings["minOrderValue"]),
        "restrictsPincodes": bool(settings["serviceablePincodes"]),
        "holdHours": settings["holdHours"], "notes": settings["notes"], "pharmacyName": name,
        "roundToRupee": terms["roundToRupee"],
    }


def _require_open(conn: Connection, tenant_id: str) -> dict:
    settings = _settings(conn, tenant_id)
    if not settings or not settings["enabled"]:
        raise forbidden("Online ordering is not available at this clinic.")
    return settings


def patient_catalogue(engine: Engine, patient: User, query: dict) -> tuple[list, dict, dict]:
    tenant = patient.tenant_id
    with engine.connect() as conn:
        settings = _require_open(conn, tenant)
        rows, meta, links = repo.paginate_patient_catalogue(conn, query, tenant)
        counter = _counter_for_reads(settings, checkout.multiple_pharmacies(conn, tenant))
        available = checkout.sellable_quantities(
            conn, tenant, [str(r["id"]) for r in rows], counter)
        branch, _ = _pricing_branch(conn, tenant, settings)
        medicines = {str(r["id"]): r for r in rows}
        profile = checkout.gst_profile(conn, tenant, branch) if rows else None
        prices = checkout.price_lines(
            conn, tenant, medicines, [{"medicineId": key, "qty": 1} for key in medicines],
            profile)[0]
    unit = dict(zip(medicines, prices))
    return [{
        "id": key, "name": row["name"], "genericName": row["genericName"],
        "strength": row["strength"] or "", "dosageForm": row["dosageForm"],
        "packSize": row["packSize"] or "", "manufacturer": row["manufacturer"],
        "mrp": num(row["mrp"]), "sellingPrice": num(row["sellingPrice"]),
        "unitPriceInclTax": num(unit[key]), "inStock": available[key] > 0,
    } for key, row in medicines.items() if is_otc(row)], meta, links


def _patient_order(order: dict, reservation: dict, items: list) -> dict:
    """One line per medicine: the batches behind it are the pharmacy's business."""
    lines: dict = {}
    for item in items:
        key = str(item["medicineId"])
        line = lines.setdefault(key, {
            "medicineId": key, "medicineName": item["medicineName"], "qty": 0,
            "unitPrice": num(item["unitPrice"]), "amount": 0})
        line["qty"] += item["qty"]
        line["amount"] = js_round((line["amount"] + num(item["amount"])) * 100) / 100
        line["unitPrice"] = js_round(line["amount"] / line["qty"] * 100) / 100 \
            if line["qty"] > 0 else 0
    shown, held = entity(order), entity(reservation)
    status, payment = held["status"], held["paymentStatus"]
    return {
        "id": shown["id"], "code": held["code"], "status": status, "paymentStatus": payment,
        "paymentLinkUrl": held["paymentLinkUrl"]
        if status in HOLDING and payment == "pending" else None,
        "fulfilment": shown["fulfilment"], "deliveryAddress": shown["deliveryAddress"],
        "pincode": shown["pincode"], "items": list(lines.values()),
        "subtotal": num(order["subtotal"]), "deliveryCharge": num(order["deliveryCharge"]),
        "totalAmount": num(order["totalAmount"]), "notes": shown["notes"],
        "holdUntil": held["expiresAt"], "createdAt": shown["createdAt"],
        "canCancel": status == "Held" and payment != "paid",
    }


def place_order(request: Request, patient: User, body: dict) -> dict:
    engine = request.app.state.engine
    tenant = patient.tenant_id
    fulfilment = body["fulfilment"]
    with engine.connect() as conn:
        settings = _require_open(conn, tenant)
    if fulfilment == "pickup" and not settings["allowPickup"]:
        raise refuse("fulfilment: pickup is not offered by this pharmacy.")
    address = pincode = None
    if fulfilment == "delivery":
        if not settings["allowHomeDelivery"]:
            raise refuse("fulfilment: home delivery is not offered by this pharmacy.")
        address = (body.get("address") or "").strip() or None
        if not address:
            raise refuse("address: enter the delivery address.")
        pincode = re.sub(r"\s+", "", body.get("pincode") or "")
        served = settings["serviceablePincodes"] or []
        if not PINCODE.fullmatch(pincode) or (served and pincode not in served):
            raise refuse(f"pincode: the pharmacy does not deliver to {pincode or 'that PIN code'}"
                         " yet.")
    merged: dict = {}
    for item in body["items"]:
        merged[item["medicineId"]] = merged.get(item["medicineId"], 0) + int(item["qty"])
    lines = [{"medicineId": key, "qty": qty} for key, qty in merged.items()]
    if any(line["qty"] > MAX_LINE_QTY for line in lines):
        raise refuse(f"items: at most {MAX_LINE_QTY} of one item per online order.")

    with engine.connect() as conn:
        medicines = checkout.medicines_by_id(conn, tenant, list(merged))
        for line in lines:
            medicine = medicines.get(line["medicineId"])
            if not medicine or not medicine["isActive"]:
                raise refuse("items: one or more items are no longer available online.")
            # The schedule is law and is checked before the shop's own listing flag.
            if not is_otc(medicine):
                raise refuse(f"items: {medicine['name']} — {COUNTER_MESSAGE}.")
            if not medicine["onlineListed"]:
                raise refuse(f"items: {medicine['name']} is not available online.")
        place = _fulfilment(conn, tenant, settings)
        available = checkout.sellable_quantities(conn, tenant, list(merged), place["pharmacyId"])
        for line in lines:
            on_hand = available.get(line["medicineId"], 0)
            if on_hand < line["qty"]:
                name = medicines[line["medicineId"]]["name"]
                raise refuse(f"items: only {on_hand} of {name} in stock." if on_hand > 0
                             else f"items: {name} is out of stock.")
        quoted = checkout.quote_total(conn, tenant, lines, place["branchId"])
    if quoted < num(settings["minOrderValue"]):
        raise refuse("items: the minimum online order is"
                     f" ₹{float(settings['minOrderValue']):.2f}.")

    note = (f"Online order: home delivery to PIN {pincode}" if fulfilment == "delivery"
            else "Online order: pickup at the pharmacy")
    try:
        with engine.begin() as conn:
            reservation, items = checkout.reserve(
                conn, request, patient, branch_id=place["branchId"],
                pharmacy_id=place["pharmacyId"], patient_id=patient.id,
                hold_hours=settings["holdHours"], items=lines, notes=note)
    except ApiError as error:
        # The allocator's messages name batches and counters.
        if error.status != 400:
            raise
        raise refuse("items: some items just went out of stock. Please review your cart.") \
            from None

    subtotal = round2(num(reservation["totalAmount"]))
    free = settings["freeDeliveryAbove"]
    charge = 0
    if fulfilment == "delivery" and not (free is not None and subtotal >= num(free)):
        charge = round2(max(0, num(settings["deliveryCharge"])))
    # Hold and order are one transaction apart, as in NestJS; a failed order releases the hold.
    try:
        with engine.begin() as conn:
            repo.mark_reservation_online(conn, reservation["id"], tenant)
            order = repo.insert_order(conn, {
                "tenantId": tenant, "reservationId": reservation["id"], "patientId": patient.id,
                "fulfilment": fulfilment, "deliveryAddress": address, "pincode": pincode,
                "subtotal": subtotal, "deliveryCharge": charge,
                "totalAmount": round2(subtotal + charge),
                "notes": (body.get("notes") or "").strip() or None, "cancelledAt": None})
    except Exception:
        with engine.begin() as conn:
            checkout.release(conn, request, patient, reservation,
                             "Online order could not be recorded")
        raise
    try:
        notices.pharmacy_online_order(engine, tenant, str(reservation["id"]), reservation["code"],
                                      len(lines), fulfilment)
    except Exception:
        logger.warning("Online order notification failed for %s", reservation["code"])
    return _patient_order(order, reservation, items)


def my_orders(engine: Engine, patient: User, query: dict) -> tuple[list, dict, dict]:
    tenant = patient.tenant_id
    with engine.connect() as conn:
        rows, reservations, meta, links = _order_page(
            conn, query, ['o."tenantId" = :t', 'o."patientId" = :p'],
            {"t": tenant, "p": patient.id})
        items = checkout.reservation_items(conn, tenant, list(reservations))
    orders = []
    for row in rows:
        reservation = reservations.get(str(row["reservationId"]))
        if reservation:
            own = [i for i in items if i["reservationId"] == reservation["id"]]
            orders.append(_patient_order(row, reservation, own))
    return orders, meta, links


def cancel_my_order(request: Request, patient: User, order_id: str) -> dict:
    tenant = patient.tenant_id
    with request.app.state.engine.begin() as conn:
        order = repo.lock_order(conn, order_id, tenant, patient.id)
        reservation = order and repo.lock_reservation(conn, order["reservationId"], tenant)
        # Another patient's order and a missing one answer the same.
        if not reservation:
            raise not_found("Order not found.")
        if reservation["status"] != "Held" or reservation["paymentStatus"] == "paid":
            raise refuse(
                "This order is paid. Please contact the pharmacy to cancel it."
                if reservation["paymentStatus"] == "paid" else
                f"This order is {reservation['status'].lower()} and can no longer be cancelled.")
        released = checkout.release(conn, request, patient, reservation,
                                    "Cancelled by the patient from the portal")
        repo.cancel_order(conn, order["id"], tenant)
        items = checkout.reservation_items(conn, tenant, [reservation["id"]])
    return _patient_order(order, released, items)
