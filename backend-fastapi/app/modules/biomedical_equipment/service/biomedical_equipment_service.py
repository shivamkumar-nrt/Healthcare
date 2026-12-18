"""The equipment register and its contracts. Port of biomedical-equipment.service.ts."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.biomedical_rules import add_days, days_between, ranges_overlap
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.ipd_second import save, utc_now
from app.modules.biomedical_equipment.repository import biomedical_equipment_repository as repo
from app.modules.biomedical_equipment.entity.biomedical_equipment_entity import FIELDS


def _conflict(message: str) -> ApiError:
    return ApiError(409, message)


def _fields(dto: dict) -> dict:
    values = {key: dto.get(key) for key in FIELDS}
    cost = dto.get("purchaseCost")
    values["purchaseCost"] = None if cost is None else bme.js_string(cost)
    return values


def _snapshot(row: dict) -> dict:
    return {"name": row["name"], "categoryId": row["categoryId"], "wardId": row["wardId"],
            "roomId": row["roomId"], "departmentId": row["departmentId"],
            "criticality": row["criticality"], "status": row["status"],
            "serialNumber": row["serialNumber"]}


# ── Register ──

def _page(query: dict) -> tuple[int, int]:
    page, limit = query.get("page"), query.get("limit")
    return (1 if page is None else page), (25 if limit is None else limit)


def list_equipment(request: Request, user: User, query: dict) -> dict:
    page, limit = _page(query)
    with request.app.state.engine.connect() as conn:
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        if not branches:
            return {"items": [], "total": 0, "page": page, "limit": limit}
        total, rows = repo.list_equipment_page(conn, user.tenant_id, branches, query, page, limit)
        return {"items": _decorate(conn, user.tenant_id, rows), "total": total, "page": page,
                "limit": limit}


def get_equipment(request: Request, user: User, equipment_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return _get(conn, request, user, equipment_id)


def _get(conn: Connection, request: Request, user: User, equipment_id: str) -> dict:
    row = bme.find_equipment(conn, request, user, equipment_id)
    return _decorate(conn, user.tenant_id, [row])[0]


def locations(request: Request, user: User, branch_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        bme.assert_branch(conn, user, branch_id)
        wards = repo.ward_options(conn, user.tenant_id, branch_id)
        rooms = repo.room_options(conn, user.tenant_id, branch_id)
        departments = repo.department_options(conn, user.tenant_id)
    return {"wards": wards, "rooms": rooms, "departments": departments}


def _category_for(conn: Connection, tenant_id: str, dto: dict, require_active: bool) -> dict:
    """checkRefs: the category, the vendor, the department and the date order."""
    category = repo.find_category(conn, dto["categoryId"], tenant_id)
    if not category or (require_active and not category["isActive"]):
        raise bad_request("Pick an active category")
    if dto.get("supplierVendorId"):
        _assert_vendor(conn, tenant_id, dto["supplierVendorId"])
    if dto.get("departmentId"):
        if not repo.department_exists(conn, dto["departmentId"], tenant_id):
            raise bad_request("Department not found")
    purchase, installed = dto.get("purchaseDate"), dto.get("installationDate")
    if purchase and installed and installed < purchase:
        raise bad_request("Installation date cannot be before the purchase date")
    return category


def _assert_vendor(conn: Connection, tenant_id: str, vendor_id: str) -> None:
    if not repo.vendor_exists(conn, vendor_id, tenant_id):
        raise bad_request("Vendor not found")


def _location(conn: Connection, tenant_id: str, branch_id: str, ward_id, room_id) -> dict:
    """The ward and room must be in the branch; a room inside a ward fills in the ward."""
    if ward_id:
        if not repo.ward_in_branch(conn, ward_id, tenant_id, branch_id):
            raise bad_request("Ward not found in this branch")
    if room_id:
        room = repo.find_room(conn, room_id, tenant_id, branch_id)
        if not room:
            raise bad_request("Room not found in this branch")
        if room["wardId"] and ward_id and room["wardId"] != ward_id:
            raise bad_request("This room is in a different ward")
        if room["wardId"] and not ward_id:
            ward_id = room["wardId"]
    return {"wardId": ward_id, "roomId": room_id}


def create_equipment(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        bme.assert_branch(conn, user, dto["branchId"])
        category = _category_for(conn, tenant, dto, True)
        place = _location(conn, tenant, dto["branchId"], dto.get("wardId"), dto.get("roomId"))
        today = bme.today(conn, tenant)
    with engine.begin() as conn:
        code = bme.next_number(conn, tenant, "equipment")
        values = {**_fields(dto), **place}
        created = repo.insert_equipment(conn, {"t": tenant, "code": code, "user": user.id, **values})
        if category["pmIntervalDays"]:
            # A category with a PM interval starts the item on that schedule.
            repo.insert_pm_schedule(
                conn, {"t": tenant, "b": values["branchId"], "e": created,
                       "days": category["pmIntervalDays"], "user": user.id,
                       "due": add_days(dto.get("installationDate") or today,
                                       category["pmIntervalDays"])})
        bme.audit(conn, request, user, "CREATE", "bme_equipment", str(created), None,
                  {"assetCode": code, "name": values["name"], "branchId": values["branchId"]})
    with engine.connect() as conn:
        return _get(conn, request, user, str(created))


def update_equipment(request: Request, user: User, equipment_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        row = bme.find_equipment(conn, request, user, equipment_id)
        if row["status"] == "Condemned":
            raise bad_request("A condemned item cannot be edited")
        if dto["branchId"] != row["branchId"]:
            raise bad_request("Equipment cannot be moved to another branch here")
        _category_for(conn, tenant, dto, dto["categoryId"] != row["categoryId"])
        place = _location(conn, tenant, row["branchId"], dto.get("wardId"), dto.get("roomId"))
        changes = {**_fields(dto), **place}
        after = save(conn, "bme_equipment", row, changes)
        bme.audit(conn, request, user, "UPDATE", "bme_equipment", equipment_id, _snapshot(row),
                  _snapshot(after))
    with engine.connect() as conn:
        return _get(conn, request, user, equipment_id)


def set_status(request: Request, user: User, equipment_id: str, status: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        row = bme.find_equipment(conn, request, user, equipment_id)
        if row["status"] == "Condemned":
            raise bad_request("A condemned item cannot change status")
        if row["status"] == "Breakdown" and _count_tickets(conn, equipment_id, True) > 0:
            raise bad_request("Resolve the open breakdown ticket first")
        changed = repo.update_status(conn, status, equipment_id, row["status"])
        if not changed:
            raise _conflict("The item changed meanwhile; reload and try again")
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_equipment", equipment_id,
                  {"status": row["status"]}, {"status": status})
    with engine.connect() as conn:
        return _get(conn, request, user, equipment_id)


def _count_tickets(conn: Connection, equipment_id: str, down_only: bool) -> int:
    return repo.count_tickets(conn, equipment_id, down_only)


def condemn(request: Request, user: User, equipment_id: str, reason: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        row = bme.find_equipment(conn, request, user, equipment_id)
        if row["status"] == "Condemned":
            raise bad_request("Already condemned")
        if _count_tickets(conn, equipment_id, False):
            raise bad_request("Close or cancel the open complaint tickets first")
        repo.condemn(conn, utc_now(), reason, equipment_id)
        repo.deactivate_pm_schedules(conn, equipment_id)
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_equipment", equipment_id,
                  {"status": row["status"]}, {"status": "Condemned", "reason": reason})
    with engine.connect() as conn:
        return _get(conn, request, user, equipment_id)


def remove(request: Request, user: User, equipment_id: str) -> None:
    with request.app.state.engine.begin() as conn:
        row = bme.find_equipment(conn, request, user, equipment_id)
        history = repo.history_count(conn, equipment_id)
        if history > 0:
            raise bad_request("This item has history. Condemn it instead of deleting.")
        repo.delete_pm_schedules(conn, equipment_id)
        repo.delete_equipment(conn, equipment_id)
        bme.audit(conn, request, user, "DELETE", "bme_equipment", equipment_id, _snapshot(row),
                  None)


# ── Import from Procedures ──

def importable(request: Request, user: User) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        rows = repo.importable_assets(conn, user.tenant_id)
        allowed = set(bme.branch_ids(conn, request, user))
    return [r for r in rows if not r["branchId"] or r["branchId"] in allowed]


def import_assets(request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        bme.assert_branch(conn, user, dto["branchId"])
        category = repo.find_active_category(conn, dto["categoryId"], tenant)
        if not category:
            raise bad_request("Pick an active category")
        allowed = set(bme.branch_ids(conn, request, user))
        requested = list(dict.fromkeys(dto["assetIds"]))  # a repeated id counts once
        assets = repo.find_assets(conn, tenant, requested)
        found = {a["id"] for a in assets}
        not_found_count = len([i for i in requested if i not in found])
        imported = already = 0
        repo.advisory_lock(conn, f"bme-import:{tenant}")
        for asset in assets:
            exists = repo.is_imported(conn, tenant, asset["id"])
            if exists:
                already += 1
                continue
            branch = asset["branchId"] if asset["branchId"] and asset["branchId"] in allowed \
                else dto["branchId"]
            status = ("Under Maintenance" if asset["status"] == "Under Maintenance"
                      else "Out of Service" if asset["status"] == "Retired" else "In Service")
            code = bme.next_number(conn, tenant, "equipment")
            created = repo.insert_imported_equipment(
                conn, {"t": tenant, "b": branch, "code": code, "name": asset["name"][:200],
                       "cat": category["id"],
                       "make": (asset["manufacturer"][:120]
                                if asset["manufacturer"] is not None else None),
                       "model": asset["modelNumber"], "serial": asset["serialNumber"],
                       "dept": asset["departmentId"],
                       "note": (asset["locationLabel"][:200]
                                if asset["locationLabel"] is not None else None),
                       "status": status, "purchased": asset["purchaseDate"],
                       "asset": asset["id"], "user": user.id})
            warranty = asset["warrantyExpiryDate"]
            if warranty:
                purchased = asset["purchaseDate"]
                start = purchased if purchased and purchased <= warranty else warranty
                repo.insert_warranty_contract(
                    conn, {"t": tenant, "b": branch, "e": created, "start": start,
                           "end": warranty, "user": user.id})
            imported += 1
        bme.audit(conn, request, user, "CREATE", "bme_equipment_import", tenant, None,
                  {"requested": len(requested), "imported": imported, "alreadyImported": already,
                   "notFound": not_found_count})
    return {"imported": imported, "skipped": len(requested) - imported,
            "alreadyImported": already, "notFound": not_found_count}


# ── Contracts ──

def list_contracts(request: Request, user: User, query: dict) -> dict:
    page, limit = _page(query)
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        if not branches:
            return {"items": [], "total": 0, "page": page, "limit": limit}
        settings = bme.settings(conn, tenant)
        today = bme.today(conn, tenant)
        total, rows = repo.list_contracts_page(
            conn, tenant, branches, query, today, add_days(today, settings["expiryAlertDays"]),
            page, limit)
        items = _decorate_contracts(conn, rows, today, settings["expiryAlertDays"])
    return {"items": items, "total": total, "page": page, "limit": limit}


def _contract_out(conn: Connection, user: User, row: dict) -> dict:
    settings = bme.settings(conn, user.tenant_id)
    today = bme.today(conn, user.tenant_id)
    return _decorate_contracts(conn, [row], today, settings["expiryAlertDays"])[0]


def _no_overlap(conn: Connection, equipment_id: str, nxt: dict, ignore_id: str | None = None) -> None:
    """Locks the item's contracts for this transaction and refuses a clash."""
    repo.advisory_lock(conn, f"bme-contract:{equipment_id}")
    existing = repo.contracts_of(conn, equipment_id)

    def kind(contract_type: str) -> str:
        return "W" if contract_type == "Warranty" else "S"

    for c in existing:
        if (c["id"] != ignore_id and kind(c["contractType"]) == kind(nxt["contractType"])
                and ranges_overlap((c["startDate"], c["endDate"]),
                                   (nxt["startDate"], nxt["endDate"]))):
            said = f'This overlaps {c["contractType"]} {c["contractNumber"] or ""} ' \
                   f'({c["startDate"]} to {c["endDate"]})'
            raise _conflict(" ".join(said.split()))


def create_contract(request: Request, user: User, dto: dict) -> dict:
    if dto["endDate"] < dto["startDate"]:
        raise bad_request("End date must be on or after the start date")
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        equipment = bme.find_equipment(conn, request, user, dto["equipmentId"])
        if equipment["status"] == "Condemned":
            raise bad_request("A condemned item cannot get a contract")
        if dto.get("vendorId"):
            _assert_vendor(conn, tenant, dto["vendorId"])
        bme.assert_file(conn, tenant, dto.get("documentFileId"))
        _no_overlap(conn, equipment["id"], dto)
        value = dto.get("contractValue")
        row = {
            "tenantId": tenant, "branchId": equipment["branchId"], "equipmentId": equipment["id"],
            "vendorId": dto.get("vendorId"), "contractType": dto["contractType"],
            "contractNumber": dto.get("contractNumber"), "startDate": dto["startDate"],
            "endDate": dto["endDate"],
            "contractValue": None if value is None else bme.js_string(value),
            "visitsPerYear": dto.get("visitsPerYear"), "terms": dto.get("terms"),
            "documentFileId": dto.get("documentFileId"), "cancelledAt": None,
            "cancelReason": None,
        }
        created = repo.insert_contract(conn, {**row, "user": user.id})
        row["id"] = str(created)
        bme.audit(conn, request, user, "CREATE", "bme_contract", row["id"], None,
                  {"equipmentId": equipment["id"], "contractType": row["contractType"],
                   "startDate": row["startDate"], "endDate": row["endDate"]})
    with request.app.state.engine.connect() as conn:
        return _contract_out(conn, user, row)


def _contract_audit(row: dict) -> dict:
    return {"vendorId": row["vendorId"], "contractType": row["contractType"],
            "contractNumber": row["contractNumber"], "startDate": row["startDate"],
            "endDate": row["endDate"], "contractValue": bme.money(row["contractValue"]),
            "visitsPerYear": row["visitsPerYear"], "terms": row["terms"],
            "documentFileId": row["documentFileId"]}


def _contract_row(conn: Connection, user: User, contract_id: str, lock: bool = False) -> dict:
    row = repo.find_contract(conn, contract_id, user.tenant_id, lock)
    if not row:
        raise not_found("Contract not found")
    return row


def update_contract(request: Request, user: User, contract_id: str, dto: dict) -> dict:
    if dto["endDate"] < dto["startDate"]:
        raise bad_request("End date must be on or after the start date")
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        found = _contract_row(conn, user, contract_id)
        bme.find_equipment(conn, request, user, found["equipmentId"])
        if dto.get("vendorId"):
            _assert_vendor(conn, tenant, dto["vendorId"])
        bme.assert_file(conn, tenant, dto.get("documentFileId"))
        _no_overlap(conn, found["equipmentId"], dto, contract_id)
        current = _contract_row(conn, user, contract_id, lock=True)
        if current["cancelledAt"]:
            raise bad_request("A cancelled contract cannot be edited")
        before = _contract_audit(current)
        value = dto.get("contractValue")
        changes = {
            "vendorId": dto.get("vendorId"), "contractType": dto["contractType"],
            "contractNumber": dto.get("contractNumber"), "startDate": dto["startDate"],
            "endDate": dto["endDate"],
            "contractValue": None if value is None else bme.js_string(value),
            "visitsPerYear": dto.get("visitsPerYear"), "terms": dto.get("terms"),
            # Left out means "keep the document that is there".
            "documentFileId": (dto["documentFileId"] if "documentFileId" in dto
                               else current["documentFileId"]),
        }
        saved = save(conn, "bme_contracts", current, changes)
        bme.audit(conn, request, user, "UPDATE", "bme_contract", contract_id, before,
                  _contract_audit(saved))
    with request.app.state.engine.connect() as conn:
        return _contract_out(conn, user, saved)


def cancel_contract(request: Request, user: User, contract_id: str, reason: str) -> dict:
    with request.app.state.engine.begin() as conn:
        row = _contract_row(conn, user, contract_id)
        bme.find_equipment(conn, request, user, row["equipmentId"])
        done = repo.cancel_contract(conn, utc_now(), reason, contract_id)
        if not done:
            raise bad_request("This contract is already cancelled")
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_contract", contract_id, None,
                  {"cancelled": True, "reason": reason})
        fresh = _contract_row(conn, user, contract_id)
        return _contract_out(conn, user, fresh)


# ── Responses ──

def _aggregates(conn: Connection, tenant_id: str, ids: list[str]) -> dict:
    if not ids:
        return {}
    today = bme.today(conn, tenant_id)
    rows = repo.aggregates(conn, tenant_id, ids, today)
    return {row["id"]: row for row in rows}


def _decorate(conn: Connection, tenant_id: str, rows: list[dict]) -> list[dict]:
    aggregates = _aggregates(conn, tenant_id, [r["id"] for r in rows])
    names = {table: bme.lookup(conn, table, [r[column] for r in rows])
             for table, column in (("bme_categories", "categoryId"), ("branches", "branchId"),
                                   ("hospital_wards", "wardId"), ("procedure_rooms", "roomId"),
                                   ("departments", "departmentId"),
                                   ("bme_vendors", "supplierVendorId"))}

    def named(table: str, row: dict, column: str):
        return names[table].get(row[column]) if row[column] else None

    items = []
    for r in rows:
        a = aggregates.get(r["id"]) or {}
        items.append({
            "id": r["id"], "assetCode": r["assetCode"], "name": r["name"],
            "branchId": r["branchId"], "branchName": names["branches"].get(r["branchId"], ""),
            "categoryId": r["categoryId"],
            "categoryName": names["bme_categories"].get(r["categoryId"], ""),
            "make": r["make"], "model": r["model"], "serialNumber": r["serialNumber"],
            "departmentId": r["departmentId"],
            "departmentName": named("departments", r, "departmentId"),
            "wardId": r["wardId"], "wardName": named("hospital_wards", r, "wardId"),
            "roomId": r["roomId"], "roomName": named("procedure_rooms", r, "roomId"),
            "locationNote": r["locationNote"], "criticality": r["criticality"],
            "status": r["status"], "purchaseDate": r["purchaseDate"],
            "purchaseCost": bme.money(r["purchaseCost"]),
            "installationDate": r["installationDate"],
            "supplierVendorId": r["supplierVendorId"],
            "supplierVendorName": named("bme_vendors", r, "supplierVendorId"),
            "procedureAssetId": r["procedureAssetId"], "notes": r["notes"],
            "condemnedAt": bme.iso(r["condemnedAt"]), "condemnReason": r["condemnReason"],
            "nextPmDue": a.get("nextPmDue"),
            "calibrationValidUntil": a.get("calibrationValidUntil"),
            "contractEndDate": a.get("contractEndDate"), "contractType": a.get("contractType"),
            "openTickets": a.get("openTickets") or 0, "createdAt": bme.iso(r["createdAt"]),
        })
    return items


def _decorate_contracts(conn: Connection, rows: list[dict], today: str, alert_days: int) -> list[dict]:
    ids = list(dict.fromkeys(r["equipmentId"] for r in rows))
    equipment = {e["id"]: e for e in repo.equipment_names(conn, ids)} if ids else {}
    vendors = bme.lookup(conn, "bme_vendors", [r["vendorId"] for r in rows])
    items = []
    for c in rows:
        days_left = days_between(today, c["endDate"])
        left = None if days_left != days_left else days_left  # NaN is null in JSON
        if c["cancelledAt"]:
            state = "Cancelled"
        elif c["startDate"] > today:
            state = "Upcoming"
        elif days_left < 0:
            state = "Expired"
        else:
            state = "Expiring" if days_left <= alert_days else "Active"
        e = equipment.get(c["equipmentId"])
        items.append({
            "id": c["id"], "equipmentId": c["equipmentId"],
            "assetCode": e["assetCode"] if e else "", "equipmentName": e["name"] if e else "",
            "vendorId": c["vendorId"],
            "vendorName": vendors.get(c["vendorId"]) if c["vendorId"] else None,
            "contractType": c["contractType"], "contractNumber": c["contractNumber"],
            "startDate": c["startDate"], "endDate": c["endDate"],
            "contractValue": bme.money(c["contractValue"]), "visitsPerYear": c["visitsPerYear"],
            "terms": c["terms"], "documentFileId": c["documentFileId"], "state": state,
            "daysLeft": left, "cancelledAt": bme.iso(c["cancelledAt"]),
            "cancelReason": c["cancelReason"],
        })
    return items
