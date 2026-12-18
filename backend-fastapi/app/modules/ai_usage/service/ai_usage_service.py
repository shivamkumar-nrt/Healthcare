"""AI usage reports and model prices."""

import math
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Connection, Engine

from app.core import jsdate
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden, not_found
from app.core.jsnum import number
from app.common.interceptors.response import iso_utc
from app.modules.ai_usage.repository import ai_usage_repository as repo
from app.modules.ai_usage.entity.ai_usage_entity import EVENT as _EVENT
from app.modules.ai_usage.entity.ai_usage_entity import KEYS as _KEYS
from app.modules.ai_usage.entity.ai_usage_entity import PERIOD_DAYS as _PERIOD_DAYS
from app.modules.ai_usage.entity.ai_usage_entity import RATES as _RATES
from app.modules.ai_usage.entity.ai_usage_entity import UUIDS as _UUIDS


def assert_platform_admin(user: User) -> None:
    if user.type != "ADMIN":
        raise forbidden("Permission denied")


def require_tenant(user: User) -> str:
    if not user.tenant_id:
        raise forbidden("Permission denied")
    return user.tenant_id


def _instant(value: str) -> datetime:
    parsed = jsdate.parse(value)
    if parsed is None:  # NestJS hands an invalid date to the database, which refuses it
        raise ApiError(500, "Internal server error")
    return parsed.astimezone(UTC)


def _date_range(query: dict) -> tuple[datetime, datetime]:
    to = _instant(f"{query['to']}T23:59:59.999Z") if query.get("to") else datetime.now(UTC)
    days = _PERIOD_DAYS[query.get("period") or "monthly"]
    earliest = (to - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    start = _instant(f"{query['from']}T00:00:00.000Z") if query.get("from") else earliest
    return max(start, earliest), to


def _filters(query: dict, tenant_id: str | None, scoped: bool) -> tuple[str, dict]:
    start, end = _date_range(query)
    # The driver sends these bounds as local wall-clock time, and so must this.
    params = {"from": start.astimezone().replace(tzinfo=None),
              "to": end.astimezone().replace(tzinfo=None)}
    clauses = ['e."createdAt" BETWEEN :from AND :to', 'e."deletedAt" IS NULL']
    if scoped or tenant_id:
        clauses.append('e."tenantId" = :tenant')
        params["tenant"] = tenant_id
    for key in ("provider", "model", "purpose"):
        if query.get(key):
            clauses.append(f"e.{key} = :{key}")
            params[key] = query[key].strip()
    return " AND ".join(clauses), params


def _plan_credits(conn: Connection, tenant_id: str):
    """What the latest subscription was bought with, not the plan as since edited."""
    row = repo.plan_credits_row(conn, tenant_id)
    if row:
        snapshot = row["snapshot"]
        if isinstance(snapshot, dict) and isinstance(snapshot.get("featureSlugs"), list):
            return number(snapshot.get("aiCreditsIncluded"))
        return number(row["credits"])
    return number(repo.tenant_plan_credits(conn, tenant_id))


def _assert_tenant(conn: Connection, tenant_id: str) -> None:
    if not repo.tenant_exists(conn, tenant_id):
        raise not_found("Tenant not found")


def summary(engine: Engine, query: dict, tenant_id: str | None, scoped: bool) -> dict:
    """`scoped` confines the figures to one tenant; an admin may leave it open."""
    with engine.connect() as conn:
        if not scoped and tenant_id:
            _assert_tenant(conn, tenant_id)
        where, params = _filters(query, tenant_id, scoped)
        total = repo.usage_totals(conn, where, params)
        included = _plan_credits(conn, tenant_id) if tenant_id else 0
        used = number(total["creditUnits"])

        def breakdown(field: str) -> list[dict]:
            order = "ASC" if field == "date" else "DESC"
            found = repo.usage_breakdown(conn, _KEYS[field], order, where, params)
            return [{"key": r["key"], "requestCount": int(r["requests"]),
                     "totalTokens": int(r["tokens"]), "totalCharge": number(r["charge"]),
                     "creditUnits": number(r["credits"])} for r in found]

        return {
            "totals": {
                "aiCreditsIncluded": included,
                "creditUnitsUsed": used,
                "remainingCredits": number(included - used),
                "totalCharge": number(total["totalCharge"]),
                **{k: int(total[k]) for k in (
                    "inputTokens", "outputTokens", "totalTokens", "requestCount")},
            },
            "byDate": breakdown("date"),
            "byProvider": breakdown("provider"),
            "byModel": breakdown("model"),
            "byPurpose": breakdown("purpose"),
            "byFeature": breakdown("feature"),
        }


def _event(row, admin: bool) -> dict:
    item = {"id": str(row["id"]), "tenantId": str(row["tenantId"]),
            "tenantName": row["tenantName"]}
    for key in _EVENT[1:]:
        value = row[key]
        item[key] = str(value) if key in _UUIDS and value is not None else value
    item["totalCharge"] = number(row["totalCharge"])
    item["creditUnits"] = number(row["creditUnits"])
    if admin:  # the platform never sees whose appointment it was
        item["appointmentId"] = item["patientId"] = None
    item["createdAt"] = iso_utc(row["createdAt"])
    return item


def events(engine: Engine, query: dict, tenant_id: str | None, scoped: bool) -> dict:
    page = int(query.get("page") or 1)
    limit = int(query.get("limit") or 20)
    with engine.connect() as conn:
        if not scoped and tenant_id:
            _assert_tenant(conn, tenant_id)
        where, params = _filters(query, tenant_id, scoped)
        columns = ", ".join(f'e."{c}"' for c in ("id", "createdAt", *_EVENT))
        rows = repo.event_rows(conn, columns, where, params, (page - 1) * limit, limit)
        total = repo.count_events(conn, where, params)
    return {"items": [_event(r, not scoped) for r in rows], "page": page, "limit": limit,
            "totalItems": total, "totalPages": max(math.ceil(total / limit), 1)}


def _pricing(row) -> dict:
    return {
        "id": str(row["id"]), "provider": row["provider"], "model": row["model"],
        "purpose": "all_purposes", "currency": row["currency"],
        **{k: number(row[k]) for k in _RATES}, "isActive": row["isActive"],
    }


def list_pricing(engine: Engine) -> list[dict]:
    """One entry per model: its `default` row where there is one."""
    with engine.connect() as conn:
        rows = repo.pricing_rows(conn)
    models: dict = {}
    for row in rows:
        key = (row["provider"], row["model"])
        if key not in models or row["purpose"] == "default":
            models[key] = row
    return [_pricing(row) for row in models.values()]


def _sync(conn: Connection, pricing: dict) -> dict:
    """Every purpose of one model is given the same price."""
    siblings = repo.pricing_siblings(conn, pricing["provider"], pricing["model"])
    shared = ("currency", *_RATES, "isActive")
    if not siblings:
        names = ("provider", "model", "purpose", *shared)
        return repo.insert_pricing(conn, pricing, names)
    saved = []
    for row in siblings:
        changed = [k for k in shared
                   if (number(row[k]) != number(pricing[k]) if k in _RATES
                       else row[k] != pricing[k])]
        if changed:
            repo.update_pricing_fields(conn, row["id"], {k: pricing[k] for k in changed})
        saved.append({**row, **{k: pricing[k] for k in shared}})
    return next((r for r in saved if r["id"] == pricing.get("id")), saved[0])


def create_pricing(engine: Engine, dto: dict) -> dict:
    scope = {k: dto[k].strip() for k in ("provider", "model", "purpose")}
    with engine.begin() as conn:
        existing = repo.find_pricing_id(conn, scope)
        pricing = {
            **scope, "id": existing, "currency": dto["currency"].strip().upper(),
            **{k: f"{dto[k]:.6f}" for k in _RATES},
            "isActive": True if dto.get("isActive") is None else dto["isActive"],
        }
        return _pricing(_sync(conn, pricing))


def update_pricing(engine: Engine, pricing_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = repo.find_pricing(conn, pricing_id)
        if not row:
            raise not_found("AI pricing not found")
        pricing = dict(row)
        # A null value fails here, as it does in NestJS.
        if "currency" in dto:
            pricing["currency"] = dto["currency"].strip().upper()
        for key in _RATES:
            if key in dto:
                pricing[key] = f"{dto[key]:.6f}"
        if "isActive" in dto:
            pricing["isActive"] = dto["isActive"]
        return _pricing(_sync(conn, pricing))
