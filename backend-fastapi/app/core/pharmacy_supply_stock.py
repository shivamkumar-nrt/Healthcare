"""Batch allocation and stock movement: pharmacy.fefo.ts and the supply helpers of pharmacy.service."""

from datetime import date

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import clock
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.guards.permissions import assert_permission
from app.core.pharmacy_values import locale_key, next_code, num

NEAR_EXPIRY_DAYS = 90
_ALERTS = ("Out of Stock", "Low Stock", "Near Expiry", "Expired")


def rows(conn: Connection, sql: str, **params) -> list[dict]:
    return [dict(r) for r in conn.execute(text(sql), params).mappings()]


def row(conn: Connection, sql: str, **params) -> dict | None:
    found = conn.execute(text(sql), params).mappings().first()
    return dict(found) if found else None


def insert(conn: Connection, table: str, **values) -> str:
    """`table` and the keys are constants of the calling module, never request data."""
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f":{k}" for k in values)
    return str(conn.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING id"),
                            values).scalar_one())


def update(conn: Connection, table: str, row_id, **values) -> None:
    """repository.save: written, and updatedAt moved, only when a value differs."""
    sets = ", ".join(f'"{k}" = :{k}' for k in values)
    differs = " OR ".join(f'"{k}" IS DISTINCT FROM :{k}' for k in values)
    conn.execute(text(f'UPDATE {table} SET {sets}, "updatedAt" = now()'
                      f" WHERE id = :row_id AND ({differs})"), {**values, "row_id": row_id})


def may_manage_locations(conn: Connection, user) -> bool:
    try:
        assert_permission(conn, user.id, user.type, "tenant:pharmacy:multi-location",
                          user.tenant_id)
    except ApiError:
        return False
    return True


def supply_mode(conn: Connection, tenant: str) -> str:
    """getStockSupplyMode, which creates the POS settings row on first use."""
    found = row(conn, 'SELECT * FROM pharmacy_pos_settings WHERE "tenantId" = :t'
                      ' AND "deletedAt" IS NULL LIMIT 1', t=tenant)
    if not found:
        new_id = insert(
            conn, "pharmacy_pos_settings", tenantId=tenant, invoicePrefix="PSL",
            receiptHeaderText="Klinivate Pharmacy", receiptFooterText="Thank you for visiting.",
            taxLabel="GST", defaultTaxPercent=0, defaultPaymentMethod="Cash",
            defaultDiscountPercent=0, holdBillExpiryMinutes=120, requireAdjustmentReason=True,
            salesReturnWindowDays=30, allowNegativeStockWarningOnly=False,
            allowWalkInDueBilling=False, enableMultiplePharmacies=False)
        found = row(conn, "SELECT * FROM pharmacy_pos_settings WHERE id = :i", i=new_id)
    if not found.get("enableMultiplePharmacies") or not found.get("warehouseManagementEnabled"):
        return "off"
    mode = found.get("warehouseMode")
    return mode if mode in ("hub", "godown") else "off"


def assert_pharmacy_operator(conn: Connection, user, pharmacy_id) -> None:
    if not pharmacy_id:
        return
    found = row(conn, 'SELECT "branchId" FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t',
                i=pharmacy_id, t=user.tenant_id)
    if found and found["branchId"]:
        assert_branch_allowed(conn, user, str(found["branchId"]))


def assert_warehouse_operator(conn: Connection, user, warehouse_id) -> None:
    if not warehouse_id:
        return
    found = row(conn, 'SELECT "branchId" FROM pharmacy_warehouses WHERE id = :i'
                      ' AND "tenantId" = :t', i=warehouse_id, t=user.tenant_id)
    if not found:
        raise not_found("Warehouse not found")
    if found["branchId"]:
        assert_branch_allowed(conn, user, str(found["branchId"]))
    staff = [str(r["userId"]) for r in rows(
        conn, 'SELECT "userId" FROM pharmacy_warehouse_users WHERE "tenantId" = :t'
              ' AND "warehouseId" = :w AND "deletedAt" IS NULL', t=user.tenant_id, w=warehouse_id)]
    if staff and str(user.id) not in staff and not may_manage_locations(conn, user):
        raise forbidden("Only staff posted at this godown can work its stock.")


def resolve_location(conn: Connection, tenant: str, kind: str, location_id) -> dict:
    if kind == "warehouse":
        found = row(conn, 'SELECT * FROM pharmacy_warehouses WHERE id = :i AND "tenantId" = :t'
                          ' AND "deletedAt" IS NULL', i=location_id, t=tenant)
        if not found:
            raise not_found("Warehouse not found")
        if not found["isActive"]:
            raise bad_request("Warehouse must be active.")
        return {"type": "warehouse", "warehouseId": str(found["id"]), "pharmacyId": None}
    found = row(conn, 'SELECT * FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL', i=location_id, t=tenant)
    if not found:
        raise not_found("Pharmacy not found")
    if not found["isActive"]:
        raise bad_request("Pharmacy must be active.")
    godown = found["warehouseId"]
    return {"type": "pharmacy", "pharmacyId": str(found["id"]),
            "warehouseId": str(godown) if godown else None}


def _columns(location: dict) -> dict:
    """stockLocationColumns."""
    kind = location["type"]
    return {"warehouseId": location["warehouseId"] if kind == "warehouse" else None,
            "pharmacyId": location["pharmacyId"] if kind == "pharmacy" else None,
            "departmentStoreId": None}


# --- FEFO ---------------------------------------------------------------------------------------

def _iso(value) -> str:
    return value.isoformat() if isinstance(value, date) else str(value or "")


def _days(today: date, iso: str) -> int | None:
    try:
        return (date.fromisoformat(iso) - today).days
    except ValueError:
        return None


def _expired(today: date, iso: str) -> bool:
    days = _days(today, iso)
    return days is not None and days <= 0


def _fefo(batches: list[dict]) -> list[dict]:
    return sorted(batches, key=lambda b: (
        b["expiry"], b["receivedAt"].timestamp() if b["receivedAt"] else 0,
        locale_key(b["batchNo"])))


def _sellable(batch: dict, today: date) -> bool:
    return (batch["status"] == "Active" and batch["available"] > 0
            and not _expired(today, batch["expiry"]))


def _candidate(batch: dict, available: float) -> dict:
    return {"id": str(batch["id"]), "batchNo": batch["batchNo"], "expiry": _iso(batch["expiryDate"]),
            "status": batch["status"], "available": available, "receivedAt": batch["receivedAt"]}


def medicine_batches(conn: Connection, tenant: str, medicine_id) -> list[dict]:
    return rows(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                      ' AND "medicineId" = :m AND "deletedAt" IS NULL', t=tenant, m=medicine_id)


def _candidates_at(conn: Connection, tenant: str, medicine_id, location: dict) -> list[dict]:
    batches = medicine_batches(conn, tenant, medicine_id)
    if not batches:
        return []
    ids = [str(b["id"]) for b in batches]
    column = "warehouseId" if location["type"] == "warehouse" else "pharmacyId"
    other = "pharmacyId" if location["type"] == "warehouse" else "warehouseId"
    balances = rows(
        conn, f'SELECT "batchId", "stockQty" FROM pharmacy_stock_balances WHERE "tenantId" = :t'
              f' AND "batchId" = ANY(CAST(:ids AS uuid[])) AND "locationType" = :kind'
              f' AND "{column}" = :place AND "{other}" IS NULL AND "departmentStoreId" IS NULL'
              f' AND "deletedAt" IS NULL',
        t=tenant, ids=ids, kind=location["type"], place=location[column])
    reserved = {str(r["batchId"]): num(r["qty"]) for r in rows(
        conn, 'SELECT i."batchId", COALESCE(SUM(i.qty), 0) AS qty'
              ' FROM pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r'
              ' ON r.id = i."reservationId" WHERE i."tenantId" = :t'
              ' AND i."batchId" = ANY(CAST(:ids AS uuid[])) AND i."deletedAt" IS NULL'
              " AND r.status::text IN ('Held', 'Paid') GROUP BY i.\"batchId\"", t=tenant, ids=ids)}
    held = {str(b["batchId"]): max(0, num(b["stockQty"]) - reserved.get(str(b["batchId"]), 0))
            for b in balances}
    return [_candidate(b, held.get(str(b["id"]), 0)) for b in batches]


def allocate_supply(conn: Connection, tenant: str, medicine_id, qty: int, location: dict,
                    batch_id=None) -> list[dict]:
    """allocateSupplyBatches: [{batchId, qty, unitCost}], earliest expiry first unless named."""
    medicine = row(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t'
                         ' AND "deletedAt" IS NULL', i=medicine_id, t=tenant)
    if not medicine or not medicine["isActive"]:
        raise not_found("Medicine not found")
    name = medicine["name"]
    if qty <= 0:
        raise bad_request(f"Quantity for {name} must be greater than zero.")
    batches = _candidates_at(conn, tenant, medicine_id, location)
    if not batches:
        raise bad_request(f"{name} has no batches on record. Receive stock before dispensing.")
    today = clock.now_local().date()
    if batch_id:
        picked = _explicit(batches, str(batch_id).lower(), qty, today, name)
        taken = [(picked["id"], qty)]
    else:
        taken = _automatic(batches, qty, today, name)
    costs = {str(b["id"]): b["purchasePrice"] for b in medicine_batches(conn, tenant, medicine_id)}
    out = []
    for found, amount in taken:
        cost = costs.get(found)
        out.append({"batchId": found, "qty": amount,
                    "unitCost": num(medicine["purchasePrice"] if cost is None else cost)})
    return out


def _explicit(batches: list[dict], batch_id: str, qty: int, today: date, name: str) -> dict:
    batch = next((b for b in batches if b["id"] == batch_id), None)
    if not batch:
        raise bad_request(f"Selected batch does not belong to {name}.")
    if batch["status"] == "Quarantined":
        raise bad_request(f"Batch of {name} is quarantined and cannot be dispensed.")
    if batch["status"] == "WrittenOff":
        raise bad_request(f"Batch of {name} has been written off and cannot be dispensed.")
    if _expired(today, batch["expiry"]):
        raise bad_request(f"Expired medicine cannot be sold or dispensed: {name}.")
    if batch["available"] < qty:
        raise bad_request(
            f"Insufficient stock for medicine {name} in the selected batch "
            f"({int(batch['available'])} available, {qty} requested).")
    earlier = sum(1 for b in _fefo(batches) if _sellable(b, today) and b["id"] != batch_id
                  and b["expiry"] < batch["expiry"])
    if earlier:
        raise bad_request(
            f"Dispensing {name} from batch {batch['batchNo']} skips {earlier} batch(es) expiring "
            "sooner. Select an override reason to continue.")
    return batch


def _automatic(batches: list[dict], qty: int, today: date, name: str) -> list[tuple[str, int]]:
    skipped, sellable = [], []
    for batch in _fefo(batches):
        if batch["status"] == "Quarantined":
            skipped.append((batch["batchNo"], "quarantined"))
        elif batch["status"] == "WrittenOff":
            skipped.append((batch["batchNo"], "written-off"))
        elif _expired(today, batch["expiry"]):
            skipped.append((batch["batchNo"], "expired"))
        elif batch["available"] > 0:
            sellable.append(batch)
    taken, remaining = [], qty
    for batch in sellable:
        take = min(remaining, int(batch["available"]))
        if take > 0:
            taken.append((batch["id"], take))
            remaining -= take
    if remaining > 0:
        message = f"Insufficient stock for medicine {name} ({qty - remaining} available, {qty} requested)."
        if skipped:
            detail = ", ".join(f"{number} ({reason})" for number, reason in skipped)
            message += f" Unavailable batches: {detail}."
        raise bad_request(message)
    return taken


# --- Movements ----------------------------------------------------------------------------------

def _balance(conn: Connection, tenant: str, medicine_id, batch_id, location: dict) -> dict:
    """getOrCreateStockBalance."""
    key = {"tenantId": tenant, "medicineId": medicine_id, "batchId": batch_id,
           "locationType": location["type"], **_columns(location)}
    where = " AND ".join(f'"{k}" IS NOT DISTINCT FROM :{k}' for k in key)
    base = f'SELECT * FROM pharmacy_stock_balances WHERE {where} AND "deletedAt" IS NULL'
    found = (row(conn, base + ' AND "warehouseBranchId" IS NULL LIMIT 1', **key)
             or row(conn, base + ' ORDER BY "createdAt" ASC LIMIT 1', **key))
    if found:
        return found
    new_id = insert(conn, "pharmacy_stock_balances", stockQty=0, **key)
    return row(conn, "SELECT * FROM pharmacy_stock_balances WHERE id = :i", i=new_id)


def _transaction(conn: Connection, user, **values) -> None:
    number = next_code(conn, user.tenant_id, "STK")
    insert(conn, "pharmacy_stock_transactions", code=f"STK-{number:06d}", tenantId=user.tenant_id,
           referenceType="Manual", createdBy=user.id, amount=values["unitPrice"] * values["quantity"],
           transactionDate=clock.now_local(), **values)


def move(conn: Connection, user, alerts: list, *, medicine_id, batch_id, location: dict, delta: int,
         kind: str, reason: str, notes, reference_id, reference_code, source_pharmacy=None,
         destination_pharmacy=None) -> None:
    """moveSupplyBalance."""
    if delta == 0:
        return
    batch = row(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL', i=batch_id, t=user.tenant_id)
    if not batch:
        raise bad_request("Batch not found for stock movement.")
    balance = _balance(conn, user.tenant_id, medicine_id, batch_id, location)
    previous = int(num(balance["stockQty"]))
    after = previous + delta
    if after < 0:
        raise bad_request(f"Only {previous} of batch {batch['batchNo']} is held there;"
                          f" {-delta} cannot be sent.")
    update(conn, "pharmacy_stock_balances", balance["id"], stockQty=after)
    columns = _columns(location) | {"warehouseId": location["warehouseId"]}
    _transaction(conn, user, medicineId=medicine_id, batchId=batch_id, batchNo=batch["batchNo"],
                 type=kind, quantity=abs(delta), previousStock=previous, newStock=after,
                 unitPrice=num(batch["purchasePrice"]), referenceId=reference_id,
                 referenceCode=reference_code, reason=reason, notes=notes,
                 sourcePharmacyId=source_pharmacy, destinationPharmacyId=destination_pharmacy,
                 **columns)
    mirror(conn, user.tenant_id, medicine_id, alerts)


def shortfall(conn: Connection, user, alerts: list, *, medicine_id, batch_id, location: dict,
              qty: int, note: str, reference_id, reference_code) -> None:
    """postSupplyShortfall."""
    if qty <= 0:
        return
    batch = row(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL FOR UPDATE', i=batch_id, t=user.tenant_id)
    if not batch:
        return
    balance = _balance(conn, user.tenant_id, medicine_id, batch_id, location)
    held = int(num(balance["stockQty"]))
    _transaction(conn, user, medicineId=medicine_id, batchId=batch_id, batchNo=batch["batchNo"],
                 type="Write Off", quantity=qty, previousStock=held, newStock=held,
                 unitPrice=num(batch["purchasePrice"]), referenceId=reference_id,
                 referenceCode=reference_code, reason="Short received in transit", notes=note,
                 **_columns(location))
    update(conn, "pharmacy_medicine_batches", batch["id"],
           stockQty=max(0, int(num(batch["stockQty"])) - qty))
    mirror(conn, user.tenant_id, medicine_id, alerts)


def mirror(conn: Connection, tenant: str, medicine_id, alerts: list) -> None:
    """syncMedicineBatchMirror. Alerts raised are appended, to be sent after the commit."""
    medicine = row(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t'
                         ' AND "deletedAt" IS NULL', i=medicine_id, t=tenant)
    if not medicine:
        raise not_found("Medicine not found")
    batches = medicine_batches(conn, tenant, medicine_id)
    candidates = [_candidate(b, num(b["stockQty"])) for b in batches]
    total = int(sum(max(0, c["available"]) for c in candidates))
    today = clock.now_local().date()
    ordered = _fefo(candidates)
    chosen = next((c for c in ordered if _sellable(c, today)),
                  next((c for c in ordered if c["status"] == "Active"),
                       ordered[0] if ordered else None))
    values = {"stockQty": total}
    expiry = medicine["expiryDate"]
    if chosen:
        source = next(b for b in batches if str(b["id"]) == chosen["id"])
        expiry = source["expiryDate"]
        values |= {"batchNo": chosen["batchNo"], "expiryDate": expiry, "mfgDate": source["mfgDate"]}
    days = None if expiry is None else (expiry - today).days
    if total <= 0:
        status = "Out of Stock"
    elif days is not None and days <= 0:
        status = "Expired"
    elif days is not None and days <= NEAR_EXPIRY_DAYS:
        status = "Near Expiry"
    elif total <= medicine["minStockLevel"]:
        status = "Low Stock"
    else:
        status = "In Stock"
    update(conn, "pharmacy_medicines", medicine["id"], status=status, **values)
    if status in _ALERTS and medicine["status"] != status:
        alerts.append({"medicine_id": str(medicine["id"]), "code": medicine["code"],
                       "name": medicine["name"], "status": status, "stock_qty": total,
                       "min_level": medicine["minStockLevel"],
                       "expiry_date": _iso(expiry)})
