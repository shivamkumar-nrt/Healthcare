"""Platform overview figures, across every customer tenant."""

import math
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import forbidden
from app.core.jsnum import number
from app.common.interceptors.response import iso_utc
from app.modules.dashboard_overview.repository import dashboard_overview_repository as repo
from app.modules.dashboard_overview.entity.dashboard_overview_entity import MONTHS


def _round(value: float):
    return number(Decimal(value).quantize(Decimal("0.01"), ROUND_HALF_UP))


def _month(value: datetime, delta: int = 0) -> datetime:
    """The first instant, UTC, of the month `delta` months from `value`'s."""
    years, month = divmod(value.month - 1 + delta, 12)
    return datetime(value.year + years, month + 1, 1, tzinfo=UTC)


def _bounds(start: datetime, end: datetime) -> dict:
    # The driver sends these as local wall-clock time, and so must this.
    return {"start": start.astimezone().replace(tzinfo=None),
            "end": end.astimezone().replace(tzinfo=None)}


def _totals(conn: Connection, end: datetime) -> tuple[int, int]:
    bound = _bounds(end, end)
    return repo.count_tenants(conn, bound), repo.count_tenant_users(conn, bound)


def _summary(conn: Connection, start: datetime, end: datetime):
    return repo.summary(conn, _bounds(start, end))


def _metric(current, previous) -> tuple[dict, dict]:
    current, previous = _round(current), _round(previous)
    change = _round(current - previous)
    percent = 0
    if previous > 0:
        percent = _round(change / previous * 100)
    elif current > 0:
        percent = 100
    return {"value": current}, {"change": change, "changePercent": percent}


def _plan_distribution(conn: Connection, bounds: dict) -> list[dict]:
    rows = repo.plan_distribution(conn, bounds)
    return [{"name": r.name, "value": r.value,
             "color": "#94a3b8" if r.color is None else r.color} for r in rows]


def _status(raw: str) -> str:
    value = raw.strip().lower()
    return "trial" if "trial" in value else "active" if value == "active" else "inactive"


def _top_tenants(conn: Connection, bounds: dict) -> list[dict]:
    rows = repo.top_tenant_rows(conn, bounds)
    grouped: dict = {}
    for row in rows:
        revenue = float(row.mrr or 0)
        plan = "Unknown" if row.plan is None else row.plan
        entry = grouped.get(row.id)
        if not entry:
            grouped[row.id] = {"name": row.name, "status": row.status, "mrr": revenue,
                               "plan": plan, "top": revenue}
            continue
        entry["mrr"] += revenue
        if revenue > entry["top"]:
            entry["top"] = revenue
            if row.plan is not None:
                entry["plan"] = row.plan
    if not grouped:
        return []
    counts = repo.tenant_user_counts(conn, list(grouped))
    tenants = [{"name": e["name"], "plan": e["plan"], "users": counts.get(key, 0),
                "mrr": _round(e["mrr"]), "status": _status(e["status"])}
               for key, e in grouped.items()]
    return sorted(tenants, key=lambda item: -item["mrr"])[:5]


def _ago(value: datetime, now: datetime) -> str:
    minutes = math.floor(max(0.0, (now - value).total_seconds()) / 60)
    if minutes < 1:
        return "just now"
    for size, unit in ((minutes, "minute"), (minutes // 60, "hour"), (minutes // 1440, "day")):
        limit = {"minute": 60, "hour": 24}.get(unit)
        if limit is None or size < limit:
            return f"{size} {unit}{'' if size == 1 else 's'} ago"


def _activity(row, now: datetime) -> dict:
    # The raw query skips the UTC conversion, so NestJS reads these as local time.
    billing, created, updated = (
        v.astimezone(UTC) for v in (row.nextBillingDate, row.createdAt, row.updatedAt))
    paid = row.paymentStatus.lower() == "paid"
    monthly = float(row.totalAmount or 0) / max(1, row.durationMonths or 0)
    money = f"{row.currency} {_round(monthly):.2f}"
    if not paid and billing < now:
        kind, action = "warning", f"Payment overdue - {money}"
    elif row.status.lower() == "cancelled":
        kind, action = "warning", "Subscription cancelled"
    elif created >= now - timedelta(hours=24):
        kind, action = "new", "New subscription created"
    elif updated > created + timedelta(minutes=5):
        kind, action = "renewal", "Subscription renewed"
    elif paid:
        kind, action = "payment", f"Payment received - {money}"
    else:
        kind = "upgrade"
        action = f"Plan updated to {row.plan}" if row.plan else "Subscription updated"
    return {"tenant": row.tenant, "action": action, "time": _ago(updated, now), "type": kind}


def _recent_activity(conn: Connection, now: datetime) -> list[dict]:
    rows = repo.recent_activity_rows(conn)
    return [_activity(row, now) for row in rows]


def overview(engine: Engine, user: User) -> dict:
    if user.type != "ADMIN":
        raise forbidden("Only platform admins can access dashboard overview analytics.")
    now = datetime.now(UTC)
    current, previous, after = _month(now), _month(now, -1), _month(now, 1)
    bounds = _bounds(current, after)
    with engine.connect() as conn:
        tenants, users = _totals(conn, after)
        old_tenants, old_users = _totals(conn, current)
        this_month = _summary(conn, current, after)
        last_month = _summary(conn, previous, current)
        metrics = {
            "totalTenants": _metric(tenants, old_tenants),
            "activeSubscriptions": _metric(this_month.subscriptions, last_month.subscriptions),
            "monthlyRevenue": _metric(this_month.revenue, last_month.revenue),
            "totalUsers": _metric(users, old_users),
        }
        trend = []
        for offset in range(5, -1, -1):
            start = _month(now, -offset)
            summary = _summary(conn, start, _month(start, 1))
            trend.append({"month": MONTHS[start.month - 1], "revenue": _round(summary.revenue),
                          "subscriptions": summary.subscriptions})
        return {
            "generatedAt": iso_utc(now),
            "stats": {key: value for key, (value, _) in metrics.items()},
            "comparisons": {key: change for key, (_, change) in metrics.items()},
            "revenueTrend": trend,
            "planDistribution": _plan_distribution(conn, bounds),
            "recentActivity": _recent_activity(conn, now),
            "topTenants": _top_tenants(conn, bounds),
        }
