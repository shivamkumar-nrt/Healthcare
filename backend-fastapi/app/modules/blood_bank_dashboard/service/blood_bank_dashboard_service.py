"""Port of blood-bank-dashboard.{service,util}.ts.

The SQL is NestJS's, including which clock each comparison uses. References only:
no donor or patient data is read.
"""

from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.core.blood_bank import db
from app.core.blood_bank.constants import BLOOD_GROUPS
from app.modules.blood_bank_dashboard.repository import blood_bank_dashboard_repository as repo
from app.modules.blood_bank_dashboard.entity.blood_bank_dashboard_entity import COMPONENT_STATUSES, TREND_MONTHS
from app.modules.blood_bank_dashboard.repository.blood_bank_dashboard_repository import Scope
from app.modules.blood_bank_reports.entity.blood_bank_reports_datasets_entity import plain


def _count(value) -> int:
    return int(value or 0)


def _iso(value: datetime) -> str:
    """A raw timestamp as node-postgres reads it: in the server's local time."""
    return db.iso(value.astimezone())


def _month_keys(now: datetime, count: int) -> list[str]:
    now = now.astimezone(UTC)
    index = now.year * 12 + now.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(index - count + 1, index + 1)]


def _series(rows: list[dict], months: list[str], with_volume: bool = False) -> list[dict]:
    """Months with no rows are reported as zero so a trend chart has no gaps."""
    found = {r["month"]: r for r in rows}
    return [{"month": m, "count": _count(found.get(m, {}).get("count")),
             **({"volumeMl": _count(found.get(m, {}).get("volumeMl"))} if with_volume else {})}
            for m in months]


def _by_group(rows: list[dict]) -> list[dict]:
    found = {r["label"]: r["count"] for r in rows}
    return [{"label": g, "count": _count(found.get(g))} for g in BLOOD_GROUPS]


def _labels(rows: list[dict]) -> list[dict]:
    return [{"label": r["label"] or "", "count": _count(r["count"])} for r in rows]


def _stock_by_group(scope: Scope) -> list[dict]:
    """One row per group. `critical` needs a configured threshold, and near expiry is
    null (not zero) without a window: an unconfigured clinic is never told it is safe."""
    stock = repo.stock_by_group(scope)
    pending = repo.pending_by_group(scope)
    groups = []
    for group in BLOOD_GROUPS:
        row = stock.get(group, {})
        available = _count(row.get("available"))
        groups.append({
            "bloodGroup": group, "available": available,
            "reserved": _count(row.get("reserved")),
            "nearExpiry": None if scope.near_hours is None else _count(row.get("nearExpiry")),
            "critical": scope.threshold is not None and available < scope.threshold,
            "pendingRequests": _count(pending.get(group)),
        })
    return groups


def summary(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        found = repo.component_counts(scope)
        components = {k: _count(found.get(k)) for k in ("total", *COMPONENT_STATUSES)}
        components["nearExpiry"] = (None if scope.near_hours is None
                                    else _count(found["nearExpiry"]))

        wastage = repo.wastage_summary(scope)

        return {
            "units": repo.units_total(scope),
            "components": components,
            "nearExpiryConfigured": scope.near_hours is not None,
            "wastage": {"count": _count(wastage["count"]),
                        "volumeMl": _count(wastage["volumeMl"])},
            "pendingRequests": repo.pending_requests_total(scope),
            "today": {
                "collections": repo.collections_today(scope),
                "issues": repo.today_on_component(scope, "blood_bank_issues", "i", "issuedAt"),
                "transfusions": repo.today_on_component(scope, "blood_bank_transfusions", "tf",
                                                        "startedAt"),
            },
            "activeDonors": repo.active_donors(scope),
            "generatedAt": db.iso(db.now()),
        }


def blood_groups(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        return {
            "criticalStockThreshold": scope.threshold,
            "criticalThresholdConfigured": scope.threshold is not None,
            "nearExpiryConfigured": scope.near_hours is not None,
            "groups": _stock_by_group(scope),
        }


def alerts(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        configured = scope.near_hours is not None
        groups = _stock_by_group(scope)
        total, items = None, []
        if configured:
            total = repo.near_expiry_total(scope)
            items = repo.near_expiry_items(scope)
        counts = repo.expired_and_pending_disposal(scope)
    return {
        "criticalStock": {"configured": scope.threshold is not None,
                          "threshold": scope.threshold,
                          "groups": [g for g in groups if g["critical"]]},
        "nearExpiry": {"configured": configured, "total": total, "items": [{
            "componentId": str(r["id"]), "componentNumber": r["componentNumber"],
            "unitNumber": r["unitNumber"], "componentCode": r["componentCode"],
            "bloodGroup": r["bloodGroup"], "status": r["status"],
            "expiresAt": _iso(r["expiresAt"])} for r in items]},
        "expired": _count(counts["expired"]),
        "disposalPending": _count(counts["disposalPending"]),
        "pendingRequests": sum(g["pendingRequests"] for g in groups),
    }


def donors(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    """Donors are not bank-scoped (a donor can give at any bank), so the bank filter
    narrows only the donation counts and the trend."""
    months = _month_keys(datetime.now(UTC), TREND_MONTHS)
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        figures = repo.donor_figures(scope)
        distribution = repo.donor_group_distribution(scope)
        donations = repo.donation_counts(scope)
        trend = repo.donation_trend(scope)
    repeat, donated = _count(figures["repeat"]), _count(figures["donated"])
    return {
        **{k: _count(figures[k]) for k in (
            "total", "active", "newThisMonth", "repeat", "totalDonations", "eligible",
            "temporarilyDeferred", "permanentlyDeferred", "pendingEligibility",
            "eligibleAgainToday", "notYetEligible")},
        "donationsToday": _count(donations["today"]),
        "donationsThisMonth": _count(donations["thisMonth"]),
        "repeatDonationRate":
            plain(int(repeat / donated * 10000 + 0.5) / 10000) if donated > 0 else None,
        "bloodGroupDistribution": _by_group(distribution),
        "donationTrend": _series(trend, months),
    }


def expiry_disposal(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    months = _month_keys(datetime.now(UTC), TREND_MONTHS)
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        configured = scope.near_hours is not None
        components = repo.expiry_component_counts(scope, configured)
        disposals = repo.disposal_counts(scope)
        wasted = repo.wastage_this_month(scope)
        expiry_trend = repo.expiry_trend(scope)
        disposal_trend = repo.disposal_trend(scope)
        wastage_trend = repo.wastage_trend(scope)
        by_group = repo.wastage_by_group(scope)
        by_component = repo.wastage_by_component(scope)
        reasons = repo.disposal_reasons(scope)
    return {
        "nearExpiryConfigured": configured,
        "nearExpiry": _count(components["nearExpiry"]) if configured else None,
        "expiredToday": _count(components["expiredToday"]),
        "expiredThisWeek": _count(components["expiredThisWeek"]),
        "disposalPending": _count(components["disposalPending"]),
        "awaitingApproval": _count(disposals["awaiting"]),
        "approvedForDisposal": _count(disposals["approved"]),
        "disposedToday": _count(disposals["disposedToday"]),
        "disposedThisMonth": _count(disposals["disposedThisMonth"]),
        "wastageThisMonth": {"count": _count(wasted["count"]),
                             "volumeMl": _count(wasted["volumeMl"])},
        "expiryTrend": _series(expiry_trend, months),
        "disposalTrend": _series(disposal_trend, months),
        "wastageTrend": _series(wastage_trend, months, True),
        "wastageByBloodGroup": _by_group(by_group),
        "wastageByComponent": _labels(by_component),
        "disposalReasons": _labels(reasons),
    }


def activity(engine: Engine, tenant_id: str, bank_id: str | None) -> dict:
    with engine.connect() as conn:
        scope = Scope(conn, tenant_id, bank_id)
        collections = repo.recent_collections(scope)
        issues = repo.recent_moved(scope, "blood_bank_issues", "i", "issueNumber", "issuedAt")
        transfusions = repo.recent_moved(scope, "blood_bank_transfusions", "tf",
                                         "transfusionNumber", "startedAt")
        entries = repo.recent_audit(scope)

    def item(row: dict) -> dict:
        return {"reference": row["reference"] or "", "unitNumber": row["unitNumber"],
                "bloodGroup": row["bloodGroup"], "status": row["status"],
                "occurredAt": _iso(row["occurredAt"])}

    return {
        "collections": [item(r) for r in collections],
        "issues": [item(r) for r in issues],
        "transfusions": [item(r) for r in transfusions],
        # NestJS reads createdAt raw here, so its UTC wall-clock is taken as local.
        "audit": [{"id": str(r["id"]), "action": r["action"], "entityType": r["entityType"],
                   "entityId": r["entityId"], "actorUserId": r["actorUserId"] and str(r["actorUserId"]),
                   "createdAt": _iso(r["at"])} for r in entries],
    }
