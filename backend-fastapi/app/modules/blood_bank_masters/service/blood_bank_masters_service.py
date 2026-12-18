"""Port of blood-bank-masters.service.ts: the configurable lookup lists."""

import json

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.utils import apply_defined
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_masters.repository import blood_bank_masters_repository as repo
from app.modules.blood_bank_masters.entity.blood_bank_masters_entity import ENTITY, MAX_CODE_LENGTH, MAX_CONFIG_BYTES



def response(master: dict) -> dict:
    return {
        **{k: master[k] for k in
           ("id", "type", "code", "name", "description", "sortOrder", "isActive")},
        "config": master["config"] if master["config"] is not None else {},
        "createdAt": db.iso(master["createdAt"]),
        "updatedAt": db.iso(master["updatedAt"]),
    }


def _snapshot(master: dict) -> dict:
    return {k: master[k] for k in ("type", "code", "isActive", "config")}


def validate_config(master_type: str, config) -> dict:
    """A COMPONENT's shelf life is optional here; processing refuses one that has none."""
    if config is None:
        return {}
    if not isinstance(config, dict):
        raise http.bad_request("config must be an object")
    if len(json.dumps(config, separators=(",", ":"), ensure_ascii=False)) > MAX_CONFIG_BYTES:
        raise http.bad_request("config is too large")
    if master_type == "COMPONENT" and "shelfLifeHours" in config:
        hours = config["shelfLifeHours"]
        if isinstance(hours, bool) or not isinstance(hours, (int, float)) or hours <= 0:
            raise http.bad_request("config.shelfLifeHours must be a positive number")
    if master_type == "TEST_TYPE" and "mandatory" in config \
            and not isinstance(config["mandatory"], bool):
        raise http.bad_request("config.mandatory must be a boolean")
    return config


def list_masters(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response)


def get(engine: Engine, tenant_id: str, master_id: str) -> dict:
    with engine.connect() as conn:
        found = repo.find_by_id(conn, tenant_id, master_id)
    if not found:
        raise not_found("Master not found")
    return response(found)


def _mint_code(conn, tenant_id: str, master_type: str, name: str) -> str:
    """From the name (`Packed Red Cells` → PACKED_RED_CELLS), `_2`, `_3` when taken; a
    name with nothing usable takes the MST-0001 series. The same name twice is refused."""
    wanted = name.strip().lower()
    if any(m["name"].strip().lower() == wanted
           for m in repo.of_type(conn, tenant_id, master_type)):
        raise ApiError(409, f'{master_type} "{name}" already exists')
    base = codes.slugify_code(name, MAX_CODE_LENGTH)
    candidates = codes.slug_candidates(base, MAX_CODE_LENGTH) if base else codes.numbered_codes(
        lambda: codes.next_number(conn, tenant_id, "MASTER", "MST", yearly=False, pad=4))
    return codes.first_free_code(
        candidates,
        lambda c: repo.code_exists(conn, tenant_id, master_type, c))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    master_type, name = dto["type"], dto["name"]
    config = validate_config(master_type, dto.get("config"))
    sort_order, active = dto.get("sortOrder"), dto.get("isActive")
    with engine.begin() as conn:
        code = _mint_code(conn, ctx.tenant_id, master_type, name)
        with db.unique_conflict(f'{master_type} "{name}" already exists'):
            saved = repo.insert(conn, {
                "tenantId": ctx.tenant_id, "type": master_type, "code": code, "name": name,
                "description": dto.get("description"),
                "sortOrder": 0 if sort_order is None else sort_order,
                "isActive": True if active is None else active, "config": config,
                "createdByUserId": ctx.user_id, "updatedByUserId": ctx.user_id,
            })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, _snapshot(saved))
        return response(saved)


def _lock(conn, tenant_id: str, master_id: str) -> dict:
    master = repo.lock_by_id(conn, tenant_id, master_id)
    if not master:
        raise not_found("Master not found")
    return master


def update(engine: Engine, ctx: core.Ctx, master_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        master = _lock(conn, ctx.tenant_id, master_id)
        changes = apply_defined(dto, ("name", "description", "sortOrder", "isActive"))
        if "config" in dto:
            changes["config"] = validate_config(master["type"], dto["config"])
        saved = repo.update(conn, master, {**changes, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, master_id, _snapshot(master), _snapshot(saved))
        return response(saved)


def remove(engine: Engine, ctx: core.Ctx, master_id: str) -> None:
    """Soft delete frees the (type, code) pair; records keep their copy of the code."""
    with engine.begin() as conn:
        master = _lock(conn, ctx.tenant_id, master_id)
        repo.soft_delete(conn, ctx.tenant_id, master_id)
        core.audit(conn, ctx, "DELETE", ENTITY, master_id, _snapshot(master), None)
