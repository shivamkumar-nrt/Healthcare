"""Procedure packages. Port of procedure-packages.service.ts and its mapper."""

import math

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import service_catalogue as catalogue
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import branch_filter_ids, resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_catalog.service.procedure_catalog_service import gst, round2
from app.modules.procedure_packages.repository import procedure_packages_repository as repo
from app.modules.procedure_packages.entity.procedure_packages_entity import (  # noqa: F401  (re-exported for importers)
    PAGINATION, SCOPED, SELECT, SOURCE, STORED)

num = catalogue.plain_number

def _money(value) -> float:
    try:
        amount = float(value or 0)
    except (TypeError, ValueError):
        return 0.0
    return amount if math.isfinite(amount) else 0.0


def _response(row) -> dict:
    procedures = [
        {
            "procedureId": p.get("procedureId"),
            "procedureCode": p.get("procedureCode"),
            "procedureName": p.get("procedureName"),
            "baseCost": num(_money(p.get("baseCost"))),
            "gstPercent": num(_money(p.get("gstPercent"))),
            "gstAmount": num(_money(p.get("gstAmount"))),
            "totalCost": num(_money(
                p.get("baseCost") if p.get("totalCost") is None else p.get("totalCost"))),
            "count": max(1, math.trunc(_money(p.get("count"))) or 1),
        }
        for p in row["procedures"] or []
    ]
    price = _money(row["packagePrice"])
    subtotal = round2(max(0.0, price))
    rate = max(0.0, _money(row["gstPercent"]))
    tax, final = gst({"baseCost": subtotal, "gstPercent": rate, "taxTreatment": None,
                      "priceIncludesGst": False})
    individual = round2(sum(p["totalCost"] * p["count"] for p in procedures))
    return {
        "id": str(row["id"]),
        "code": row["code"],
        "name": row["name"],
        "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
        "branchId": str(row["branchId"]) if row["branchId"] else None,
        "branchName": row["branchName"],
        "departmentName": row["departmentName"] or "",
        "description": row["description"],
        "procedures": procedures,
        "procedureCount": len(procedures),
        "roomCharges": 0,
        "packagePrice": num(price),
        "individualTotal": num(individual),
        "packageSubtotal": num(subtotal),
        "gstPercent": num(rate),
        "taxRateId": str(row["taxRateId"]) if row["taxRateId"] else None,
        "gstAmount": num(tax),
        "finalPrice": num(final),
        "savings": num(round2(max(0.0, individual - final))),
        "validityDays": row["validityDays"],
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, tenant_id: str, package_id: str):
    row = repo.find(conn, tenant_id, package_id)
    if not row:
        raise not_found("Procedure package not found")
    return row


def _branch_condition(conn: Connection, request: Request, user: User, requested,
                      where: list, params: dict) -> None:
    ids = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"), requested)
    if ids is None:
        return
    if not ids:
        where.append("1 = 0")
        return
    where.append('k."branchId" = ANY(CAST(:branches AS uuid[]))')
    params["branches"] = ids


def list_packages(request: Request, user: User, query: dict):
    where, params = [SCOPED], {"tenant": user.tenant_id}
    with request.app.state.engine.connect() as conn:
        _branch_condition(conn, request, user, request.query_params.get("branchId"), where, params)
        rows, meta, links = repo.paginate_packages(conn, query, where, params)
    return [_response(row) for row in rows], meta, links


def get_summary(request: Request, user: User) -> dict:
    where, params = [SCOPED], {"tenant": user.tenant_id}
    with request.app.state.engine.connect() as conn:
        _branch_condition(conn, request, user, None, where, params)
        rows = repo.find_all(conn, where, params)
    total = len(rows)
    counts: dict[str, int] = {}
    for row in rows:
        name = (row["departmentName"] or "").strip()
        if name:
            counts[name] = counts.get(name, 0) + 1
    top = sorted(counts.items(), key=lambda item: (-item[1], item[0].casefold()))
    prices = sum(_response(row)["finalPrice"] for row in rows)
    return {
        "totalPackages": total,
        "activePackages": sum(bool(row["isActive"]) for row in rows),
        "averagePrice": math.floor(prices / total + 0.5) if total else 0,
        "topDepartment": top[0][0] if top else None,
    }


def get_package(engine: Engine, tenant_id: str, package_id: str) -> dict:
    with engine.connect() as conn:
        return _response(_find(conn, tenant_id, package_id))


def _normalize(dto: dict) -> dict:
    values = {
        "code": dto["code"].strip().upper(),
        "name": dto["name"].strip(),
        "departmentId": dto.get("departmentId") or None,
        "description": (dto.get("description") or "").strip() or None,
        "roomCharges": f"{dto['roomCharges']:.2f}",
        "packagePrice": f"{dto['packagePrice']:.2f}",
        "validityDays": int(dto["validityDays"]),
        "isActive": True if dto.get("isActive") is None else dto["isActive"],
    }
    if dto.get("gstPercent") is not None:
        values["gstPercent"] = f"{dto['gstPercent']:.2f}"
    return values


def _assert_payload(conn: Connection, tenant_id: str, values: dict, exclude=None) -> None:
    if values["departmentId"] and not repo.department_exists(
            conn, tenant_id, values["departmentId"]):
        raise bad_request("Selected department does not belong to the authenticated tenant.")
    for column, value, what in (
        ("UPPER(code)", values["code"].upper(), "code"),
        ("LOWER(name)", values["name"].lower(), "name"),
    ):
        if repo.duplicate_exists(conn, tenant_id, column, value, exclude):
            raise bad_request(f"Procedure package {what} already exists.")


def _snapshots(conn: Connection, tenant_id: str, ids: list[str]) -> list[dict]:
    """Each procedure's price as it is now, kept with the package."""
    ids = [value.strip() for value in ids]
    if len(set(ids)) != len(ids):
        raise bad_request("Procedure package cannot contain duplicates.")
    rows = repo.active_procedures(conn, tenant_id, ids)
    found = {str(row["id"]): row for row in rows}
    if len(rows) != len(ids) or any(value not in found for value in ids):
        raise bad_request("One or more selected procedures are invalid or inactive.")
    result = []
    for value in ids:
        row = found[value]
        tax, total = gst(row)
        result.append({
            "procedureId": value, "procedureCode": row["code"], "procedureName": row["name"],
            "baseCost": num(row["baseCost"]), "gstPercent": num(row["gstPercent"]),
            "gstAmount": num(tax), "totalCost": num(total), "count": 1,
        })
    return result


def _log(conn, request, user, action, package_id, old, new) -> None:
    log_activity(conn, request, user, action, "procedure_packages", package_id, old, new)


def create_package(request: Request, user: User, dto: dict) -> dict:
    values = _normalize(dto)
    values.setdefault("gstPercent", "0.00")
    with request.app.state.engine.begin() as conn:
        _assert_payload(conn, user.tenant_id, values)
        values["procedures"] = _snapshots(conn, user.tenant_id, dto["procedureIds"])
        values["branchId"] = resolve_branch_for_write(conn, user, dto.get("branchId"))
        values["taxRateId"] = None
        if "taxRateId" in dto:  # a typed rate alone does not link a tax on create
            catalogue.apply_master_tax(conn, user.tenant_id, values, {"taxRateId": dto["taxRateId"]})
        values["tenantId"] = user.tenant_id
        package_id = repo.insert(conn, values)
        result = _response(_find(conn, user.tenant_id, package_id))
        _log(conn, request, user, "CREATE", package_id, None, result)
    return result


def _stored(row) -> dict:
    values = {key: row[key] for key in STORED}
    for key in ("roomCharges", "packagePrice", "gstPercent"):
        values[key] = f"{float(row[key]):.2f}"
    for key in ("branchId", "departmentId", "taxRateId"):
        values[key] = str(row[key]) if row[key] else None
    return values


def _change(request: Request, user: User, package_id: str, action: str, apply) -> dict:
    """Runs `apply(conn, row, values)` and journals the row before and after."""
    with request.app.state.engine.begin() as conn:
        row = _find(conn, user.tenant_id, package_id)
        old, before = _response(row), _stored(row)
        values = dict(before)
        apply(conn, row, values)
        if values != before:
            repo.update(conn, user.tenant_id, package_id, values)
        result = _response(_find(conn, user.tenant_id, package_id))
        _log(conn, request, user, action, package_id, old, result)
    return result


def update_package(request: Request, user: User, package_id: str, dto: dict) -> dict:
    def apply(conn, row, values):
        normalized = _normalize(dto)
        department = normalized.pop("departmentId")
        _assert_payload(conn, user.tenant_id, normalized | {"departmentId": department}, package_id)
        normalized["procedures"] = _snapshots(conn, user.tenant_id, dto["procedureIds"])
        requested, current = dto.get("branchId"), values["branchId"]
        if requested is None or requested == current:
            if not current:
                raise bad_request("Branch is required.")
        else:
            normalized["branchId"] = resolve_branch_for_write(conn, user, requested)
        values.update(normalized)
        # Copied from NestJS: the loaded department relation wins over `departmentId`.
        if department and row["departmentName"] is None:
            values["departmentId"] = department
        catalogue.apply_master_tax(conn, user.tenant_id, values, dto)

    return _change(request, user, package_id, "UPDATE", apply)


def update_status(request: Request, user: User, package_id: str, active: bool) -> dict:
    return _change(request, user, package_id, "STATUS_CHANGE",
                   lambda conn, row, values: values.update(isActive=active))


def delete_package(request: Request, user: User, package_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        old = _response(_find(conn, user.tenant_id, package_id))
        repo.soft_delete(conn, user.tenant_id, package_id)
        _log(conn, request, user, "DELETE", package_id, old, None)
    return old
