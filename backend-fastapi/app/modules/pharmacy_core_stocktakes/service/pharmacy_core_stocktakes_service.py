"""Physical counts: the sheet snapshots the shelf, approval alone posts the variance."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity, journal, next_code, num
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_stocktakes.repository import pharmacy_core_stocktakes_repository as repo


def _lines(conn: Connection, take_id) -> list[dict]:
    return repo.lines_of(conn, take_id)


def _with_lines(conn, take: dict) -> dict:
    return {**entity(take), "lines": [entity(x) for x in _lines(conn, take["id"])]}


def _take(conn, tenant_id: str, take_id: str, lock: bool = False) -> dict:
    found = repo.find_take(conn, tenant_id, take_id, lock=lock)
    if not found:
        raise not_found("Stock take not found")
    return found


def _location(conn, tenant_id: str, dto: dict) -> dict | None:
    warehouse_id, pharmacy_id = dto.get("warehouseId"), dto.get("pharmacyId")
    if warehouse_id:
        mode = stock.supply_mode(stock.pos_settings(conn, tenant_id))
        if mode != "godown":
            raise bad_request("Warehouse management runs a hub: there is no godown."
                              if mode == "hub" else
                              "Warehouse management is off: there is no godown.")
    location = stock.stock_scope(conn, tenant_id, warehouse_id, pharmacy_id)
    if location or not dto.get("departmentStoreId"):
        return location
    store = repo.find_department_store(conn, tenant_id, dto["departmentStoreId"])
    if not store:
        raise not_found("Department store not found")
    return {"type": "department", "departmentStoreId": str(store["id"])}


def _shelf(conn, tenant_id: str, location: dict | None) -> list[dict]:
    """(medicine, batch, quantity) rows. A single-pharmacy clinic keeps no location balances for
    stock it receives, so its whole shelf is counted against the batch totals."""
    live = {}

    def related(table, row_id):
        key = (table, str(row_id))
        if key not in live:
            live[key] = repo.live_related(conn, tenant_id, table, row_id)
        return live[key]

    if not location and stock.pos_settings(conn, tenant_id)["enableMultiplePharmacies"] is not True:
        rows = repo.batch_totals(conn, tenant_id)
    else:
        where, params = stock.location_where(location) if location else ("true", {})
        rows = repo.location_balances(conn, tenant_id, where, params)
    return [{**r, "medicine": related("pharmacy_medicines", r["medicineId"]),
             "batch": related("pharmacy_medicine_batches", r["batchId"])} for r in rows]


def start(conn, user, dto: dict) -> dict:
    tenant = user.tenant_id
    location = _location(conn, tenant, dto)
    kind = location["type"] if location else None
    rack = (dto.get("rackFilter") or "").strip()
    take = repo.insert_take(conn, {
        "tenantId": tenant, "code": next_code(conn, tenant, "STK-TAKE"),
        "locationType": kind or "warehouse",
        "warehouseId": location["warehouseId"] if kind == "warehouse" else None,
        "pharmacyId": location["pharmacyId"] if kind == "pharmacy" else None,
        "departmentStoreId": location["departmentStoreId"] if kind == "department" else None,
        "rackFilter": rack or None, "status": "Counting", "countedByUserId": user.id,
        "startedAt": datetime.now(), "notes": (dto.get("notes") or "").strip() or None})
    for row in _shelf(conn, tenant, location):
        medicine, batch = row["medicine"] or {}, row["batch"] or {}
        if dto.get("rackFilter") and not (medicine.get("rackLocation") or "").lower().startswith(
                rack.lower()):
            continue
        repo.insert_line(conn, {
            "tenantId": tenant, "stockTakeId": take["id"], "medicineId": row["medicineId"],
            "medicineName": medicine.get("name", "Unknown"), "batchId": row["batchId"],
            "batchNo": batch.get("batchNo", ""), "rackLocation": medicine.get("rackLocation"),
            "systemQty": row["stockQty"] or 0, "countedQty": None, "varianceQty": 0,
            "unitCost": float(batch.get("purchasePrice") or 0), "varianceValue": 0})
    return _with_lines(conn, take)


def record_counts(conn, user, take_id: str, dto: dict) -> dict:
    take = _take(conn, user.tenant_id, take_id, lock=True)
    if take["status"] != "Counting":
        raise bad_request(f"This count is {take['status'].lower()} and can no longer be edited.")
    for entry in dto["lines"]:
        line = repo.find_line(conn, user.tenant_id, entry["lineId"])
        if not line or line["stockTakeId"] != take["id"]:
            raise bad_request("Count line does not belong to this stock take.")
        counted = max(0, int(entry["countedQty"]))
        variance = counted - (line["systemQty"] or 0)
        values = {"countedQty": counted, "varianceQty": variance,
                  "varianceValue": round2(variance * float(line["unitCost"] or 0))}
        if "reasonCode" in entry:
            values["reasonCode"] = entry["reasonCode"]
        if "notes" in entry:
            values["notes"] = (entry["notes"] or "").strip() or None
        repo.update_line(conn, line, values)
    lines = _lines(conn, take["id"])
    total = round2(sum(float(x["varianceValue"] or 0) for x in lines))
    values = {"varianceValue": total}
    if dto.get("submit"):
        unexplained = [x for x in lines if x["varianceQty"] != 0 and not x["reasonCode"]]
        if unexplained:
            raise bad_request(f"{len(unexplained)} line(s) show a variance with no reason code."
                              " Every discrepancy needs one before the sheet can be submitted.")
        values |= {"status": "Submitted", "submittedAt": datetime.now()}
    saved = repo.update_take(conn, take, values)
    return {**entity(saved), "varianceValue": num(total)}


def approve(conn, request: Request, user, take_id: str) -> dict:
    tenant = user.tenant_id
    take = _take(conn, tenant, take_id, lock=True)
    if take["status"] != "Submitted":
        raise bad_request("Only a submitted count can be approved.")
    if str(take["countedByUserId"]) == str(user.id):
        raise bad_request("A stock take must be approved by someone other than the person who"
                          " counted it.")
    location = None
    if take["departmentStoreId"]:
        location = {"type": "department", "departmentStoreId": str(take["departmentStoreId"])}
    elif take["pharmacyId"]:
        location = stock.stock_scope(conn, tenant, None, str(take["pharmacyId"]))
    elif take["warehouseId"]:
        location = {"type": "warehouse", "warehouseId": str(take["warehouseId"])}
    lines = _lines(conn, take["id"])
    for line in lines:
        variance = line["varianceQty"]
        if not variance:
            continue
        medicine = repo.find_medicine(conn, tenant, line["medicineId"])
        if not medicine:
            raise not_found("Medicine not found")
        stock.apply_batch_delta(conn, user, medicine, line["batchId"], -variance, {
            "type": "Adjustment", "referenceType": "Stock Take", "referenceId": take["id"],
            "referenceCode": take["code"],
            "reason": f"Stock take variance — {line['reasonCode'] or 'Counting Error'}",
            "notes": line["notes"], "unitPrice": float(line["unitCost"] or 0),
            "location": location})
    saved = repo.update_take(conn, take, {
        "status": "Approved", "approvedByUserId": user.id, "approvedAt": datetime.now()})
    result = {**entity(saved), "lines": [entity(x) for x in lines]}
    journal(conn, request, user, "UPDATE", "pharmacy_stock_take", take["id"], None, result)
    return result


def cancel(conn, request: Request, user, take_id: str, reason: str | None) -> dict:
    take = _take(conn, user.tenant_id, take_id, lock=True)
    if take["status"] == "Approved":
        raise bad_request("This count has been approved and its variance posted. Start a new count"
                          " to correct it.")
    if take["status"] == "Cancelled":
        raise bad_request("This count is already cancelled.")
    before = entity(take)
    saved = entity(repo.update_take(conn, take, {"status": "Cancelled"}))
    journal(conn, request, user, "STATUS_CHANGE", "pharmacy_stock_take", take["id"], before,
            {**saved, "cancelReason": (reason or "").strip() or None})
    return saved


def list_takes(conn, tenant_id: str, query: dict) -> list:
    branch = query.get("branchId")
    # A single-pharmacy clinic counts with no location, so a branch filter would hide every sheet.
    branch_filter = bool(branch) and (
        stock.pos_settings(conn, tenant_id)["enableMultiplePharmacies"] is True)
    rows = repo.list_takes(conn, tenant_id, query.get("status"), branch_filter, branch)

    def name(table, row_id):
        if not row_id:
            return None
        found = repo.name_of(conn, tenant_id, table, row_id)
        return found["name"] if found else None

    return [{**entity(r), "warehouseName": name("pharmacy_warehouses", r["warehouseId"]),
             "pharmacyName": name("pharmacy_locations", r["pharmacyId"]),
             "departmentStoreName": name("pharmacy_department_stores", r["departmentStoreId"])}
            for r in rows]


def get_take(conn, tenant_id: str, take_id: str) -> dict:
    take = _take(conn, tenant_id, take_id)
    lines = []
    for line in _lines(conn, take["id"]):
        medicine = repo.medicine_any(conn, tenant_id, line["medicineId"]) or {}
        lines.append({**entity(line),
                      "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                      "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                      "unitsPerPurchaseUnit": max(1, int(medicine.get("unitsPerPurchaseUnit") or 1))})
    return {**entity(take), "lines": lines}
