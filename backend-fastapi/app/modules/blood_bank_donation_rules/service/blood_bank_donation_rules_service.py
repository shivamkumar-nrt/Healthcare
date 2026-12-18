"""Port of blood-bank-donation-rules.service.ts."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db, http
from app.core.blood_bank.utils import apply_defined, is_valid_date_only
from app.common.filters.errors import not_found
from app.modules.blood_bank_donation_rules.repository import blood_bank_donation_rules_repository as repo
from app.modules.blood_bank_donation_rules.entity.blood_bank_donation_rules_entity import ENTITY, SNAPSHOT, UPDATABLE


def response(rule: dict) -> dict:
    return {**{k: rule[k] for k in ("id", "name", *SNAPSHOT)},
            "createdAt": db.iso(rule["createdAt"]), "updatedAt": db.iso(rule["updatedAt"])}


def _snapshot(rule: dict) -> dict:
    return {k: rule[k] for k in SNAPSHOT}


def _validate_shape(value, start, end) -> None:
    """Cross-field checks. A partial update may carry nulls, hence the None tests."""
    if not isinstance(value, int) or value <= 0:
        raise http.bad_request("intervalValue must be a positive integer")
    if start is None or not is_valid_date_only(start):
        raise http.bad_request("effectiveFrom is not a valid date")
    if end is not None:
        if not is_valid_date_only(end):
            raise http.bad_request("effectiveTo is not a valid date")
        if start > end:
            raise http.bad_request("effectiveFrom must not be after effectiveTo")


def _assert_scope(conn, tenant_id: str, bank_id: str | None, donation_type: str | None) -> None:
    if bank_id:
        repo.assert_blood_bank(conn, tenant_id, bank_id)
    if donation_type:
        repo.require_donation_type(conn, tenant_id, donation_type)


def _find(conn, tenant_id: str, rule_id: str, lock: bool = False) -> dict:
    rule = repo.find(conn, tenant_id, rule_id, lock=lock)
    if not rule:
        raise not_found("Donation rule not found")
    return rule


def list_rules(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response)


def get(engine: Engine, tenant_id: str, rule_id: str) -> dict:
    with engine.connect() as conn:
        return response(_find(conn, tenant_id, rule_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    _validate_shape(dto["intervalValue"], dto["effectiveFrom"], dto.get("effectiveTo"))
    with engine.begin() as conn:
        _assert_scope(conn, ctx.tenant_id, dto.get("bloodBankId"), dto.get("donationType"))
        active = dto.get("isActive")
        saved = repo.insert(conn, {
            "tenantId": ctx.tenant_id, **{k: dto.get(k) for k in UPDATABLE},
            "isActive": True if active is None else active,
            "createdByUserId": ctx.user_id, "updatedByUserId": ctx.user_id,
        })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, _snapshot(saved))
        return response(saved)


def update(engine: Engine, ctx: core.Ctx, rule_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        rule = _find(conn, ctx.tenant_id, rule_id, lock=True)
        changes = apply_defined(dto, UPDATABLE)
        merged = {**rule, **changes}
        _validate_shape(merged["intervalValue"], merged["effectiveFrom"], merged["effectiveTo"])
        _assert_scope(conn, ctx.tenant_id, merged["bloodBankId"], merged["donationType"])
        saved = repo.update(conn, rule, {**changes, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, rule_id, _snapshot(rule), _snapshot(saved))
        return response(saved)


def set_active(engine: Engine, ctx: core.Ctx, rule_id: str, active: bool) -> dict:
    with engine.begin() as conn:
        rule = _find(conn, ctx.tenant_id, rule_id, lock=True)
        saved = repo.update(conn, rule, {"isActive": active, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, rule_id, {"isActive": rule["isActive"]},
                   {"isActive": active})
        return response(saved)
