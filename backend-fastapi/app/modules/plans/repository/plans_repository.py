"""All SQL for plans. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.plans.entity.plans_entity import PAGINATION


def paginate_ids(conn: Connection, query: dict):
    return paginate(
        conn, query, PAGINATION, select="p.id", source="plans p",
        where=['p."deletedAt" IS NULL'], params={})


def features_of(conn: Connection, plan_id) -> list[dict]:
    return [dict(r) for r in conn.execute(text(
        'SELECT f.* FROM plan_features pf JOIN features f ON f.id = pf."featureId"'
        ' WHERE pf."planId" = :p AND f."deletedAt" IS NULL'), {"p": plan_id}).mappings()]


def find_row(conn: Connection, plan_id):
    return conn.execute(text('SELECT * FROM plans WHERE id = :id AND "deletedAt" IS NULL'),
                        {"id": plan_id}).mappings().first()


def stats(conn: Connection, ids: list) -> dict:
    return {str(r[0]): {"totalSubscriptions": r[1], "totalRevenue": f"{r[2]:.2f}"}
            for r in conn.execute(text(
                'SELECT "planId", count(id), COALESCE(SUM(CASE WHEN "paymentStatus" = \'paid\''
                ' THEN "subtotalAmount" ELSE 0 END), 0) FROM subscriptions WHERE "planId" ='
                ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL GROUP BY "planId"'),
                {"ids": ids})}


def tenant_names(conn: Connection, wanted: list) -> dict:
    return {str(r[0]): r[1] for r in conn.execute(text(
        "SELECT id, name FROM tenants WHERE id = ANY(CAST(:ids AS uuid[]))"
        " AND lower(type) <> 'admin'"), {"ids": wanted})}


def public_plan_rows(conn: Connection) -> list:
    # The limit falls on joined rows, as TypeORM's .limit() does here.
    return conn.execute(text(
        'SELECT p.id AS plan_id, f.id AS feature_id FROM plans p'
        ' LEFT JOIN plan_features pf ON pf."planId" = p.id'
        ' LEFT JOIN features f ON f.id = pf."featureId" AND f."deletedAt" IS NULL'
        ' WHERE p."isActive" AND p."tenantId" IS NULL AND p."deletedAt" IS NULL'
        ' ORDER BY CAST(p."basePrice" AS numeric) ASC LIMIT 100')).all()


def name_owner(conn: Connection, name: str):
    return conn.execute(text("SELECT id FROM plans WHERE name = :n LIMIT 1"),
                        {"n": name.strip()}).scalar()


def existing_features(conn: Connection, wanted: list) -> list:
    return conn.execute(text(
        'SELECT id FROM features WHERE id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"ids": wanted}).all()


def assignable_tenant(conn: Connection, tenant_id):
    return conn.execute(text(
        "SELECT id FROM tenants WHERE id = :id AND lower(type) <> 'admin'"
        ' AND "deletedAt" IS NULL'), {"id": tenant_id}).scalar()


def set_features(conn: Connection, plan_id: str, ids: list[str]) -> None:
    conn.execute(text('DELETE FROM plan_features WHERE "planId" = :p'
                      ' AND NOT "featureId" = ANY(CAST(:ids AS uuid[]))'), {"p": plan_id, "ids": ids})
    conn.execute(text(
        'INSERT INTO plan_features ("planId", "featureId") SELECT :p, id FROM features'
        ' WHERE id = ANY(CAST(:ids AS uuid[])) ON CONFLICT DO NOTHING'),
        {"p": plan_id, "ids": ids})


def insert(conn: Connection, values: dict) -> str:
    columns = ", ".join(f'"{k}"' for k in values)
    binds = ", ".join(f":{k}" for k in values)
    return str(conn.execute(
        text(f"INSERT INTO plans ({columns}) VALUES ({binds}) RETURNING id"), values).scalar_one())


def update(conn: Connection, changes: dict, plan_id: str) -> None:
    assignments = ", ".join(f'"{k}" = :{k}' for k in changes)
    conn.execute(text(f'UPDATE plans SET {assignments}'
                      " WHERE id = :_id"), {**changes, "_id": plan_id})


def soft_delete(conn: Connection, plan_id) -> None:
    conn.execute(text('UPDATE plans SET "deletedAt" = now(), "updatedAt" = now()'
                      " WHERE id = :id"), {"id": plan_id})


def store_snapshot(conn: Connection, subscription_id, snapshot: dict) -> None:
    conn.execute(text('UPDATE subscriptions SET "entitlementSnapshot" = CAST(:s AS jsonb)'
                      ' WHERE id = :id'),
                 {"s": json.dumps(snapshot), "id": subscription_id})


def freeze_unsnapshotted(conn: Connection, prior: dict) -> None:
    conn.execute(text('UPDATE subscriptions SET "entitlementSnapshot" = CAST(:s AS jsonb)'
                      ' WHERE "planId" = :p AND "entitlementSnapshot" IS NULL'),
                 {"s": json.dumps(prior), "p": prior["planId"]})


def running_subscriptions(conn: Connection, plan_id, now) -> list:
    return conn.execute(text(
        'SELECT id, "entitlementSnapshot" FROM subscriptions WHERE "planId" = :p'
        " AND status <> 'cancelled' AND \"endDate\" >= :now AND \"deletedAt\" IS NULL"),
        {"p": plan_id, "now": now}).all()


def live_subscriptions(conn: Connection, plan_id) -> list:
    return conn.execute(text(
        'SELECT id, "entitlementSnapshot" FROM subscriptions WHERE "planId" = :p'
        " AND status <> 'cancelled' AND \"deletedAt\" IS NULL"), {"p": plan_id}).all()
