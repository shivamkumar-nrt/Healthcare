"""Port of ipd-roster.service.ts and ipd-roster.ts."""

import re
from datetime import date, timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids
from app.common.filters.errors import bad_request, not_found
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_clinical.service import ipd_clinical_chart_service as chart
from app.modules.ipd_roster.repository import ipd_roster_repository as repo
from app.modules.ipd_roster.entity.ipd_roster_entity import (
    EVENING_FROM, MAX_ROSTER_DAYS, MORNING_FROM, NIGHT_FROM, SHIFTS)

_DAY = re.compile(r"\d{4}-\d\d-\d\d", re.ASCII)


def _date(value: str) -> date | None:
    """A real calendar date written YYYY-MM-DD."""
    if not _DAY.fullmatch(value) or value < "0100":
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _range(first: str | None, last: str | None, today: str) -> list[date]:
    start = today if first is None else first
    end = start if last is None else last
    begin, finish = _date(start), _date(end)
    if begin is None or finish is None:
        raise bad_request("Use dates as YYYY-MM-DD")
    if finish < begin:
        raise bad_request("The end date is before the start date")
    days = (finish - begin).days + 1
    if days > MAX_ROSTER_DAYS:
        raise bad_request(f"A roster covers at most {MAX_ROSTER_DAYS} days")
    return [begin + timedelta(days=n) for n in range(days)]


def _now(conn, user: User):
    return chart.local(common.now(), chart.clinic_zone(conn, user.tenant_id))


def _ward(conn, user: User, ward_id: str) -> dict:
    ward = repo.find_ward(conn, user.tenant_id, ward_id)
    if not ward:
        raise not_found("Ward not found")
    common.check_branch(conn, user, ward["branchId"])
    return ward


def _dtos(conn, shifts: list[dict], ward_names: dict) -> list[dict]:
    names = people.names(conn, [s[k] for s in shifts
                                for k in ("nurseUserId", "assignedByUserId")])
    return [{
        "id": s["id"], "wardId": s["wardId"], "wardName": ward_names.get(s["wardId"], "Ward"),
        "nurseUserId": s["nurseUserId"], "nurseName": names.get(s["nurseUserId"], "Staff"),
        "shiftDate": s["shiftDate"].isoformat(), "shift": s["shift"], "dutyRole": s["dutyRole"],
        "note": s["note"], "assignedByName": names.get(s["assignedByUserId"], "Staff"),
    } for s in shifts]


def roster(request: Request, user: User, ward_id, first, last) -> dict:
    with request.app.state.engine.connect() as conn:
        days = _range(first, last, _now(conn, user).date().isoformat())
        branches = allowed_branch_ids(conn, user, common.active_branch(request))
        shifts = repo.find_shifts(conn, user.tenant_id, branches, days, ward_id)
        ward_ids = list({s["wardId"] for s in shifts})
        ward_names = {w["id"]: w["name"] for w in repo.ward_names(conn, ward_ids)} if ward_ids else {}
        found = _dtos(conn, shifts, ward_names)
    staffed = {(s["shiftDate"], s["shift"]) for s in shifts}
    return {
        "from": days[0].isoformat(), "to": days[-1].isoformat(), "shifts": found,
        "unstaffed": [{"shiftDate": day.isoformat(), "shift": shift}
                      for day in days for shift in SHIFTS if (day, shift) not in staffed]
        if ward_id else [],
    }


def on_duty(request: Request, user: User, ward_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        ward = _ward(conn, user, ward_id)
        now = _now(conn, user)
        day, hour = now.date(), now.hour
        if hour >= NIGHT_FROM:
            shift = "Night"
        elif hour < MORNING_FROM:
            day, shift = day - timedelta(days=1), "Night"
        else:
            shift = "Morning" if hour < EVENING_FROM else "Evening"
        shifts = repo.find_ward_shifts(conn, user.tenant_id, ward["id"], day, shift)
        written = repo.count_handovers(conn, user.tenant_id, shift, ward["id"], day)
        return {"shiftDate": day.isoformat(), "shift": shift,
                "nurses": _dtos(conn, shifts, {ward["id"]: ward["name"]}),
                "handoversWritten": written}


def _clash(existing: list[dict], day: date, shift: str) -> dict | None:
    """The same shift again, or a night next to the morning that follows it."""
    one_day = timedelta(days=1)
    for held in existing:
        at, kind = held["shiftDate"], held["shift"]
        if ((at == day and kind == shift)
                or (kind == "Night" and shift == "Morning" and day == at + one_day)
                or (shift == "Night" and kind == "Morning" and at == day + one_day)):
            return held
    return None


def assign(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        ward = _ward(conn, user, dto["wardId"])
        # A date no calendar holds is refused by the column, as in NestJS.
        already = repo.find_same_shift(conn, user.tenant_id, ward["id"], dto["shiftDate"],
                                       dto["shift"], dto["nurseUserId"])
        if already:
            raise common.conflict("That nurse is already on this shift on this ward.")
        day = date.fromisoformat(dto["shiftDate"])
        nearby = repo.find_nearby(
            conn, user.tenant_id, dto["nurseUserId"],
            [day - timedelta(days=1), day, day + timedelta(days=1)])
        clash = _clash(nearby, day, dto["shift"])
        if clash:
            raise common.conflict(
                f"That nurse is already on the {clash['shift'].lower()} shift on"
                f" {clash['shiftDate'].isoformat()}.")
        role = dto.get("dutyRole")
        row = repo.insert_shift(conn, {
            "tenantId": user.tenant_id, "branchId": ward["branchId"], "wardId": ward["id"],
            "nurseUserId": dto["nurseUserId"], "shiftDate": day, "shift": dto["shift"],
            "dutyRole": "Staff" if role is None else role, "note": dto.get("note"),
            "assignedByUserId": user.id})
        common.audit(conn, request, user, "CREATE", "ipd_nurse_shift", row["id"], new={
            "wardId": ward["id"], "nurseUserId": dto["nurseUserId"],
            "shiftDate": dto["shiftDate"], "shift": dto["shift"], "dutyRole": row["dutyRole"]})
        return _dtos(conn, [row], {ward["id"]: ward["name"]})[0]


def unassign(request: Request, user: User, shift_id: str) -> None:
    with request.app.state.engine.begin() as conn:
        shift = repo.find_shift(conn, user.tenant_id, shift_id)
        if not shift:
            raise not_found("Shift not found")
        common.check_branch(conn, user, shift["branchId"])
        repo.soft_delete(conn, shift, common.now())
        common.audit(conn, request, user, "DELETE", "ipd_nurse_shift", shift["id"], old={
            "wardId": shift["wardId"], "nurseUserId": shift["nurseUserId"],
            "shiftDate": shift["shiftDate"].isoformat(), "shift": shift["shift"]})


def station_stock(request: Request, user: User, ward_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        ward = _ward(conn, user, ward_id)
        store = repo.find_store(conn, user.tenant_id, ward["id"])
        rows = repo.station_balances(conn, user.tenant_id, store["id"]) if store else []
    lines = []
    for row in rows:
        quantity = common.plain_number(row["quantity"])
        level = row["reorder_level"]
        level = None if level is None else common.plain_number(level)
        lines.append({"medicineId": row["medicine_id"],
                      "medicineName": "Item" if row["medicine_name"] is None
                      else row["medicine_name"],
                      "quantity": quantity, "reorderLevel": level,
                      "low": level is not None and quantity <= level})
    return {"wardId": ward["id"], "wardName": ward["name"],
            "storeId": store["id"] if store else None,
            "storeName": store["name"] if store else None,
            "lines": lines, "lowCount": sum(line["low"] for line in lines)}
