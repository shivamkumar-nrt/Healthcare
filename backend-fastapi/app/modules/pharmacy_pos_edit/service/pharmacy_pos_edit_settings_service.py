"""Service layer: TenantPharmacyService.updatePosSettings and the alert settings that ride on the same save."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_pos_view as view
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden
from app.core.pharmacy_common import (
    find,
    has_permission,
    journal,
    next_code,
    update,
)
from app.core.pharmacy_stock import pos_settings, supply_mode
from app.modules.pharmacy_pos_desk.service.pharmacy_pos_desk_service import alert_settings as resolve_alerts
from app.modules.pharmacy_pos_edit.repository import pharmacy_pos_edit_repository as repo
from app.modules.pharmacy_pos_edit.entity.pharmacy_pos_edit_entity import (
    ALERT_KEYS,
    ENTRY_PREFIX,
    LOYALTY,
    NUMBERING,
    PLAIN,
    RISK,
    STRUCTURE,
)
from app.modules.pharmacy_pos_edit.service.pharmacy_pos_edit_supply_service import apply_supply_mode



def _present(body: dict, key: str) -> bool:
    """`dto.key !== undefined`: sent, null included."""
    return key in body


def _differs(body: dict, key: str, current) -> bool:
    return _present(body, key) and body[key] != current


def _num(value, fallback):
    return fallback if value is None else float(value)


def merge_alerts(raw, patch: dict) -> dict:
    """mergeAlertSettings: only what was ever set is kept, each section sanitised."""
    stored: dict = {}
    current = raw if isinstance(raw, dict) else {}
    for key in ALERT_KEYS:
        existing = current[key] if isinstance(current.get(key), dict) else {}
        incoming = patch[key] if isinstance(patch.get(key), dict) else {}
        combined = {**existing, **{k: v for k, v in incoming.items() if v is not None}}
        resolved = resolve_alerts({key: combined})[key]
        kept = {f: resolved[f] for f in resolved if combined.get(f) is not None}
        if kept:
            stored[key] = kept
    return stored


def update_alerts(conn: Connection, request: Request, user: User, patch: dict) -> dict:
    """PharmacyAlertSettingsService.update."""
    row = find(conn, "pharmacy_pos_settings", user.tenant_id,
               pos_settings(conn, user.tenant_id)["id"])
    raw = row["alertSettings"]
    before = resolve_alerts(raw)
    stored = merge_alerts(raw, patch)
    repo.save_alerts(conn, stored, row["id"], user.tenant_id)
    after = resolve_alerts(stored)
    log_activity(conn, request, user, "UPDATE", "pharmacy_alert_settings", str(row["id"]),
                 {"alertSettings": before}, {"alertSettings": after})
    return after


def _first_pharmacy(conn: Connection, tenant: str) -> dict:
    branches = repo.active_branches(conn, tenant)
    branch = next((b for b in branches if b["type"] in ("clinic", "branch")), None)
    if not branch:
        raise bad_request("Add an active clinic or branch before switching on multiple"
                          " pharmacies.")
    code = next_code(conn, tenant, "PHL")
    taken = repo.count_main_pharmacies(conn, tenant)
    return repo.insert_location(conn, {
        "tenantId": tenant, "name": f"Main Pharmacy ({code})" if taken else "Main Pharmacy",
        "code": code, "description": None, "branchId": branch["id"], "stockMode": "independent",
        "warehouseId": None, "parentPharmacyId": None, "allowDirectPurchase": False,
        "warehouseBranchId": None, "isActive": True, "isDefault": True})


def _assign_unplaced(conn: Connection, tenant: str, default_pharmacy) -> None:
    """assignUnplacedCounterDocuments."""
    repo.assign_unplaced(conn, tenant, default_pharmacy)


def _in_transit(conn: Connection, tenant: str, batch_ids: list | None = None) -> dict:
    totals: dict = {}
    for row in repo.in_transit_rows(conn, tenant, batch_ids):
        key = str(row["batchId"])
        totals[key] = totals.get(key, 0) + float(row["qty"] or 0)
    return totals


def _balance(conn: Connection, tenant: str, medicine_id, batch_id, location: dict) -> dict:
    from app.core.pharmacy_stock import get_or_create_balance
    return get_or_create_balance(conn, tenant, medicine_id, batch_id, location)


def _held_anywhere(conn: Connection, tenant: str, batch_id) -> bool:
    if repo.batch_has_balance(conn, tenant, batch_id):
        return True
    return _in_transit(conn, tenant, [str(batch_id)]).get(str(batch_id), 0) > 0


def _ensure_balances(conn: Connection, tenant: str, location: dict) -> None:
    """ensureLocationBalances, seeding from the batch totals."""
    for medicine in repo.active_medicine_ids(conn, tenant):
        for batch in repo.batches_of_medicine(conn, tenant, medicine["id"]):
            balance = _balance(conn, tenant, medicine["id"], batch["id"], location)
            if balance["stockQty"] == 0 and batch["stockQty"] > 0 \
                    and not _held_anywhere(conn, tenant, batch["id"]):
                update(conn, "pharmacy_stock_balances", balance, {"stockQty": batch["stockQty"]})


def _reconcile(conn: Connection, tenant: str, target: dict) -> None:
    """reconcileBalancesToBatches."""
    on_road = _in_transit(conn, tenant)
    for batch in repo.all_batches(conn, tenant):
        balances = repo.balances_of_batch(conn, tenant, batch["id"])
        held = sum(float(b["stockQty"] or 0) for b in balances) + on_road.get(str(batch["id"]), 0)
        gap = float(batch["stockQty"] or 0) - held
        if gap > 0:
            holder = _balance(conn, tenant, batch["medicineId"], batch["id"], target)
            update(conn, "pharmacy_stock_balances", holder,
                   {"stockQty": int(float(holder["stockQty"] or 0) + gap)})
            continue
        for balance in sorted(balances, key=lambda b: -float(b["stockQty"] or 0)):
            if gap >= 0:
                break
            taken = min(float(balance["stockQty"] or 0), -gap)
            if taken <= 0:
                continue
            update(conn, "pharmacy_stock_balances", balance,
                   {"stockQty": int(float(balance["stockQty"] or 0) - taken)})
            gap += taken


def update_settings(conn: Connection, request: Request, user: User, body: dict,
                    may: dict) -> dict:
    """updatePosSettings: the response is the new settings (without the alert block)."""
    tenant = user.tenant_id
    settings = pos_settings(conn, tenant)
    previous = view.pos_settings_response(settings, supply_mode(settings))
    previous_mode, previous_hub = supply_mode(settings), settings["hubPharmacyId"]
    changes: dict = {}

    def current(key, fallback=None):
        return changes[key] if key in changes else (
            settings[key] if settings[key] is not None else fallback)

    risk = (_differs(body, "allowNegativeStockWarningOnly",
                     bool(settings["allowNegativeStockWarningOnly"]))
            or _differs(body, "allowWalkInDueBilling", bool(settings["allowWalkInDueBilling"])))
    loyalty = (_differs(body, "loyaltyEnabled", bool(settings["loyaltyEnabled"]))
               or _differs(body, "loyaltyRupeesPerPoint", _num(settings["loyaltyRupeesPerPoint"], 100))
               or _differs(body, "loyaltyPointValue", _num(settings["loyaltyPointValue"], 1))
               or _differs(body, "loyaltyMinRedeemPoints",
                           _num(settings["loyaltyMinRedeemPoints"], 0)))
    if risk and not may["risk"]:
        raise forbidden("Only stock managers can change negative-stock billing or walk-in due"
                        " billing.")
    if loyalty and not may["risk"]:
        raise forbidden("Only stock managers can change the loyalty points terms.")
    structure = (
        _differs(body, "enableMultiplePharmacies", bool(settings["enableMultiplePharmacies"]))
        or (_present(body, "defaultWarehouseId")
            and body["defaultWarehouseId"] != (str(settings["defaultWarehouseId"])
                                                if settings["defaultWarehouseId"] else None))
        or (_present(body, "defaultPharmacyId")
            and body["defaultPharmacyId"] != (str(settings["defaultPharmacyId"])
                                               if settings["defaultPharmacyId"] else None))
        or _differs(body, "warehouseManagementEnabled", bool(settings["warehouseManagementEnabled"]))
        or _differs(body, "warehouseMode", settings["warehouseMode"])
        or (_present(body, "hubPharmacyId")
            and body["hubPharmacyId"] != (str(settings["hubPharmacyId"])
                                           if settings["hubPharmacyId"] else None)))
    if structure and not may["structure"]:
        raise forbidden("Only someone who manages pharmacy locations can switch multiple"
                        " pharmacies or change the default warehouse.")
    for key in ("allowNegativeStockWarningOnly", "allowWalkInDueBilling"):
        if _present(body, key):
            changes[key] = body[key]
    text_values = {"invoicePrefix": ("PSL", True), "receiptHeaderText": (None, False),
                   "receiptFooterText": (None, False), "taxLabel": ("GST", True)}
    for key, (fallback, _) in text_values.items():
        if _present(body, key):
            changes[key] = body[key].strip() or fallback
    for key in PLAIN:
        if _present(body, key):
            changes[key] = body[key]
    prefix = body["grnPrefix"].strip() if _present(body, "grnPrefix") else None
    numbering = ((prefix is not None and prefix != (settings["grnPrefix"]
                                                     if settings["grnPrefix"] is not None
                                                     else "GRN-"))
                 or _differs(body, "grnStartNumber", _num(settings["grnStartNumber"], 1))
                 or _differs(body, "grnYearlySeries", bool(settings["grnYearlySeries"]))
                 or _differs(body, "grnBranchSeries", bool(settings["grnBranchSeries"])))
    if numbering and not may["numbering"]:
        raise forbidden("Only the Pharmacy Admin can change how purchase entry numbers are"
                        " built.")
    if prefix is not None:
        if not ENTRY_PREFIX.match(prefix):
            raise bad_request('The entry number prefix takes letters, digits, "/" and "-", up'
                              " to 20.")
        changes["grnPrefix"] = prefix
    for key in ("grnStartNumber", "grnYearlySeries", "grnBranchSeries"):
        if _present(body, key):
            changes[key] = body[key]
    if _present(body, "defaultWarehouseId"):
        if body["defaultWarehouseId"]:
            warehouse = find(conn, "pharmacy_warehouses", tenant, body["defaultWarehouseId"])
            if not warehouse or not warehouse["isActive"]:
                raise bad_request("Default warehouse must be an active pharmacy warehouse.")
        changes["defaultWarehouseId"] = body["defaultWarehouseId"]
        changes["defaultWarehouseBranchId"] = None
    if _present(body, "defaultPharmacyId"):
        if body["defaultPharmacyId"]:
            pharmacy = find(conn, "pharmacy_locations", tenant, body["defaultPharmacyId"])
            if not pharmacy or not pharmacy["isActive"]:
                raise bad_request("Default pharmacy must be an active pharmacy.")
            if pharmacy["stockMode"] == "fed" and pharmacy["allowDirectPurchase"] is not True:
                raise bad_request(f"{pharmacy['name']} is supplied by a godown or hub and cannot"
                                  " receive stock directly.")
        changes["defaultPharmacyId"] = body["defaultPharmacyId"]
    was_multiple = settings["enableMultiplePharmacies"]
    for key in ("enableMultiplePharmacies", "warehouseManagementEnabled", "warehouseMode",
                "hubPharmacyId"):
        if _present(body, key):
            changes[key] = body[key]
    if body.get("warehouseManagementEnabled") is True \
            and body.get("enableMultiplePharmacies") is not False:
        changes["enableMultiplePharmacies"] = True
    if not current("enableMultiplePharmacies"):
        changes["warehouseManagementEnabled"] = False
    apply_supply_mode(conn, request, user, settings, changes, previous_mode, previous_hub,
                      body.get("moveGodownStockToHub") is True)
    for key in LOYALTY:
        if _present(body, key):
            changes[key] = body[key]
    merged = {**settings, **changes}
    if merged["enableMultiplePharmacies"] and not merged["warehouseManagementEnabled"] \
            and not merged["defaultPharmacyId"]:
        if repo.any_active_location(conn, tenant):
            raise bad_request("Choose a default pharmacy when multiple pharmacies are enabled.")
        changes["defaultPharmacyId"] = _first_pharmacy(conn, tenant)["id"]
    saved = update(conn, "pharmacy_pos_settings", settings, changes)
    if saved["enableMultiplePharmacies"] and not was_multiple:
        default = saved["defaultPharmacyId"]
        if not default:
            found = repo.default_location(conn, tenant)
            default = found["id"] if found else None
        _assign_unplaced(conn, tenant, default)
    if saved["enableMultiplePharmacies"]:
        mode = supply_mode(saved)
        location = None
        if mode == "godown" and saved["defaultWarehouseId"]:
            location = {"type": "warehouse", "warehouseId": saved["defaultWarehouseId"],
                        "pharmacyId": None, "departmentStoreId": None}
        elif mode != "godown" and saved["defaultPharmacyId"]:
            location = {"type": "pharmacy", "pharmacyId": saved["defaultPharmacyId"],
                        "warehouseId": None, "departmentStoreId": None}
        if location:
            _ensure_balances(conn, tenant, location)
            if not was_multiple:
                _reconcile(conn, tenant, location)
    shown = view.pos_settings_response(saved, supply_mode(saved))
    journal(conn, request, user, "UPDATE", "pharmacy_pos_setting", saved["id"], previous, shown)
    return shown


def permissions(conn: Connection, user: User, body: dict) -> dict:
    """The controller's three reads, each asked only when the body touches its switches."""
    def asked(keys, slug):
        return any(k in body for k in keys) and has_permission(conn, user, slug)
    return {"risk": asked(RISK, "tenant:pharmacy.inventory:stock"),
            "structure": asked(STRUCTURE, "tenant:pharmacy:multi-location"),
            "numbering": asked(NUMBERING, "tenant:pharmacy.admin:manage")}
