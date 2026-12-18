"""Stock on its way between locations: dispatch, receipt, call-back and the challan."""

from datetime import datetime

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_allocate import resolve as allocate
from app.core.pharmacy_common import (
    assert_record_branch,
    entity,
    insert,
    journal,
    next_code,
    num,
    update,
)
from app.core.pharmacy_orders import STOCK_SLUG, tell_staff
from app.core.pharmacy_pdf import render_transfer_challan
from app.modules.pharmacy_orders_stock.repository import pharmacy_orders_stock_transfers_repository as repo
from app.modules.pharmacy_orders_stock.entity.pharmacy_orders_stock_entity import RELATIONS, TRANSFERS, URL
from app.core.pharmacy_stock import (
    get_or_create_balance,
    multi_location,
    pos_settings,
    stock_transaction,
    supply_mode,
    sync_mirror,
    write_tx,
)


def _live(conn, table: str, row_id) -> dict | None:
    """A joined relation: a deleted row joins to nothing."""
    return repo.live(conn, table, row_id)


def _related(conn, transfer: dict, *names: str) -> dict:
    return {name: _live(conn, RELATIONS[name][1], transfer[RELATIONS[name][0]])
            for name in names}


def _shown(transfer: dict, related: dict) -> dict:
    return {**entity(transfer), **{k: entity(v) for k, v in related.items()}}


def _counter_branch(conn, user: User, pharmacy_id) -> None:
    if pharmacy_id:
        row = repo.pharmacy_branch(conn, user.tenant_id, pharmacy_id)
        assert_record_branch(conn, user, row["branchId"] if row else None)


def _find(conn, tenant: str, transfer_id, lock: bool = False) -> dict:
    row = repo.find(conn, tenant, transfer_id, lock)
    if not row:
        raise not_found("Transfer not found.")
    return row


def in_transit(conn, tenant: str, query: dict) -> list:
    where, params = ['"tenantId" = :t', "status::text = 'In Transit'", '"deletedAt" IS NULL'], \
        {"t": tenant}
    for key in ("destinationPharmacyId", "sourcePharmacyId"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    out = []
    for row in repo.in_transit_rows(conn, where, params):
        related = _related(conn, row, *RELATIONS)
        medicine = related["medicine"] or {}
        out.append({**_shown(row, related),
                    "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                    "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                    "unitsPerPurchaseUnit": num(medicine.get("unitsPerPurchaseUnit")) or 1})
    return out


def _notify(engine, user: User, transfer_id, step: str) -> None:
    with engine.connect() as conn:
        transfer = _find(conn, user.tenant_id, transfer_id)
        related = _related(conn, transfer, "medicine", "sourcePharmacy", "sourceWarehouse",
                           "destinationPharmacy")
    medicine = related["medicine"] or {}
    source, destination = related["sourcePharmacy"] or {}, related["destinationPharmacy"] or {}
    what = f"{num(transfer['quantity'])} × {medicine.get('name') or 'a medicine'}"
    origin = source.get("name") or (related["sourceWarehouse"] or {}).get("name") or "the godown"
    to = destination.get("name") or "the pharmacy"
    to_branch = destination.get("branchId")
    common = {"actor_user_id": user.id, "entity_type": "pharmacy_stock_transfer",
              "entity_id": str(transfer["id"]), "action_url": URL}
    code = transfer["code"]
    if step == "dispatched":
        if to_branch:
            tell_staff(engine, user.tenant_id, "staff_stock_transfer", permission=STOCK_SLUG,
                       branch_id=str(to_branch), title="Stock transfer on its way",
                       message=f"{code}: {what} sent from {origin} to {to}. Receive it when it"
                               " arrives.",
                       action_label="Receive transfer", kind="info", **common)
        return
    if step == "received":
        short = num(transfer["quantity"]) - num(transfer["receivedQty"])
        branch = source.get("branchId")
        detail = ""
        if short > 0:
            note = transfer["discrepancyNote"]
            detail = f" — {short} unit(s) short{f': {note}' if note else ''}"
        tell_staff(engine, user.tenant_id, "staff_stock_transfer",
                   permission=STOCK_SLUG if branch else None, user_ids=[transfer["createdBy"]],
                   branch_id=str(branch) if branch else None,
                   title="Stock transfer received short" if short > 0 else "Stock transfer received",
                   message=f"{to} received {code} ({what} from {origin}){detail}.",
                   action_label="Open transfer", kind="warning" if short > 0 else "success",
                   **common)
        return
    reason = transfer["cancelReason"]
    tell_staff(engine, user.tenant_id, "staff_stock_transfer",
               permission=STOCK_SLUG if to_branch else None, user_ids=[transfer["createdBy"]],
               branch_id=str(to_branch) if to_branch else None,
               title="Stock transfer called back",
               message=f"{code} ({what} from {origin} to {to}) was called back"
                       f"{f': {reason}' if reason else ''}. It is no longer coming.",
               action_label="Open transfer", kind="warning", **common)


def _movement(conn, user: User, transfer: dict, batch: dict | None, medicine: dict | None,
              **values) -> None:
    stock_transaction(conn, {
        "tenantId": user.tenant_id, "medicineId": transfer["medicineId"],
        "batchId": transfer["batchId"], "batchNo": batch["batchNo"] if batch else None,
        "unitPrice": (medicine or {}).get("purchasePrice") or 0, "referenceType": "Manual",
        "referenceId": str(transfer["id"]), "referenceCode": transfer["code"],
        "createdBy": user.id, "warehouseId": transfer["sourceWarehouseId"], **values})


def receive(engine, request: Request, user: User, transfer_id, dto: dict) -> dict:
    with write_tx(engine) as conn:
        transfer = _find(conn, user.tenant_id, transfer_id, lock=True)
        related = _related(conn, transfer, "medicine", "batch")
        _counter_branch(conn, user, transfer["destinationPharmacyId"])
        if transfer["status"] != "In Transit":
            raise bad_request(f"This transfer is already {transfer['status'].lower()}.")
        dispatched, received = num(transfer["quantity"]), int(dto["receivedQty"])
        if received > dispatched:
            raise bad_request(f"{dispatched} unit(s) were dispatched; {received} cannot have"
                              " arrived. Re-count, or raise a separate transfer for the extra.")
        short = dispatched - received
        note = (dto.get("discrepancyNote") or "").strip()
        if short > 0 and not note:
            raise bad_request(f"{short} unit(s) are short. Say what happened to them before this"
                              " can be received.")
        balance = get_or_create_balance(
            conn, user.tenant_id, transfer["medicineId"], transfer["batchId"],
            {"type": "pharmacy", "pharmacyId": transfer["destinationPharmacyId"]})
        previous = balance["stockQty"]
        update(conn, "pharmacy_stock_balances", balance, {"stockQty": previous + received})
        arrived = {"previousStock": balance["stockQty"], "newStock": balance["stockQty"],
                   "pharmacyId": transfer["destinationPharmacyId"],
                   "sourcePharmacyId": transfer["sourcePharmacyId"]}
        if received > 0:
            _movement(conn, user, transfer, related["batch"], related["medicine"],
                      type="Stock In", quantity=received, reason="Inter-branch transfer received",
                      notes=note or transfer["notes"], **{**arrived, "previousStock": previous})
        if short > 0:
            # A loss in transit: no shelf changes, but the clinic's totals lose the units.
            _movement(conn, user, transfer, related["batch"], related["medicine"],
                      type="Write Off", quantity=short, reason="Short received in transit",
                      notes=note, **arrived)
            batch = repo.locked_batch(conn, user.tenant_id, transfer["batchId"])
            if batch:
                update(conn, "pharmacy_medicine_batches", batch,
                       {"stockQty": max(0, batch["stockQty"] - short)})
                sync_mirror(conn, user.tenant_id, transfer["medicineId"])
        before = _shown(transfer, related)
        update(conn, TRANSFERS, transfer, {
            "status": "Received", "receivedAt": datetime.now(), "receivedBy": user.id,
            "receivedQty": received, "discrepancyNote": note[:500] if dto.get(
                "discrepancyNote") is not None else None})
        saved = _shown(transfer, related)
        journal(conn, request, user, "UPDATE", "pharmacy_stock_transfer", transfer["id"], before,
                saved)
    _notify(engine, user, transfer["id"], "received")
    return saved


def cancel(engine, request: Request, user: User, transfer_id, reason: str) -> dict:
    with write_tx(engine) as conn:
        transfer = _find(conn, user.tenant_id, transfer_id, lock=True)
        related = _related(conn, transfer, "medicine", "batch")
        source = transfer["sourcePharmacyId"]
        _counter_branch(conn, user, source or transfer["destinationPharmacyId"])
        if transfer["status"] != "In Transit":
            raise bad_request(f"This transfer is already {transfer['status'].lower()} and cannot"
                              " be called back.")
        if not (reason or "").strip():
            raise bad_request("Say why the transfer is being called back.")
        location = {"type": "pharmacy", "pharmacyId": source} if source else \
            {"type": "warehouse", "warehouseId": transfer["sourceWarehouseId"]}
        balance = get_or_create_balance(conn, user.tenant_id, transfer["medicineId"],
                                        transfer["batchId"], location)
        previous = balance["stockQty"]
        quantity = num(transfer["quantity"])
        update(conn, "pharmacy_stock_balances", balance, {"stockQty": previous + quantity})
        _movement(conn, user, transfer, related["batch"], related["medicine"], type="Stock In",
                  quantity=quantity, previousStock=previous, newStock=previous + quantity,
                  reason="Inter-branch transfer called back", notes=reason.strip(),
                  pharmacyId=source)
        before = _shown(transfer, related)
        update(conn, TRANSFERS, transfer,
               {"status": "Cancelled", "cancelReason": reason.strip()[:500]})
        saved = _shown(transfer, related)
        journal(conn, request, user, "UPDATE", "pharmacy_stock_transfer", transfer["id"], before,
                saved)
    _notify(engine, user, transfer["id"], "cancelled")
    return saved


def challan(conn, user: User, transfer_id) -> tuple[bytes, str]:
    tenant = user.tenant_id
    transfer = repo.find(conn, tenant, transfer_id)
    if transfer:
        # A transfer's papers are for either end.
        try:
            _counter_branch(conn, user, transfer["destinationPharmacyId"])
        except Exception:
            if not transfer["sourcePharmacyId"]:
                raise
            _counter_branch(conn, user, transfer["sourcePharmacyId"])
    else:
        raise not_found("Transfer not found.")
    related = _related(conn, transfer, *RELATIONS)
    profile = repo.gst_profile(conn, tenant) or {}
    medicine, batch = related["medicine"] or {}, related["batch"] or {}
    name = profile.get("tradeName")
    if name is None:
        name = profile.get("legalName")
    licences = [v for v in (profile.get("drugLicense20"), profile.get("drugLicense21")) if v]
    source = (related["sourcePharmacy"] or {}).get("name") \
        or (related["sourceWarehouse"] or {}).get("name") or "Main store"
    content = render_transfer_challan({
        "code": transfer["code"], "dispatchedAt": transfer["dispatchedAt"] or transfer["createdAt"],
        "status": transfer["status"], "clinicName": "Pharmacy" if name is None else name,
        "clinicAddress": profile.get("addressLine") or None, "drugLicenses": licences,
        "from": source, "to": (related["destinationPharmacy"] or {}).get("name") or "Pharmacy",
        "medicineName": medicine.get("name") or "Item", "medicineCode": medicine.get("code") or "",
        "batchNo": batch.get("batchNo") or None,
        "expiryDate": str(batch["expiryDate"]) if batch.get("expiryDate") else None,
        "quantity": num(transfer["quantity"]), "receivedQty": transfer["receivedQty"],
        "reason": transfer["reason"] or None, "notes": transfer["notes"] or None})
    return content, f"challan-{transfer['code']}.pdf"


def _place(conn, tenant: str, table: str, row_id, message: str) -> dict:
    row = repo.place(conn, tenant, table, row_id)
    if not row:
        raise not_found(message)
    return row


def assert_godown_allowed(conn, tenant: str, warehouse_id) -> None:
    if warehouse_id:
        mode = supply_mode(pos_settings(conn, tenant))
        if mode != "godown":
            raise bad_request("Warehouse management runs a hub: there is no godown."
                              if mode == "hub" else
                              "Warehouse management is off: there is no godown.")


def _parent(pharmacy: dict) -> tuple:
    """stockParentOf: (godown id, pharmacy id)."""
    if pharmacy["stockMode"] != "fed":
        return None, None
    if pharmacy["warehouseId"]:
        return str(pharmacy["warehouseId"]), None
    parent = pharmacy["parentPharmacyId"]
    return None, str(parent) if parent else None


def dispatch(engine, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        if not multi_location(conn, tenant):
            raise bad_request("Multiple pharmacy management is disabled.")
        _counter_branch(conn, user, dto.get("sourcePharmacyId"))
    with write_tx(engine) as conn:
        warehouse_id, source_id = dto.get("sourceWarehouseId"), dto.get("sourcePharmacyId")
        if warehouse_id and source_id:
            raise bad_request("Select either a source warehouse or a source pharmacy, not both.")
        destination = _place(conn, tenant, "pharmacy_locations", dto["destinationPharmacyId"],
                             "Pharmacy not found")
        if not destination["isActive"]:
            raise bad_request("Destination pharmacy must be active.")
        medicine = repo.find_medicine(conn, tenant, dto["medicineId"])
        if not medicine or not medicine["isActive"]:
            raise not_found("Medicine not found")
        quantity = int(dto["quantity"])
        parent_godown, parent_shop = (None, None) if warehouse_id or source_id \
            else _parent(destination)
        if not (warehouse_id or source_id or parent_godown or parent_shop):
            raise bad_request("Choose the godown or pharmacy this stock comes from.")
        assert_godown_allowed(conn, tenant, warehouse_id or parent_godown)
        source_id = source_id or parent_shop
        source = _place(conn, tenant, "pharmacy_locations", source_id, "Pharmacy not found") \
            if source_id else None
        if source and not source["isActive"]:
            raise bad_request("Source pharmacy must be active.")
        if source and source["id"] == destination["id"]:
            raise bad_request("Source and destination pharmacies must be different.")
        if source:
            mode = supply_mode(pos_settings(conn, tenant))
            if mode != "off":
                kind = "a hub" if mode == "hub" else "a godown"
                giver = "the hub" if mode == "hub" else "the godown"
                raise bad_request(f"Warehouse management runs {kind}: pharmacies get stock from"
                                  f" {giver} through Internal Supply, not by transfer between"
                                  " pharmacies.")
        warehouse = None if source else _place(
            conn, tenant, "pharmacy_warehouses", warehouse_id or parent_godown,
            "Warehouse not found")
        if warehouse and not warehouse["isActive"]:
            raise bad_request("Source warehouse must be active.")
        location = {"type": "pharmacy", "pharmacyId": str(source["id"]),
                    "warehouseId": str(source["warehouseId"]) if source["warehouseId"] else None} \
            if source else {"type": "warehouse", "warehouseId": str(warehouse["id"])}
        picked = allocate(conn, tenant, medicine, {
            "qty": quantity, "batchId": dto.get("batchId"),
            "fefoOverrideReason": dto.get("fefoOverrideReason"),
            "fefoOverrideNote": dto.get("reason")}, location)["allocations"]
        if len(picked) > 1:
            raise bad_request("Transfer quantity spans more than one batch. Transfer each batch"
                              " separately so the delivery challan states a single batch.")
        batch = picked[0]
        balance = get_or_create_balance(conn, tenant, medicine["id"], batch["batchId"], location)
        previous = balance["stockQty"]
        if previous < quantity:
            raise bad_request("Insufficient source pharmacy stock." if source
                              else "Insufficient warehouse stock.")
        update(conn, "pharmacy_stock_balances", balance, {"stockQty": previous - quantity})
        note = (dto.get("notes") or "").strip() or None
        reason = (dto.get("reason") or "").strip() or None
        places = {"sourcePharmacyId": source["id"] if source else None,
                  "destinationPharmacyId": destination["id"]}
        transfer = insert(conn, TRANSFERS, {
            "tenantId": tenant, "code": next_code(conn, tenant, "PST"),
            "medicineId": medicine["id"], "batchId": batch["batchId"],
            "sourceWarehouseId": warehouse["id"] if warehouse else None,
            "sourceWarehouseBranchId": None, **places, "quantity": quantity, "createdBy": user.id,
            "reason": reason, "notes": note, "status": "In Transit",
            "dispatchedAt": datetime.now()})
        stock_transaction(conn, {
            "tenantId": tenant, "medicineId": medicine["id"], "batchId": batch["batchId"],
            "batchNo": batch["batchNo"], "type": "Stock Out", "quantity": quantity,
            "previousStock": previous, "newStock": previous - quantity,
            "unitPrice": medicine["purchasePrice"], "referenceType": "Manual",
            "referenceId": str(transfer["id"]), "referenceCode": transfer["code"],
            "reason": reason or ("Pharmacy to pharmacy transfer" if source
                                 else "Warehouse to pharmacy transfer"),
            "notes": note, "createdBy": user.id,
            "warehouseId": warehouse["id"] if warehouse else None,
            "pharmacyId": source["id"] if source else None, **places})
        sync_mirror(conn, tenant, medicine["id"])
        shown = entity(transfer)
        response = {
            "id": shown["id"], "code": transfer["code"], "medicineId": shown["medicineId"],
            "medicineName": medicine["name"],
            "salesUnitLabel": medicine["salesUnitLabel"] or None,
            "sourceWarehouseId": shown["sourceWarehouseId"],
            "sourceWarehouseName": warehouse["name"] if warehouse else None,
            "sourcePharmacyId": shown["sourcePharmacyId"],
            "sourcePharmacyName": source["name"] if source else None,
            "destinationPharmacyId": shown["destinationPharmacyId"],
            "destinationPharmacyName": destination["name"], "quantity": quantity,
            "reason": reason, "notes": note, "createdAt": shown["createdAt"]}
    _notify(engine, user, transfer["id"], "dispatched")
    return response
