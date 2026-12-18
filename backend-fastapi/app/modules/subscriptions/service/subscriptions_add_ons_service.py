"""The add-on catalogue and each clinic's add-ons. Port of subscription-add-ons.service.ts."""

from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden, not_found
from app.core.jsnum import number
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.subscriptions.repository import subscriptions_add_ons_repository as repo
from app.modules.subscriptions.service.subscriptions_service import require_uuid


def _admin_only(user: User) -> None:
    if user.type != "ADMIN":
        raise forbidden("Only platform admins can manage add-ons")


def _catalog_response(row) -> dict:
    return {
        "id": str(row["id"]),
        **{k: row[k] for k in ("slug", "name", "description", "category", "icon")},
        "pricePerMonth": number(row["pricePerMonth"]),
        **{k: row[k] for k in ("billingCycle", "isActive", "sortOrder")},
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, column: str, value: str):
    row = repo.find(conn, column, value)
    if not row:
        raise not_found("Subscription add-on not found")
    return row


def list_catalog(engine: Engine, user: User, search, status) -> list[dict]:
    _admin_only(user)
    if isinstance(search, list) or isinstance(status, list):
        raise ApiError(500, "Internal server error")  # .trim() of an array
    where, params = ['"deletedAt" IS NULL'], {}
    if search and search.strip():
        where.append("(name ILIKE :q OR slug ILIKE :q OR category ILIKE :q)")
        params["q"] = f"%{search.strip()}%"
    wanted = {"active": True, "inactive": False}.get((status or "").strip().lower())
    if wanted is not None:
        where.append('"isActive" = :active')
        params["active"] = wanted
    with engine.connect() as conn:
        rows = repo.search_catalog(conn, where, params)
    return [_catalog_response(r) for r in rows]


def get_item(engine: Engine, user: User, item_id: str) -> dict:
    _admin_only(user)
    require_uuid(item_id)
    with engine.connect() as conn:
        return _catalog_response(_find(conn, "id", item_id))


def create_item(engine: Engine, user: User, dto: dict) -> dict:
    _admin_only(user)
    slug = dto["slug"].strip()
    with engine.begin() as conn:
        if repo.slug_exists(conn, slug):
            raise ApiError(409, "Subscription add-on slug already exists")
        values = {
            "slug": slug,
            **{k: dto[k].strip() for k in ("name", "description", "category", "icon")},
            "pricePerMonth": f"{dto['pricePerMonth']:.2f}",
            "billingCycle": (dto.get("billingCycle") or "").strip() or "monthly",
            "isActive": True if dto.get("isActive") is None else dto["isActive"],
            "sortOrder": dto.get("sortOrder") or 0,
        }
        row = repo.insert_item(conn, values)
    return _catalog_response(row)


def _update(conn: Connection, row, changes: dict):
    changed = {k: v for k, v in changes.items() if str(row[k]) != str(v)}
    if changed:
        repo.update_item(conn, row["id"], changed)
    return _catalog_response(_find(conn, "id", str(row["id"])))


def update_item(engine: Engine, user: User, item_id: str, dto: dict) -> dict:
    _admin_only(user)
    require_uuid(item_id)
    with engine.begin() as conn:
        row = _find(conn, "id", item_id)
        if any(value is None for value in dto.values()):
            raise ApiError(500, "Internal server error")  # NestJS dereferences or stores the null
        changes = {}
        for key, value in dto.items():
            if key in ("name", "description", "category", "icon"):
                value = value.strip()
            elif key == "pricePerMonth":
                value = f"{value:.2f}"
            elif key == "billingCycle":
                value = value.strip() or "monthly"
            changes[key] = value
        return _update(conn, row, changes)


def deactivate_item(engine: Engine, user: User, item_id: str) -> dict:
    _admin_only(user)
    require_uuid(item_id)
    with engine.begin() as conn:
        return _update(conn, _find(conn, "id", item_id), {"isActive": False})


def _subscription_tenant(conn: Connection, subscription_id: str) -> str:
    require_uuid(subscription_id)
    tenant = repo.subscription_tenant(conn, subscription_id)
    if not tenant:
        raise not_found("Subscription not found")
    return str(tenant)


def list_for_subscription(engine: Engine, user: User, subscription_id: str) -> list[dict]:
    _admin_only(user)
    with engine.connect() as conn:
        tenant = _subscription_tenant(conn, subscription_id)
        catalog = repo.all_catalog(conn)
        own = repo.tenant_add_ons(conn, tenant)
    result = []
    for item in catalog:
        row = own.get(item["id"])
        result.append(_catalog_response(item) | {
            "enabled": row["enabled"] if row else False,
            "usageLabel": row["usageLabel"] if row else None,
            "usagePercent": row["usagePercent"] if row else 0})
    return result


def toggle(engine: Engine, user: User, subscription_id: str, slug: str, dto: dict) -> list[dict]:
    _admin_only(user)
    with engine.begin() as conn:
        tenant = _subscription_tenant(conn, subscription_id)
        add_on = _find(conn, "slug", slug)
        row = repo.find_tenant_add_on(conn, tenant, add_on["id"])
        was_enabled = row["enabled"] if row else False
        changes = {"enabled": dto["enabled"]}
        if "usageLabel" in dto:
            changes["usageLabel"] = (dto["usageLabel"] or "").strip() or None
        if "usagePercent" in dto:
            if dto["usagePercent"] is None:
                raise ApiError(500, "Internal server error")
            changes["usagePercent"] = dto["usagePercent"]
        if not row:
            changes |= {"tenantId": tenant, "addOnId": add_on["id"]}
            row_id = repo.insert_tenant_add_on(conn, changes)
        else:
            row_id = row["id"]
            changed = {k: v for k, v in changes.items() if row[k] != v}
            if changed:
                repo.update_tenant_add_on(conn, row_id, changed)
    if was_enabled != dto["enabled"]:
        word = "on" if dto["enabled"] else "off"
        staff_notice.notify_directors(
            engine, tenant, "tenant_account_changed", user.id, title=f"Add-on turned {word}",
            message=f"Klinivate turned {word} the {add_on['name']} add-on for your clinic.",
            entityType="tenant_add_on", entityId=str(row_id), actionLabel="Open subscription",
            actionUrl="/subscription/management", type="info")
    # The NestJS service re-reads through its own read check, after saving.
    with engine.connect() as conn:
        assert_permission(conn, user.id, user.type, "admin:add_on:read", user.tenant_id)
    return list_for_subscription(engine, user, subscription_id)
