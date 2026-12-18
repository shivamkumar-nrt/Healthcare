"""All SQL for the blood bank dashboard. Receives an open connection; owns no transactions.

The SQL is NestJS's, including which clock each comparison uses. References only:
no donor or patient data is read.
"""

from app.core.blood_bank import core, db
from app.modules.blood_bank_dashboard.entity.blood_bank_dashboard_entity import (
    AWAITING_APPROVAL, COMPONENT_STATUSES, DISTRIBUTION_LIMIT, DONOR_FILTERS, LIVE_STOCK,
    NEAR_EXPIRY, NEAR_EXPIRY_LIST_SIZE, PENDING_REQUESTS, RECENT_ACTIVITY_SIZE, START_OF_DAY,
    START_OF_MONTH, START_OF_WEEK, TREND_START)
from app.modules.blood_bank_reports.entity.blood_bank_reports_registry_entity import AUDIT_PREFIX


class Scope:
    """Every dashboard query starts here, so the clinic clause cannot be forgotten."""

    def __init__(self, conn, tenant_id: str, bank_id: str | None):
        self.conn, self.bank_id = conn, bank_id
        settings = core.get_settings(conn, tenant_id)
        self.near_hours = settings["nearExpiryHours"]
        self.threshold = settings["criticalStockThreshold"]
        self.params = {"tenantId": tenant_id, "bloodBankId": bank_id, "liveStock": LIVE_STOCK,
                       "nearExpiryHours": self.near_hours, "awaiting": AWAITING_APPROVAL,
                       "pendingStatuses": PENDING_REQUESTS}

    def where(self, alias: str, banked: bool = False, deletable: bool = True) -> str:
        sql = f'{alias}."tenantId" = :tenantId'
        if deletable:
            sql += f' AND {alias}."deletedAt" IS NULL'
        if banked and self.bank_id:
            sql += f' AND {alias}."bloodBankId" = :bloodBankId'
        return sql

    def component_bank(self) -> str:
        return ' AND k."bloodBankId" = :bloodBankId' if self.bank_id else ""

    def rows(self, sql: str) -> list[dict]:
        used = {k: v for k, v in self.params.items() if f":{k}" in sql}
        return [dict(r) for r in db.execute(self.conn, sql, **used).mappings()]

    def row(self, sql: str) -> dict:
        return self.rows(sql)[0]

    def total(self, sql: str) -> int:
        return _count(self.row(f"SELECT COUNT(*) AS total {sql}")["total"])


def _count(value) -> int:
    return int(value or 0)


# -- summary ---------------------------------------------------------------------------------

def component_counts(scope: Scope) -> dict:
    selects = ["COUNT(*) AS total"] + [
        f"COUNT(*) FILTER (WHERE k.status = '{status}') AS \"{name}\""
        for name, status in COMPONENT_STATUSES.items()]
    if scope.near_hours is not None:
        selects.append(f'COUNT(*) FILTER (WHERE {NEAR_EXPIRY}) AS "nearExpiry"')
    return scope.row(f"SELECT {', '.join(selects)} FROM blood_bank_components k"
                     f" WHERE {scope.where('k', banked=True)}")


def wastage_summary(scope: Scope) -> dict:
    return scope.row(
        'SELECT COUNT(*) AS count, COALESCE(SUM(w."volumeMl"), 0) AS "volumeMl"'
        f" FROM blood_bank_wastage w WHERE {scope.where('w', banked=True)}"
        " AND w.status <> 'REJECTED'")


def today_on_component(scope: Scope, table: str, alias: str, column: str) -> int:
    return scope.total(
        f"FROM {table} {alias} JOIN blood_bank_components k"
        f' ON k.id = {alias}."componentId" AND k."deletedAt" IS NULL'
        f" WHERE {scope.where(alias)}{scope.component_bank()}"
        f' AND {alias}."{column}" >= {START_OF_DAY}')


def units_total(scope: Scope) -> int:
    return scope.total(f"FROM blood_bank_units u WHERE {scope.where('u', banked=True)}")


def pending_requests_total(scope: Scope) -> int:
    return scope.total(
        f"FROM blood_bank_requests r WHERE {scope.where('r', banked=True)}"
        " AND r.status IN :pendingStatuses")


def collections_today(scope: Scope) -> int:
    return scope.total(
        f"FROM blood_bank_collections c WHERE {scope.where('c', banked=True)}"
        f" AND c.status = 'COMPLETED' AND c.\"collectedAt\" >= {START_OF_DAY}")


def active_donors(scope: Scope) -> int:
    return scope.total(
        f"FROM blood_bank_donors d WHERE {scope.where('d')} AND d.status = 'ACTIVE'")


# -- blood groups ----------------------------------------------------------------------------

def stock_by_group(scope: Scope) -> dict:
    near = (f', COUNT(*) FILTER (WHERE {NEAR_EXPIRY}) AS "nearExpiry"'
            if scope.near_hours is not None else "")
    return {r["bloodGroup"]: r for r in scope.rows(
        "SELECT k.\"bloodGroup\", COUNT(*) FILTER (WHERE k.status = 'AVAILABLE') AS available,"
        f" COUNT(*) FILTER (WHERE k.status = 'RESERVED') AS reserved{near}"
        f" FROM blood_bank_components k WHERE {scope.where('k', banked=True)}"
        ' GROUP BY k."bloodGroup"')}


def pending_by_group(scope: Scope) -> dict:
    return {r["bloodGroup"]: r["pending"] for r in scope.rows(
        'SELECT r."bloodGroup", COUNT(*) AS pending FROM blood_bank_requests r'
        f" WHERE {scope.where('r', banked=True)} AND r.status IN :pendingStatuses"
        ' GROUP BY r."bloodGroup"')}


# -- alerts ----------------------------------------------------------------------------------

def near_expiry_total(scope: Scope) -> int:
    return scope.total(
        f"FROM blood_bank_components k WHERE {scope.where('k', banked=True)} AND {NEAR_EXPIRY}")


def near_expiry_items(scope: Scope) -> list[dict]:
    return scope.rows(
        'SELECT k.id, k."componentNumber", u."unitNumber", k."componentCode",'
        ' k."bloodGroup", k.status, k."expiresAt" FROM blood_bank_components k'
        ' JOIN blood_bank_units u ON u.id = k."unitId" AND u."deletedAt" IS NULL'
        f" WHERE {scope.where('k', banked=True)} AND {NEAR_EXPIRY}"
        f' ORDER BY k."expiresAt" ASC LIMIT {NEAR_EXPIRY_LIST_SIZE}')


def expired_and_pending_disposal(scope: Scope) -> dict:
    return scope.row(
        "SELECT COUNT(*) FILTER (WHERE k.status = 'EXPIRED') AS expired,"
        " COUNT(*) FILTER (WHERE k.status = 'DISPOSAL_PENDING') AS \"disposalPending\""
        f" FROM blood_bank_components k WHERE {scope.where('k', banked=True)}")


# -- donors ----------------------------------------------------------------------------------

def donor_figures(scope: Scope) -> dict:
    selects = ", ".join(f'COUNT(*) FILTER (WHERE {c}) AS "{n}"' for n, c in DONOR_FILTERS.items())
    return scope.row(
        f'SELECT COUNT(*) AS total, {selects}, COALESCE(SUM(d."totalDonations"), 0)'
        f' AS "totalDonations" FROM blood_bank_donors d WHERE {scope.where("d")}')


def donor_group_distribution(scope: Scope) -> list[dict]:
    return scope.rows(
        'SELECT d."bloodGroup" AS label, COUNT(*) AS count FROM blood_bank_donors d'
        f' WHERE {scope.where("d")} GROUP BY d."bloodGroup"')


def _completed(scope: Scope) -> str:
    return (f"FROM blood_bank_collections c WHERE {scope.where('c', banked=True)}"
            " AND c.status = 'COMPLETED'")


def donation_counts(scope: Scope) -> dict:
    return scope.row(
        f'SELECT COUNT(*) FILTER (WHERE c."collectedAt" >= {START_OF_DAY}) AS today,'
        f' COUNT(*) FILTER (WHERE c."collectedAt" >= {START_OF_MONTH}) AS "thisMonth"'
        f" {_completed(scope)}")


def donation_trend(scope: Scope) -> list[dict]:
    month = "to_char(c.\"collectedAt\", 'YYYY-MM')"
    return scope.rows(
        f"SELECT {month} AS month, COUNT(*) AS count {_completed(scope)}"
        f' AND c."collectedAt" >= {TREND_START} GROUP BY {month}')


# -- expiry and disposal ---------------------------------------------------------------------

def _disposal(scope: Scope) -> str:
    return f"FROM blood_bank_disposals dp WHERE {scope.where('dp', banked=True)}"


def _wastage(scope: Scope) -> str:
    return (f"FROM blood_bank_wastage w WHERE {scope.where('w', banked=True)}"
            " AND w.status <> 'REJECTED'")


def _expiry(scope: Scope) -> str:
    return (f"FROM blood_bank_expiry_events e WHERE {scope.where('e', banked=True)}"
            " AND e.\"eventType\" = 'EXPIRED'")


def expiry_component_counts(scope: Scope, configured: bool) -> dict:
    near = f"COUNT(*) FILTER (WHERE {NEAR_EXPIRY})" if configured else "NULL"
    return scope.row(
        "SELECT COUNT(*) FILTER (WHERE k.status = 'EXPIRED' AND k.\"expiresAt\" >="
        f' {START_OF_DAY}) AS "expiredToday", COUNT(*) FILTER (WHERE k.status ='
        f" 'EXPIRED' AND k.\"expiresAt\" >= {START_OF_WEEK}) AS \"expiredThisWeek\","
        " COUNT(*) FILTER (WHERE k.status = 'DISPOSAL_PENDING') AS \"disposalPending\","
        f' {near} AS "nearExpiry" FROM blood_bank_components k'
        f" WHERE {scope.where('k', banked=True)}")


def disposal_counts(scope: Scope) -> dict:
    disposed = "dp.status = 'DISPOSED' AND dp.\"disposedAt\" >="
    return scope.row(
        "SELECT COUNT(*) FILTER (WHERE dp.status IN :awaiting) AS awaiting,"
        " COUNT(*) FILTER (WHERE dp.status = 'APPROVED') AS approved,"
        f' COUNT(*) FILTER (WHERE {disposed} {START_OF_DAY}) AS "disposedToday",'
        f' COUNT(*) FILTER (WHERE {disposed} {START_OF_MONTH}) AS "disposedThisMonth"'
        f" {_disposal(scope)}")


def wastage_this_month(scope: Scope) -> dict:
    return scope.row(
        'SELECT COUNT(*) AS count, COALESCE(SUM(w."volumeMl"), 0) AS "volumeMl"'
        f' {_wastage(scope)} AND w."wastedAt" >= {START_OF_MONTH}')


def _trend(scope: Scope, source: str, column: str, extra: str = "") -> list[dict]:
    month = f"to_char({column}, 'YYYY-MM')"
    return scope.rows(f"SELECT {month} AS month, COUNT(*) AS count{extra} {source}"
                      f" AND {column} >= {TREND_START} GROUP BY {month}")


def _distribution(scope: Scope, source: str, column: str, since: str) -> list[dict]:
    return scope.rows(
        f"SELECT {column} AS label, COUNT(*) AS count {source} AND {since} >="
        f" {TREND_START} GROUP BY {column} ORDER BY COUNT(*) DESC"
        f" LIMIT {DISTRIBUTION_LIMIT}")


def expiry_trend(scope: Scope) -> list[dict]:
    return _trend(scope, _expiry(scope), 'e."occurredAt"')


def disposal_trend(scope: Scope) -> list[dict]:
    return _trend(scope, f"{_disposal(scope)} AND dp.status = 'DISPOSED'", 'dp."disposedAt"')


def wastage_trend(scope: Scope) -> list[dict]:
    return _trend(scope, _wastage(scope), 'w."wastedAt"',
                  ', COALESCE(SUM(w."volumeMl"), 0) AS "volumeMl"')


def wastage_by_group(scope: Scope) -> list[dict]:
    return _distribution(scope, _wastage(scope), 'w."bloodGroup"', 'w."wastedAt"')


def wastage_by_component(scope: Scope) -> list[dict]:
    return _distribution(scope, _wastage(scope), 'w."componentCode"', 'w."wastedAt"')


def disposal_reasons(scope: Scope) -> list[dict]:
    return _distribution(scope, _disposal(scope), 'dp."reasonCode"', 'dp."requestedAt"')


# -- activity --------------------------------------------------------------------------------

def recent_collections(scope: Scope) -> list[dict]:
    return scope.rows(
        'SELECT c."collectionNumber" AS reference, u."unitNumber", c."bloodGroup",'
        ' c.status, c."collectedAt" AS "occurredAt" FROM blood_bank_collections c'
        ' LEFT JOIN blood_bank_units u ON u."collectionId" = c.id'
        ' AND u."tenantId" = c."tenantId" AND u."deletedAt" IS NULL'
        f" WHERE {scope.where('c', banked=True)}"
        f' ORDER BY c."collectedAt" DESC LIMIT {RECENT_ACTIVITY_SIZE}')


def recent_moved(scope: Scope, table: str, alias: str, number: str, column: str) -> list[dict]:
    return scope.rows(
        f'SELECT {alias}."{number}" AS reference, u."unitNumber", k."bloodGroup",'
        f' {alias}.status, {alias}."{column}" AS "occurredAt" FROM {table} {alias}'
        f' JOIN blood_bank_components k ON k.id = {alias}."componentId"'
        ' AND k."deletedAt" IS NULL LEFT JOIN blood_bank_units u'
        f' ON u.id = {alias}."unitId" AND u."deletedAt" IS NULL'
        f" WHERE {scope.where(alias)}{scope.component_bank()}"
        f' ORDER BY {alias}."{column}" DESC LIMIT {RECENT_ACTIVITY_SIZE}')


def recent_audit(scope: Scope) -> list[dict]:
    return scope.rows(
        'SELECT log.id, log.action, log."entityType", log."entityId", log."actorUserId",'
        ' log."createdAt" AS "at" FROM activity_logs log'
        f" WHERE {scope.where('log', deletable=False)}"
        f" AND log.\"entityType\" LIKE '{AUDIT_PREFIX}'"
        f' ORDER BY log."createdAt" DESC LIMIT {RECENT_ACTIVITY_SIZE}')
