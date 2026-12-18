"""Clinic closures. Port of clinic-holidays.service.ts."""

import re
from datetime import date, timedelta

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids, assert_branch_allowed, resolve_scope
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.modules.clinic_holidays.repository import clinic_holidays_repository as repo


def _js_date(value: str) -> date | None:
    """new Date('YYYY-MM-DDT00:00:00'): 30 February rolls over, month 13 is invalid."""
    match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value)
    if not match:
        return None
    year, month, day = map(int, match.groups())
    if not (1 <= month <= 12 and 1 <= day <= 31 and year >= 1):
        return None
    return date(year, month, 1) + timedelta(days=day - 1)


def _validate_dates(start: str, end: str) -> None:
    first, last = _js_date(start), _js_date(end)
    if not first or not last:
        raise bad_request("Holiday dates must be valid.")
    if last < first:
        raise bad_request("Holiday end date must be on or after the start date.")


def _response(row) -> dict:
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "startDate": row["startDate"],
        "endDate": row["endDate"],
        "holidayType": row["holidayType"],
        "repeatsAnnually": row["repeatsAnnually"],
        "description": row["description"],
        "isActive": row["isActive"],
        "branchId": str(row["branchId"]) if row["branchId"] else None,
        "branchName": row["branchName"],
        "totalDays": (_js_date(row["endDate"]) - _js_date(row["startDate"])).days + 1,
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, user: User, holiday_id: str):
    row = repo.find_one(conn, user.tenant_id, holiday_id)
    if not row:
        raise not_found("Clinic holiday not found")
    return row


def _assert_scope(conn: Connection, user: User, branch_id) -> None:
    if branch_id:
        assert_branch_allowed(conn, user, str(branch_id))
    elif not resolve_scope(conn, user).tenant_wide:
        raise forbidden("Only tenant-wide administrators can close all branches.")


def _count_affected(conn: Connection, user: User, active_branch, start, end, repeats, branch_id) -> int:
    if branch_id:
        branches = [str(branch_id)]
    else:
        branches = allowed_branch_ids(conn, user, active_branch)
        if not branches:
            return 0
    return repo.count_affected(conn, user.tenant_id, start, end, repeats, branches)


def _detail(conn: Connection, user: User, active_branch, holiday_id: str) -> dict:
    row = _find(conn, user, holiday_id)
    count = _count_affected(conn, user, active_branch, row["startDate"], row["endDate"],
                            row["repeatsAnnually"], row["branchId"])
    return {**_response(row), "affectedAppointmentCount": count}


def list_holidays(engine: Engine, user: User, active_branch, query: dict):
    filters = query["filter"]
    requested = (filters or {}).get("branchId")
    with engine.connect() as conn:
        branches = allowed_branch_ids(
            conn, user, active_branch,
            requested[0] if isinstance(requested, list) else requested,
        )
        if requested:
            # Branch is applied as scope above, not as a column filter.
            query = {**query, "filter": {k: v for k, v in filters.items() if k != "branchId"}}
        where = ['h."tenantId" = :tenant', 'h."deletedAt" IS NULL']
        where.append(
            '(h."branchId" IS NULL OR h."branchId" = ANY(CAST(:branches AS uuid[])))'
            if branches else "1 = 0"
        )
        rows, meta, links = repo.paginate_all(conn, query, where, user.tenant_id, branches)
    return [_response(row) for row in rows], meta, links


def get_holiday(engine: Engine, user: User, holiday_id: str) -> dict:
    with engine.connect() as conn:
        row = _find(conn, user, holiday_id)
        _assert_scope(conn, user, row["branchId"])
    return _response(row)


def _values(dto: dict) -> dict:
    return {
        "name": dto["name"].strip(),
        "startDate": dto["startDate"],
        "endDate": dto["endDate"],
        "holidayType": dto["holidayType"],
        "description": (dto.get("description") or "").strip() or None,
        "branchId": dto.get("branchId"),
    }


def create_holiday(engine: Engine, user: User, active_branch, dto: dict) -> dict:
    values = _values(dto)
    _validate_dates(values["startDate"], values["endDate"])
    repeats, active = dto.get("repeatsAnnually"), dto.get("isActive")
    with engine.begin() as conn:
        _assert_scope(conn, user, values["branchId"])
        holiday_id = repo.insert(conn, {
            **values, "tenant": user.tenant_id, "user": user.id,
            "repeats": False if repeats is None else repeats,
            "active": True if active is None else active})
    with engine.connect() as conn:
        return _detail(conn, user, active_branch, str(holiday_id))


def update_holiday(engine: Engine, user: User, active_branch, holiday_id: str, dto: dict) -> dict:
    values = _values(dto)
    with engine.begin() as conn:
        current = _find(conn, user, holiday_id)
        _validate_dates(values["startDate"], values["endDate"])
        _assert_scope(conn, user, current["branchId"])
        _assert_scope(conn, user, values["branchId"])
        for column in ("repeatsAnnually", "isActive"):
            given = dto.get(column)
            values[column] = current[column] if given is None else given
        before = {k: str(current[k]) if k == "branchId" and current[k] else current[k] for k in values}
        if values != before:
            repo.update(conn, {**values, "id": holiday_id, "tenant": user.tenant_id})
    with engine.connect() as conn:
        return _detail(conn, user, active_branch, holiday_id)


def delete_holiday(engine: Engine, user: User, holiday_id: str) -> dict:
    with engine.begin() as conn:
        row = _find(conn, user, holiday_id)
        _assert_scope(conn, user, row["branchId"])
        repo.soft_delete(conn, user.tenant_id, holiday_id)
    return _response(row)


def preview_impact(engine: Engine, user: User, active_branch, query: dict) -> dict:
    branch_id = query.get("branchId") or None
    start, end = query["startDate"], query["endDate"]
    _validate_dates(start, end)
    with engine.connect() as conn:
        _assert_scope(conn, user, branch_id)
        count = _count_affected(conn, user, active_branch, start, end,
                                query.get("repeatsAnnually") in (True, "true"), branch_id)
    return {"affectedAppointmentCount": count, "startDate": start, "endDate": end,
            "branchId": branch_id}
