"""Port of blood-bank-banks.service.ts."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db
from app.core.blood_bank.utils import apply_defined
from app.common.filters.errors import ApiError, bad_request, not_found
from app.modules.blood_bank_banks.repository import blood_bank_banks_repository as repo
from app.modules.blood_bank_banks.entity.blood_bank_banks_entity import CLOSED_REQUEST_STATUSES, ENTITY, TEXT, UPDATABLE


def response(bank: dict) -> dict:
    return {
        **{k: bank[k] for k in ("id", "branchId", "code", "name", *TEXT, "status")},
        "configuration": bank["configuration"] if bank["configuration"] is not None else {},
        "createdAt": db.iso(bank["createdAt"]),
        "updatedAt": db.iso(bank["updatedAt"]),
    }


def _snapshot(bank: dict) -> dict:
    return {k: bank[k] for k in ("code", "name", "branchId", "status")}


def list_banks(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response)


def get(engine: Engine, tenant_id: str, bank_id: str) -> dict:
    with engine.connect() as conn:
        return response(core.assert_blood_bank(conn, tenant_id, bank_id))


def _assert_branch(conn, tenant_id: str, branch_id: str) -> None:
    """Stops a bank being attached to another tenant's branch."""
    if not repo.find_branch(conn, tenant_id, branch_id):
        raise bad_request("Branch not found for this tenant")


def _mint_code(conn, tenant_id: str) -> str:
    """Gap-free BNK-001, BNK-002 ...; a code a legacy bank holds is skipped."""
    return codes.first_free_code(
        codes.numbered_codes(lambda: codes.next_number(
            conn, tenant_id, "BANK", "BNK", yearly=False, pad=3)),
        lambda code: repo.find_by_code(conn, tenant_id, code) is not None)


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    with engine.begin() as conn:
        if dto.get("branchId"):
            _assert_branch(conn, ctx.tenant_id, dto["branchId"])
        code = _mint_code(conn, ctx.tenant_id)
        with db.unique_conflict("Blood bank code already exists"):
            saved = repo.insert(conn, {
                "tenantId": ctx.tenant_id, "code": code, "name": dto["name"],
                "branchId": dto.get("branchId"), **{k: dto.get(k) for k in TEXT},
                "configuration": dto.get("configuration") or {}, "status": "ACTIVE",
                "createdByUserId": ctx.user_id, "updatedByUserId": ctx.user_id,
            })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, _snapshot(saved))
        return response(saved)


def _lock(conn, tenant_id: str, bank_id: str) -> dict:
    bank = repo.find_locked(conn, tenant_id, bank_id)
    if not bank:
        raise not_found("Blood bank not found")
    return bank


def update(engine: Engine, ctx: core.Ctx, bank_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        bank = _lock(conn, ctx.tenant_id, bank_id)
        if dto.get("branchId"):
            _assert_branch(conn, ctx.tenant_id, dto["branchId"])
        saved = repo.update(conn, bank,
                            {**apply_defined(dto, UPDATABLE), "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, bank_id, _snapshot(bank), _snapshot(saved))
        return response(saved)


def set_status(engine: Engine, ctx: core.Ctx, bank_id: str, status: str) -> dict:
    with engine.begin() as conn:
        bank = _lock(conn, ctx.tenant_id, bank_id)
        saved = repo.update(conn, bank,
                            {"status": status, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, bank_id, {"status": bank["status"]},
                   {"status": status})
        return response(saved)


def remove(engine: Engine, ctx: core.Ctx, bank_id: str) -> None:
    with engine.begin() as conn:
        bank = _lock(conn, ctx.tenant_id, bank_id)
        tenant = ctx.tenant_id
        held = (repo.count_units(conn, tenant, bank_id)
                or repo.count_components(conn, tenant, bank_id)
                or repo.count_open_requests(conn, tenant, bank_id, CLOSED_REQUEST_STATUSES))
        if held:
            raise ApiError(409, "Blood bank cannot be deleted while it holds units, components"
                                " or open requests; deactivate it instead")
        repo.soft_delete(conn, tenant, bank_id)
        core.audit(conn, ctx, "DELETE", ENTITY, bank_id, _snapshot(bank), None)
