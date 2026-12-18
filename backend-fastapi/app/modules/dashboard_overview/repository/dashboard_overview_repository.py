"""All SQL for the dashboard overview. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.dashboard_overview.entity.dashboard_overview_entity import CUSTOMER, JOINED, MRR, PLAN, RUNNING


def count_tenants(conn: Connection, bound: dict) -> int:
    return conn.execute(text(
        f'SELECT count(*) FROM tenants t WHERE {CUSTOMER} AND t."createdAt" < :end'),
        bound).scalar_one()


def count_tenant_users(conn: Connection, bound: dict) -> int:
    return conn.execute(text(
        """SELECT count(*) FROM users WHERE "deletedAt" IS NULL AND "createdAt" < :end"""
        """ AND "userType" = 'TENANT'"""), bound).scalar_one()


def summary(conn: Connection, bounds: dict):
    return conn.execute(text(
        f"SELECT count(s.id) AS subscriptions, {MRR} AS revenue {JOINED} WHERE {RUNNING}"),
        bounds).one()


def plan_distribution(conn: Connection, bounds: dict):
    return conn.execute(text(
        f"SELECT p.name, count(s.id) AS value, max(p.color) AS color {JOINED} JOIN {PLAN}"
        f" WHERE {RUNNING} GROUP BY p.name ORDER BY value DESC"), bounds)


def top_tenant_rows(conn: Connection, bounds: dict):
    return conn.execute(text(
        'SELECT t.id, t.name, t.status::text AS status, p.name AS plan,'
        f" {MRR} AS mrr {JOINED} LEFT JOIN {PLAN} WHERE {RUNNING}"
        " GROUP BY t.id, t.name, t.status, p.name"), bounds)


def tenant_user_counts(conn: Connection, ids: list) -> dict:
    return dict(conn.execute(text(
        """SELECT "tenantId", count(*) FROM users WHERE "deletedAt" IS NULL"""
        """ AND "userType" = 'TENANT' AND "tenantId" = ANY(:ids) GROUP BY "tenantId\""""),
        {"ids": ids}).tuples().all())


def recent_activity_rows(conn: Connection):
    return conn.execute(text(
        'SELECT t.name AS tenant, p.name AS plan, s.status::text AS status,'
        ' s."paymentStatus"::text AS "paymentStatus", s."totalAmount", s."durationMonths",'
        ' s.currency, s."nextBillingDate", s."createdAt", s."updatedAt"'
        f' {JOINED} LEFT JOIN {PLAN} WHERE s."deletedAt" IS NULL AND {CUSTOMER}'
        ' ORDER BY s."updatedAt" DESC LIMIT 5'))
