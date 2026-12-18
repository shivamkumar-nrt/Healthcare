"""Equipment categories, vendors and alert settings. Port of biomedical-masters.service.ts."""

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, not_found
from app.modules.biomedical_masters.repository import biomedical_masters_repository as repo
from app.modules.biomedical_masters.entity.biomedical_masters_entity import VENDOR_FIELDS


def _conflict(message: str) -> ApiError:
    return ApiError(409, message)


def _category(row: dict, equipment_count: int) -> dict:
    return {"id": row["id"], "name": row["name"], "description": row["description"],
            "pmIntervalDays": row["pmIntervalDays"],
            "calibrationIntervalDays": row["calibrationIntervalDays"],
            "isActive": row["isActive"], "equipmentCount": equipment_count}


def _vendor(row: dict) -> dict:
    return {"id": row["id"], "name": row["name"], "contactPerson": row["contactPerson"],
            "phone": row["phone"], "email": row["email"], "address": row["address"],
            "gstin": row["gstin"], "notes": row["notes"], "isActive": row["isActive"]}


def list_categories(request: Request, user: User, show_all: bool) -> list[dict]:
    engine = request.app.state.engine
    bme.ensure_default_categories(engine, user.tenant_id)
    with engine.connect() as conn:
        rows = repo.list_categories(conn, user.tenant_id, show_all)
        counts = repo.equipment_counts(conn, user.tenant_id)
    return [_category(row, counts.get(row["id"], 0)) for row in rows]


def create_category(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    bme.ensure_default_categories(engine, user.tenant_id)
    values = {"name": dto["name"], "description": dto.get("description"),
              "pmIntervalDays": dto.get("pmIntervalDays"),
              "calibrationIntervalDays": dto.get("calibrationIntervalDays")}
    try:
        with engine.begin() as conn:
            created = repo.insert_category(conn, user.tenant_id, values)
            bme.audit(conn, request, user, "CREATE", "bme_category", str(created), None,
                      {"name": values["name"]})
    except IntegrityError as error:
        if bme.is_unique_violation(error):
            raise _conflict("A category with this name already exists") from None
        raise
    return _category({"id": str(created), **values, "isActive": True}, 0)


def _category_row(conn, user: User, category_id: str) -> dict:
    row = repo.find_category(conn, user.tenant_id, category_id)
    if not row:
        raise not_found("Category not found")
    return row


def update_category(request: Request, user: User, category_id: str, dto: dict) -> dict:
    changes = {"name": dto["name"], "description": dto.get("description"),
               "pmIntervalDays": dto.get("pmIntervalDays"),
               "calibrationIntervalDays": dto.get("calibrationIntervalDays")}
    try:
        with request.app.state.engine.begin() as conn:
            row = _category_row(conn, user, category_id)
            after = repo.save_category(conn, row, changes)
            bme.audit(conn, request, user, "UPDATE", "bme_category", category_id, row, after)
    except IntegrityError as error:
        if bme.is_unique_violation(error):
            raise _conflict("A category with this name already exists") from None
        raise
    return _category(after, 0)


def set_category_active(request: Request, user: User, category_id: str, active: bool) -> dict:
    with request.app.state.engine.begin() as conn:
        row = _category_row(conn, user, category_id)
        after = repo.save_category(conn, row, {"isActive": active})
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_category", category_id, None,
                  {"isActive": active})
    return _category(after, 0)


def list_vendors(request: Request, user: User, show_all: bool) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        rows = repo.list_vendors(conn, user.tenant_id, show_all)
    return [_vendor(row) for row in rows]


def _vendor_values(dto: dict) -> dict:
    return {key: dto.get(key) for key in VENDOR_FIELDS}


def create_vendor(request: Request, user: User, dto: dict) -> dict:
    values = _vendor_values(dto)
    try:
        with request.app.state.engine.begin() as conn:
            created = repo.insert_vendor(conn, user.tenant_id, values)
            bme.audit(conn, request, user, "CREATE", "bme_vendor", str(created), None,
                      {"name": values["name"]})
    except IntegrityError as error:
        if bme.is_unique_violation(error):
            raise _conflict("A vendor with this name already exists") from None
        raise
    return _vendor({"id": str(created), **values, "isActive": True})


def _vendor_row(conn, user: User, vendor_id: str) -> dict:
    row = repo.find_vendor(conn, user.tenant_id, vendor_id)
    if not row:
        raise not_found("Vendor not found")
    return row


def update_vendor(request: Request, user: User, vendor_id: str, dto: dict) -> dict:
    try:
        with request.app.state.engine.begin() as conn:
            row = _vendor_row(conn, user, vendor_id)
            after = repo.save_vendor(conn, row, _vendor_values(dto))
            bme.audit(conn, request, user, "UPDATE", "bme_vendor", vendor_id, _vendor(row),
                      _vendor(after))
    except IntegrityError as error:
        if bme.is_unique_violation(error):
            raise _conflict("A vendor with this name already exists") from None
        raise
    return _vendor(after)


def set_vendor_active(request: Request, user: User, vendor_id: str, active: bool) -> dict:
    with request.app.state.engine.begin() as conn:
        row = _vendor_row(conn, user, vendor_id)
        after = repo.save_vendor(conn, row, {"isActive": active})
        bme.audit(conn, request, user, "STATUS_CHANGE", "bme_vendor", vendor_id, None,
                  {"isActive": active})
    return _vendor(after)


def _settings(conn, tenant_id: str) -> dict:
    found = bme.settings(conn, tenant_id)
    return {"expiryAlertDays": found["expiryAlertDays"], "pmDueSoonDays": found["pmDueSoonDays"]}


def get_settings(request: Request, user: User) -> dict:
    with request.app.state.engine.begin() as conn:
        return _settings(conn, user.tenant_id)


def update_settings(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        before = _settings(conn, user.tenant_id)
        repo.update_settings(conn, user.tenant_id, dto["expiryAlertDays"], dto["pmDueSoonDays"])
        bme.audit(conn, request, user, "UPDATE", "bme_settings", user.tenant_id, before,
                  {"expiryAlertDays": dto["expiryAlertDays"], "pmDueSoonDays": dto["pmDueSoonDays"]})
        return _settings(conn, user.tenant_id)
