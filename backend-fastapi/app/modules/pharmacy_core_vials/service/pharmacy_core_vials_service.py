"""Multi-dose vials: pack stock stays whole, an opened vial holds the fraction."""

import math
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Connection

from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_allocate import fefo_order
from app.core.pharmacy_common import (
    entity,
    find,
    insert,
    next_code,
    num,
    update,
)
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core_vials.repository import pharmacy_core_vials_repository as repo
from app.modules.pharmacy_core_vials.entity.pharmacy_core_vials_entity import VIALS


def round3(value) -> float:
    return num(math.floor(float(value or 0) * 1000 + 0.5) / 1000)


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def _relation(conn, table: str, tenant_id: str, row_id) -> dict | None:
    return repo.relation(conn, table, tenant_id, row_id)


def list_open(conn: Connection, tenant_id: str, query: dict) -> list:
    rows = repo.list_open(conn, tenant_id, query)
    return [{**entity(r),
             "medicine": _relation(conn, "pharmacy_medicines", tenant_id, r["medicineId"]),
             "batch": _relation(conn, "pharmacy_medicine_batches", tenant_id, r["batchId"])}
            for r in rows]


def open_vial(conn, user, dto: dict) -> dict:
    """One whole vial leaves the shelf and its contents become an open record."""
    tenant = user.tenant_id
    medicine = find(conn, "pharmacy_medicines", tenant, dto["medicineId"])
    if not medicine:
        raise not_found("Medicine not found")
    name = medicine["name"]
    if not medicine["isMultiDose"]:
        raise bad_request(f"{name} is not marked as a multi-dose item, so it has no vials to open.")
    units = num(medicine["unitsPerVial"])
    if units <= 0:
        raise bad_request(f"{name} does not say how many doses a vial holds.")
    batch = find(conn, "pharmacy_medicine_batches", tenant, dto["batchId"])
    if not batch:
        raise not_found("Batch not found")
    number = batch["batchNo"]
    if batch["medicineId"] != medicine["id"]:
        raise bad_request(f"Batch {number} is not a batch of {name}.")
    if batch["status"] != "Active":
        raise bad_request(f"Batch {number} is {batch['status'].lower()} and must not be opened.")
    expiry = str(batch["expiryDate"])[:10]
    if stock.batch_expired(expiry):
        raise bad_request(f"Batch {number} expired on {expiry} and must not be opened.")

    opened = datetime.now()
    in_use = opened.astimezone(UTC) + timedelta(days=max(0, int(num(medicine["inUseDays"]))))
    beyond = min(in_use.date().isoformat(), expiry)
    notes = (dto.get("notes") or "").strip() or None
    row = insert(conn, VIALS, {
        "tenantId": tenant, "code": next_code(conn, tenant, "VIA"),
        "medicineId": str(medicine["id"]), "batchId": str(batch["id"]), "openedAt": opened,
        "openedByUserId": user.id, "beyondUseDate": beyond, "totalUnits": units,
        "remainingUnits": units, "isClosed": False, "closeReason": None, "closedAt": None,
        "wastedUnits": 0, "notes": notes})
    location = stock.stock_scope(conn, tenant, dto.get("warehouseId"), dto.get("pharmacyId"))
    stock.apply_batch_delta(conn, user, medicine, str(batch["id"]), 1, {
        "type": "Vial Opened", "referenceType": "Open Vial", "referenceId": row["id"],
        "referenceCode": row["code"], "reason": f"Vial opened, usable until {beyond}",
        "notes": notes, "location": location})
    # The saved object keeps the numbers it was given; only defaulted columns are read back.
    return {**entity(row), "totalUnits": units, "remainingUnits": units}


def _spend(conn, vial: dict, remaining) -> None:
    values = {"remainingUnits": remaining}
    if remaining <= 0:
        values |= {"isClosed": True, "closeReason": "Emptied", "closedAt": datetime.now()}
    update(conn, VIALS, vial, values)


def draw(conn, user, dto: dict) -> dict:
    """Open vials earliest beyond-use date first, then freshly pierced packs by FEFO."""
    tenant, wanted = user.tenant_id, dto["units"]
    medicine = find(conn, "pharmacy_medicines", tenant, dto["medicineId"])
    if not medicine or not medicine["isMultiDose"]:
        raise bad_request("This medicine is not dispensed from vials.")
    vials = repo.open_vials_of_medicine(conn, tenant, medicine["id"])
    batches = repo.active_batches_of_medicine(conn, tenant, medicine["id"])
    today = _today()
    outstanding, plan = round3(max(0, wanted)), []
    usable = [v for v in vials if num(v["remainingUnits"]) > 0
              and today <= str(v["beyondUseDate"])[:10]]
    for vial in sorted(usable, key=lambda v: (str(v["beyondUseDate"])[:10], v["openedAt"])):
        if outstanding <= 0:
            break
        take = round3(min(outstanding, num(vial["remainingUnits"])))
        if take <= 0:
            continue
        plan.append((vial, take))
        outstanding = round3(outstanding - take)
    to_open = 0
    if outstanding > 0:
        per_vial = max(1, num(medicine["unitsPerVial"]) or 1)
        sealed = sum(b["stockQty"] or 0 for b in batches)
        to_open = min(math.ceil(outstanding / per_vial), max(0, sealed))
        short = round3(max(0, outstanding - round3(to_open * per_vial)))
        if short > 0:
            raise bad_request(f"Only {round3(wanted - short)} of {wanted} doses of"
                              f" {medicine['name']} are available.")

    draws = []
    for vial, take in plan:
        _spend(conn, vial, round3(num(vial["remainingUnits"]) - take))
        draws.append({"vialId": str(vial["id"]), "code": vial["code"], "units": take})
    opened_ids: list = []
    left = round3(wanted - sum(take for _, take in plan))
    for batch in fefo_order(batches):
        available = batch["stockQty"] or 0
        while to_open > 0 and available > 0:
            opened = open_vial(conn, user, {
                "medicineId": dto["medicineId"], "batchId": str(batch["id"]),
                "pharmacyId": dto.get("pharmacyId"), "warehouseId": dto.get("warehouseId"),
                "notes": "Opened to complete a dose"})
            opened_ids.append(opened["id"])
            available -= 1
            to_open -= 1
            take = round3(min(left, opened["totalUnits"]))
            if take > 0:
                row = find(conn, VIALS, tenant, opened["id"])
                _spend(conn, row, round3(opened["totalUnits"] - take))
                draws.append({"vialId": opened["id"], "code": opened["code"], "units": take})
                left = round3(left - take)
    return {"draws": draws, "openedVialIds": opened_ids, "shortfallUnits": 0}


def sweep(conn, tenant_id: str) -> dict:
    """Close vials past their beyond-use date, keeping what was left as waste."""
    vials = repo.all_open_vials(conn, tenant_id)
    today, codes, wasted = _today(), [], 0
    for vial in vials:
        remaining = num(vial["remainingUnits"])
        if remaining <= 0 or today <= str(vial["beyondUseDate"])[:10]:
            continue
        waste = round3(remaining)
        update(conn, VIALS, vial, {
            "isClosed": True, "closeReason": "Beyond Use Date", "closedAt": datetime.now(),
            "wastedUnits": waste, "remainingUnits": 0})
        wasted = round3(wasted + waste)
        codes.append(vial["code"])
    return {"closed": len(codes), "wastedUnits": wasted, "vials": codes}


def discard(conn, tenant_id: str, vial_id: str, dto: dict) -> dict:
    vial = find(conn, VIALS, tenant_id, vial_id, lock=True)
    if not vial:
        raise not_found("Open vial not found")
    if vial["isClosed"]:
        raise bad_request(f"Vial {vial['code']} is already closed as {vial['closeReason']}.")
    wasted = round3(vial["remainingUnits"])
    saved = update(conn, VIALS, vial, {
        "isClosed": True, "closeReason": dto["reason"], "closedAt": datetime.now(),
        "wastedUnits": wasted, "remainingUnits": 0,
        "notes": (dto.get("notes") or "").strip() or vial["notes"]})
    return {**entity(saved), "wastedUnits": wasted, "remainingUnits": 0,
            "updatedAt": iso_utc(saved["updatedAt"])}
