"""Consultation services. Port of consultation-services.service.ts."""

import re

from sqlalchemy.engine import Connection, Engine

from app.core import service_catalogue as catalogue
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.consultation_services.repository import consultation_services_repository as repo
from app.modules.consultation_services.entity.consultation_services_entity import STORED


def _response(row) -> dict:
    return {
        **catalogue.read(row),
        "id": str(row["id"]),
        "code": row["code"],
        "name": row["name"],
        "visitType": row["visitType"],
        "price": catalogue.money(row["price"]),
        "gstPercent": catalogue.money(row["gstPercent"]),
        "taxRateId": str(row["taxRateId"]) if row["taxRateId"] else None,
        "durationMinutes": row["durationMinutes"],
        "notes": row["notes"],
        "description": row["description"],
        "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
        "departmentName": row["departmentName"],
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _stored(row) -> dict:
    """The row in the form it is written back, so an unchanged row is left alone."""
    values = {key: row[key] for key in STORED} | catalogue.read(row)
    for key in ("price", "gstPercent"):
        values[key] = catalogue.money(row[key])
    for key in ("taxRateId", "departmentId"):
        values[key] = str(row[key]) if row[key] else None
    return values


def _find(conn: Connection, tenant_id: str, service_id: str):
    row = repo.find_row(conn, tenant_id, service_id)
    if not row:
        raise not_found("Consultation service not found.")
    return row


def _taken(conn: Connection, tenant_id: str, exclude, **equals) -> bool:
    return repo.taken(conn, tenant_id, exclude, **equals)


def _assert_name_free(conn, tenant_id, name, visit_type, exclude=None) -> None:
    if _taken(conn, tenant_id, exclude, name=name, visitType=visit_type):
        raise bad_request(f'A "{visit_type}" service with this name already exists.')


def _assert_code_free(conn, tenant_id, code, exclude=None) -> None:
    if _taken(conn, tenant_id, exclude, code=code):
        raise bad_request("A consultation service with this code already exists.")


def _assert_department(conn: Connection, tenant_id: str, department_id) -> None:
    if department_id and not repo.department_exists(conn, tenant_id, department_id):
        raise bad_request("The selected department does not belong to this tenant.")


def _next_code(conn: Connection, tenant_id: str) -> str:
    """Deleted rows count too, so a code is not handed out twice."""
    codes = repo.all_codes(conn, tenant_id)
    highest = max(
        (int(m[1]) for c in codes if (m := re.fullmatch(r"SVC-([0-9]+)", c or ""))), default=0
    )
    return f"SVC-{highest + 1:03d}"


def list_services(engine: Engine, tenant_id: str, query: dict, branch_id: str | None):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_services(conn, tenant_id, query, branch_id)
    return [_response(row) for row in rows], meta, links


def get_service(engine: Engine, tenant_id: str, service_id: str) -> dict:
    with engine.connect() as conn:
        return _response(_find(conn, tenant_id, service_id))


def create_service(engine: Engine, tenant_id: str, dto: dict) -> dict:
    name = dto["name"].strip()
    visit_type = dto.get("visitType") or "New Visit"
    with engine.begin() as conn:
        _assert_name_free(conn, tenant_id, name, visit_type)
        _assert_department(conn, tenant_id, dto.get("departmentId"))
        code = (dto.get("code") or "").strip() or _next_code(conn, tenant_id)
        _assert_code_free(conn, tenant_id, code)
        catalogue.assert_scope(conn, tenant_id, dto)
        active = dto.get("isActive")
        values = {
            "code": code, "name": name, "visitType": visit_type,
            "price": catalogue.money(dto["price"]),
            "gstPercent": catalogue.money(dto.get("gstPercent")),
            "taxRateId": None,
            "durationMinutes": dto.get("durationMinutes"),
            "notes": (dto.get("notes") or "").strip() or None,
            "description": (dto.get("description") or "").strip() or None,
            "departmentId": dto.get("departmentId"),
            "isActive": True if active is None else active,
            **catalogue.normalize(dto),
        }
        catalogue.apply_master_tax(conn, tenant_id, values, dto)
        values["tenantId"] = tenant_id
        service_id = repo.insert(conn, values)
    return get_service(engine, tenant_id, str(service_id))


def _write(conn: Connection, tenant_id: str, service_id: str, before: dict, values: dict) -> None:
    if values == before:
        return
    repo.update(conn, tenant_id, service_id, values)


def update_service(engine: Engine, tenant_id: str, service_id: str, dto: dict) -> dict:
    """An explicit null for a required column fails in the database, as in NestJS."""
    with engine.begin() as conn:
        row = _find(conn, tenant_id, service_id)
        before = _stored(row)
        values = dict(before)
        if "name" in dto or "visitType" in dto:
            name = dto["name"].strip() if dto.get("name") is not None else row["name"]
            _assert_name_free(conn, tenant_id, name, dto.get("visitType") or row["visitType"],
                              service_id)
            values["name"] = name
        if "code" in dto:
            code = dto["code"].strip()
            if not code:
                raise bad_request("Service code cannot be blank.")
            _assert_code_free(conn, tenant_id, code, service_id)
            values["code"] = code
        if "visitType" in dto:
            values["visitType"] = dto["visitType"]
        for key in ("price", "gstPercent"):
            if key in dto:
                values[key] = f"{float(dto[key]):.2f}"
        if "durationMinutes" in dto:
            values["durationMinutes"] = dto["durationMinutes"]
        for key in ("notes", "description"):
            if key in dto:
                values[key] = (dto[key] or "").strip() or None
        if "departmentId" in dto:
            _assert_department(conn, tenant_id, dto["departmentId"])
            values["departmentId"] = dto["departmentId"]
        if "isActive" in dto:
            values["isActive"] = dto["isActive"]
        catalogue.assert_scope(conn, tenant_id, dto)
        values |= catalogue.normalize(dto, catalogue.read(row))
        catalogue.apply_master_tax(conn, tenant_id, values, dto)
        # Copied from NestJS: the loaded department relation wins over `departmentId`,
        # so a department once set cannot be changed or cleared, only first given.
        if row["departmentName"] is not None:
            values["departmentId"] = before["departmentId"]
        _write(conn, tenant_id, service_id, before, values)
    return get_service(engine, tenant_id, service_id)


def update_status(engine: Engine, tenant_id: str, service_id: str, active: bool) -> dict:
    with engine.begin() as conn:
        before = _stored(_find(conn, tenant_id, service_id))
        _write(conn, tenant_id, service_id, before, before | {"isActive": active})
    return get_service(engine, tenant_id, service_id)


def delete_service(engine: Engine, tenant_id: str, service_id: str) -> None:
    """Soft delete: past bookings keep their own copy of the name and price."""
    with engine.begin() as conn:
        _find(conn, tenant_id, service_id)
        repo.soft_delete(conn, tenant_id, service_id)
