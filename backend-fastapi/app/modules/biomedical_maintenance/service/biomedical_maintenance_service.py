"""Preventive maintenance and calibration. Port of biomedical-maintenance.service.ts."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.core.biomedical_rules import add_days, days_between, pm_due_state
from app.core.ipd_second import staff_names
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.guards.auth import User
from app.modules.biomedical_maintenance.repository import biomedical_maintenance_repository as repo


def _page(query: dict) -> tuple[int, int]:
    page, limit = query.get("page"), query.get("limit")
    return (1 if page is None else page), (25 if limit is None else limit)


def _assert_vendor(conn: Connection, tenant_id: str, vendor_id: str) -> None:
    found = repo.vendor_exists(conn, tenant_id, vendor_id)
    if not found:
        raise bad_request("Vendor not found")


# ── PM schedules ──

def _schedules(conn: Connection, request: Request, user: User, query: dict) -> dict:
    page, limit = _page(query)
    branches = bme.branch_ids(conn, request, user, query.get("branchId"))
    if not branches:
        return {"items": [], "total": 0, "page": page, "limit": limit}
    settings = bme.settings(conn, user.tenant_id)
    today = bme.today(conn, user.tenant_id)
    where, params = [], {"t": user.tenant_id, "branches": branches}
    if query.get("equipmentId"):
        params["equipment"] = query["equipmentId"]
        where.append('p."equipmentId" = :equipment')
    else:
        where.append("p.\"isActive\" AND e.status <> 'Condemned'")
    if query.get("due") == "Overdue":
        params["today"] = today
        where.append('p."nextDueDate" < CAST(:today AS date)')
    elif query.get("due") == "Due":
        params["soon"] = add_days(today, settings["pmDueSoonDays"])
        where.append('p."nextDueDate" <= CAST(:soon AS date)')
    rows = repo.schedule_rows(conn, where, params, limit, (page - 1) * limit)
    wards = bme.lookup(conn, "hospital_wards", [r["wardId"] for r in rows])
    return {"items": [_schedule(r, today, settings["pmDueSoonDays"], wards) for r in rows],
            "total": int(rows[0]["total"]) if rows else 0, "page": page, "limit": limit}


def _schedule(r: dict, today: str, due_soon_days: int, wards: dict) -> dict:
    return {
        "id": r["id"], "equipmentId": r["equipmentId"], "assetCode": r["assetCode"],
        "equipmentName": r["equipmentName"],
        "wardName": wards.get(r["wardId"]) if r["wardId"] else None,
        "criticality": r["criticality"], "title": r["title"], "intervalDays": r["intervalDays"],
        "checklist": r["checklist"] if isinstance(r["checklist"], list) else [],
        "nextDueDate": r["nextDueDate"], "lastDoneDate": r["lastDoneDate"],
        "isActive": r["isActive"],
        "dueState": pm_due_state(r["nextDueDate"], today, due_soon_days),
        "daysToDue": days_between(today, r["nextDueDate"]),
    }


def list_schedules(request: Request, user: User, query: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        return _schedules(conn, request, user, query)


def _find_schedule(conn: Connection, request: Request, user: User, schedule_id: str) -> dict:
    row = repo.find_schedule(conn, schedule_id, user.tenant_id)
    if not row:
        raise not_found("PM plan not found")
    bme.find_equipment(conn, request, user, row["equipmentId"])
    return row


def _get_schedule(conn: Connection, request: Request, user: User, schedule_id: str) -> dict:
    row = _find_schedule(conn, request, user, schedule_id)
    page = _schedules(conn, request, user, {"equipmentId": row["equipmentId"], "limit": 100})
    found = next((s for s in page["items"] if s["id"] == schedule_id), None)
    if not found:
        raise not_found("PM plan not found")
    return found


def create_schedule(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        equipment = bme.find_equipment(conn, request, user, dto["equipmentId"])
        if equipment["status"] == "Condemned":
            raise bad_request("A condemned item needs no PM")
        created = repo.insert_schedule(conn, {
            "t": user.tenant_id, "b": equipment["branchId"], "e": equipment["id"],
            "title": dto["title"], "days": dto["intervalDays"],
            "checklist": _json(dto.get("checklist") or []), "due": dto["nextDueDate"],
            "user": user.id})
        bme.audit(conn, request, user, "CREATE", "bme_pm_schedule", str(created), None,
                  {"equipmentId": equipment["id"], "title": dto["title"],
                   "intervalDays": dto["intervalDays"], "nextDueDate": dto["nextDueDate"]})
    with engine.begin() as conn:
        return _get_schedule(conn, request, user, str(created))


def _json(value) -> str:
    import json
    return json.dumps(value)


def update_schedule(request: Request, user: User, schedule_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        row = _find_schedule(conn, request, user, schedule_id)
        fields = ("title", "intervalDays", "nextDueDate", "isActive")
        before = {key: row[key] for key in fields}
        changes = {"title": dto["title"], "intervalDays": dto["intervalDays"],
                   "checklist": dto.get("checklist") or [], "nextDueDate": dto["nextDueDate"],
                   "isActive": dto["isActive"]}
        after = repo.save_schedule(conn, row, changes)
        bme.audit(conn, request, user, "UPDATE", "bme_pm_schedule", schedule_id, before,
                  {key: after[key] for key in fields})
    with engine.begin() as conn:
        return _get_schedule(conn, request, user, schedule_id)


def record_visit(request: Request, user: User, schedule_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        schedule = _find_schedule(conn, request, user, schedule_id)
        if not schedule["isActive"]:
            raise bad_request("This PM plan is switched off")
        equipment = bme.find_equipment(conn, request, user, schedule["equipmentId"])
        if equipment["status"] == "Condemned":
            raise bad_request("This item is condemned")
        today = bme.today(conn, tenant)
        if dto["doneOn"] > today:
            raise bad_request("PM date cannot be in the future")
        if dto["result"] == "Fail" and (not dto.get("notes") or len(dto["notes"]) < 3):
            raise bad_request("Say what failed in the notes")
        if dto.get("vendorId"):
            _assert_vendor(conn, tenant, dto["vendorId"])
        next_due = dto.get("nextDueDate") or add_days(dto["doneOn"], schedule["intervalDays"])
        if next_due <= dto["doneOn"]:
            raise bad_request("Next due date must be after the PM date")
        bme.assert_file(conn, tenant, dto.get("reportFileId"))
        # The plan moves on only from the state we read, so two people
        # recording the same visit cannot both roll it forward.
        last = schedule["lastDoneDate"]
        moved = repo.roll_schedule(
            conn, schedule["id"], schedule["nextDueDate"], next_due,
            last if last and last > dto["doneOn"] else dto["doneOn"])
        if not moved:
            raise ApiError(409, "This PM plan changed meanwhile; reload and try again")
        results = [{"item": c["item"], "ok": c["ok"], "remark": c.get("remark")}
                   for c in dto.get("checklistResults") or []]
        saved = repo.insert_visit(conn, {
            "t": tenant, "b": schedule["branchId"], "s": schedule["id"],
            "e": schedule["equipmentId"], "done": dto["doneOn"], "by": dto.get("doneByName"),
            "vendor": dto.get("vendorId"), "result": dto["result"], "results": _json(results),
            "notes": dto.get("notes"), "next": next_due, "report": dto.get("reportFileId"),
            "user": user.id})
        bme.audit(conn, request, user, "CREATE", "bme_pm_visit", str(saved[0]),
                  {"nextDueDate": schedule["nextDueDate"]},
                  {"scheduleId": schedule["id"], "doneOn": dto["doneOn"], "result": dto["result"],
                   "nextDueDate": next_due})
        visit = {"id": str(saved[0]), "createdAt": saved[1], "scheduleId": schedule["id"],
                 "equipmentId": schedule["equipmentId"], "doneOn": dto["doneOn"],
                 "doneByName": dto.get("doneByName"), "vendorId": dto.get("vendorId"),
                 "result": dto["result"], "checklistResults": results,
                 "notes": dto.get("notes"), "nextDueDate": next_due,
                 "reportFileId": dto.get("reportFileId"), "recordedByUserId": user.id}
    with request.app.state.engine.connect() as conn:
        return _visits(conn, [visit])[0]


def list_visits(request: Request, user: User, equipment_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        bme.find_equipment(conn, request, user, equipment_id)
        rows = repo.visit_rows(conn, user.tenant_id, equipment_id)
        return _visits(conn, rows)


# ── Calibration ──

def calibration_status(request: Request, user: User, query: dict) -> dict:
    page, limit = _page(query)
    with request.app.state.engine.begin() as conn:
        branches = bme.branch_ids(conn, request, user, query.get("branchId"))
        if not branches:
            return {"items": [], "total": 0, "page": page, "limit": limit}
        settings = bme.settings(conn, user.tenant_id)
        today = bme.today(conn, user.tenant_id)
        soon = add_days(today, settings["expiryAlertDays"])
        state = query.get("state")
        states = (["Expired", "Expiring", "Never"] if state == "Attention"
                  else [state] if state else ["Expired", "Expiring", "Never", "Valid"])
        rows = repo.calibration_board(conn, user.tenant_id, branches, today, soon, states,
                                      limit, (page - 1) * limit)
        wards = bme.lookup(conn, "hospital_wards", [r["wardId"] for r in rows])
    items = [{
        "equipmentId": r["equipmentId"], "assetCode": r["assetCode"],
        "equipmentName": r["equipmentName"], "categoryName": r["categoryName"],
        "wardName": wards.get(r["wardId"]) if r["wardId"] else None,
        "criticality": r["criticality"], "lastCalibratedOn": r["lastCalibratedOn"],
        "validUntil": r["validUntil"], "certificateNumber": r["certificateNumber"],
        "lastResult": r["lastResult"], "state": r["state"],
        "daysLeft": days_between(today, r["validUntil"]) if r["validUntil"] else None,
    } for r in rows]
    return {"items": items, "total": int(rows[0]["total"]) if rows else 0, "page": page,
            "limit": limit}


def list_calibrations(request: Request, user: User, equipment_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        bme.find_equipment(conn, request, user, equipment_id)
        rows = repo.calibration_rows(conn, user.tenant_id, equipment_id)
        return _calibrations(conn, rows)


def record_calibration(request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    with request.app.state.engine.begin() as conn:
        equipment = bme.find_equipment(conn, request, user, dto["equipmentId"])
        if equipment["status"] == "Condemned":
            raise bad_request("This item is condemned")
        today = bme.today(conn, tenant)
        if dto["calibratedOn"] > today:
            raise bad_request("Calibration date cannot be in the future")
        if not dto.get("vendorId") and not dto.get("agencyName"):
            raise bad_request("Pick the vendor or type the calibration agency")
        if dto.get("vendorId"):
            _assert_vendor(conn, tenant, dto["vendorId"])
        valid_until = dto.get("validUntil")
        if not valid_until:
            category = repo.category_interval(conn, equipment["categoryId"])
            if category is None:
                raise RuntimeError("Could not find any entity of type BmeCategory")
            if not category["calibrationIntervalDays"]:
                raise bad_request(
                    "Enter the valid-until date; this category has no calibration interval")
            valid_until = add_days(dto["calibratedOn"], category["calibrationIntervalDays"])
        if valid_until < dto["calibratedOn"]:
            raise bad_request("Valid until cannot be before the calibration date")
        bme.assert_file(conn, tenant, dto.get("certificateFileId"))
        saved = repo.insert_calibration(conn, {
            "t": tenant, "b": equipment["branchId"], "e": equipment["id"],
            "on": dto["calibratedOn"], "until": valid_until, "vendor": dto.get("vendorId"),
            "agency": dto.get("agencyName"), "number": dto.get("certificateNumber"),
            "result": dto["result"], "notes": dto.get("notes"),
            "file": dto.get("certificateFileId"), "user": user.id})
        bme.audit(conn, request, user, "CREATE", "bme_calibration", str(saved[0]), None,
                  {"equipmentId": equipment["id"], "calibratedOn": dto["calibratedOn"],
                   "validUntil": valid_until, "result": dto["result"]})
        row = {"id": str(saved[0]), "createdAt": saved[1], "equipmentId": equipment["id"],
               "calibratedOn": dto["calibratedOn"], "validUntil": valid_until,
               "vendorId": dto.get("vendorId"), "agencyName": dto.get("agencyName"),
               "certificateNumber": dto.get("certificateNumber"), "result": dto["result"],
               "notes": dto.get("notes"), "certificateFileId": dto.get("certificateFileId"),
               "recordedByUserId": user.id}
    with request.app.state.engine.connect() as conn:
        return _calibrations(conn, [row])[0]


# ── Responses ──

def _visits(conn: Connection, rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    vendors = bme.lookup(conn, "bme_vendors", [r["vendorId"] for r in rows])
    names = staff_names(conn, [r["recordedByUserId"] for r in rows])
    ids = list(dict.fromkeys(r["scheduleId"] for r in rows))
    titles = {s["id"]: s["title"] for s in repo.schedule_titles(conn, ids)}
    return [{
        "id": r["id"], "scheduleId": r["scheduleId"],
        "scheduleTitle": titles.get(r["scheduleId"], ""), "equipmentId": r["equipmentId"],
        "doneOn": r["doneOn"], "doneByName": r["doneByName"],
        "vendorName": vendors.get(r["vendorId"]) if r["vendorId"] else None,
        "result": r["result"],
        "checklistResults": [{"item": c["item"], "ok": c["ok"], "remark": c.get("remark")}
                             for c in r["checklistResults"] or []],
        "notes": r["notes"], "nextDueDate": r["nextDueDate"], "reportFileId": r["reportFileId"],
        "recordedBy": names.get(r["recordedByUserId"], "Staff"),
        "recordedAt": bme.iso(r["createdAt"]),
    } for r in rows]


def _calibrations(conn: Connection, rows: list[dict]) -> list[dict]:
    vendors = bme.lookup(conn, "bme_vendors", [r["vendorId"] for r in rows])
    names = staff_names(conn, [r["recordedByUserId"] for r in rows])
    return [{
        "id": r["id"], "equipmentId": r["equipmentId"], "calibratedOn": r["calibratedOn"],
        "validUntil": r["validUntil"],
        "vendorName": vendors.get(r["vendorId"]) if r["vendorId"] else None,
        "agencyName": r["agencyName"], "certificateNumber": r["certificateNumber"],
        "result": r["result"], "notes": r["notes"], "certificateFileId": r["certificateFileId"],
        "recordedBy": names.get(r["recordedByUserId"], "Staff"),
        "recordedAt": bme.iso(r["createdAt"]),
    } for r in rows]
