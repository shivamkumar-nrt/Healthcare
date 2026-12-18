"""Schedule H1 register reads and the per-role discount caps."""

from app.common.guards.auth import User
from app.core.pharmacy_common import entity, insert, num, update
from app.modules.pharmacy_core_compliance.repository import pharmacy_core_compliance_repository as repo
from app.modules.pharmacy_core_compliance.entity.pharmacy_core_compliance_entity import POLICIES


def h1_register(conn, tenant_id: str, query: dict) -> list:
    rows = repo.h1_register(conn, tenant_id, query)
    out = []
    for row in rows:
        sales, purchase, per = row.pop("s_unit"), row.pop("p_unit"), row.pop("per_unit")
        out.append({**entity(row), "salesUnitLabel": sales or None,
                    "purchaseUnitLabel": purchase or None,
                    "unitsPerPurchaseUnit": max(1, int(per or 1))})
    return out


def list_policies(conn, tenant_id: str) -> list:
    return [entity(r) for r in repo.policies(conn, tenant_id)]


def role_names(conn, tenant_id: str) -> list:
    rows = repo.role_names(conn, tenant_id)
    return [r["name"] for r in rows]


def my_cap(conn, user: User) -> dict:
    mine = (user.role or "").strip().lower()
    applicable = [p for p in repo.policies(conn, user.tenant_id, active_only=True)
                  if user.role and p["roleName"].strip().lower() == mine]
    cap, approval = None, None
    if applicable:
        cap = min(num(p["maxDiscountPercent"]) for p in applicable)
        limits = [p["requiresApprovalAbovePercent"] for p in applicable
                  if p["requiresApprovalAbovePercent"] is not None]
        # A single limit is handed back as the column's text, as NestJS does.
        if len(limits) == 1:
            approval = format(limits[0], "f")
        elif limits:
            approval = min(num(v) for v in limits)
    return {"role": user.role, "maxDiscountPercent": cap,
            "requiresApprovalAbovePercent": approval}


def save_policy(conn, user: User, dto: dict) -> dict:
    tenant, role = user.tenant_id, dto["roleName"].strip()
    existing = repo.policy_for_role(conn, tenant, role)
    cap, approval = dto["maxDiscountPercent"], dto.get("requiresApprovalAbovePercent")
    active = dto.get("isActive")
    if existing:
        saved = update(conn, POLICIES, existing, {
            "maxDiscountPercent": cap, "requiresApprovalAbovePercent": approval,
            "isActive": existing["isActive"] if active is None else active})
        return {**entity(saved), "maxDiscountPercent": cap,
                "requiresApprovalAbovePercent": approval}
    saved = insert(conn, POLICIES, {
        "tenantId": tenant, "roleName": role, "maxDiscountPercent": cap,
        "requiresApprovalAbovePercent": approval, "isActive": True if active is None else active})
    return {**entity(saved), "requiresApprovalAbovePercent": approval}
