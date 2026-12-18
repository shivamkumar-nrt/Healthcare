"""All SQL for tenants. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.tenants.entity.tenants_entity import LISTED, PAGINATION


def one(conn: Connection, sql: str, **params) -> dict | None:
    row = conn.execute(text(sql), params).mappings().first()
    return dict(row) if row else None


def find_tenant(conn: Connection, tenant_id, with_deleted: bool = False) -> dict | None:
    alive = "" if with_deleted else ' AND "deletedAt" IS NULL'
    found = one(conn, f"SELECT * FROM tenants WHERE id = :id{alive}", id=tenant_id)
    if not found:
        return None
    found["profile"] = one(conn, f'SELECT * FROM tenant_profiles WHERE "tenantId" = :id{alive}',
                           id=tenant_id)
    found["plan"] = one(conn, f"SELECT * FROM plans WHERE id = :id{alive}",
                        id=found["planId"]) if found["planId"] else None
    return found


def find_admin(conn: Connection, tenant_id) -> dict | None:
    return one(
        conn,
        'SELECT u.id, u.email, u."roleId", p.id AS "profileId", p."firstName", p."lastName",'
        ' p."phoneNumber" FROM users u LEFT JOIN user_profiles p ON p."userId" = u.id'
        ' AND p."deletedAt" IS NULL WHERE u."tenantId" = :t AND u."userType" = \'TENANT\''
        ' AND u."deletedAt" IS NULL ORDER BY u."createdAt" LIMIT 1', t=tenant_id)


def user_counts(conn: Connection, ids: list) -> list:
    """(tenantId, count) pairs."""
    return list(conn.execute(text(
        'SELECT "tenantId", count(id) FROM users WHERE "tenantId" = ANY(CAST(:ids AS uuid[]))'
        ' AND "userType" = \'TENANT\' AND "deletedAt" IS NULL GROUP BY "tenantId"'),
        {"ids": ids}))


def last_active(conn: Connection, ids: list) -> list:
    """(tenantId, last activity) pairs."""
    return list(conn.execute(text(
        'SELECT u."tenantId", GREATEST(MAX(u."lastLoginAt"), MAX(s."lastSeenAt")) FROM users u'
        ' LEFT JOIN user_sessions s ON s."userId" = u.id'
        ' WHERE u."tenantId" = ANY(CAST(:ids AS uuid[])) AND u."userType" = \'TENANT\''
        ' AND u."deletedAt" IS NULL GROUP BY u."tenantId"'), {"ids": ids}))


def slug_exists(conn: Connection, slug: str) -> bool:
    return bool(one(conn, "SELECT id FROM tenants WHERE slug = :s", s=slug))


def list_options(conn: Connection, params: dict, extra: str) -> list:
    return conn.execute(text(
        "SELECT t.id, t.name, t.slug, t.type, t.status FROM tenants t"
        f" WHERE t.status = 'active' AND {LISTED} AND t.\"deletedAt\" IS NULL{extra}"
        " ORDER BY t.name LIMIT 50"), params).mappings().all()


def paginate_tenants(conn: Connection, query: dict, deleted_only: bool):
    alive = "" if deleted_only else ' AND p."deletedAt" IS NULL'
    return paginate(
        conn, query, PAGINATION, select="t.id",
        source=f'tenants t LEFT JOIN tenant_profiles p ON p."tenantId" = t.id{alive}',
        where=[LISTED, 't."deletedAt" IS NOT NULL' if deleted_only else 't."deletedAt" IS NULL'],
        params={},
    )


def find_slug_owner(conn: Connection, slug: str, exclude=None) -> dict | None:
    if exclude:
        return one(conn, 'SELECT "deletedAt" FROM tenants WHERE lower(slug) = lower(:s)'
                         " AND id <> :x LIMIT 1", s=slug, x=exclude)
    return one(conn, 'SELECT "deletedAt" FROM tenants WHERE slug = :s', s=slug)


EMAIL_BASE = ('SELECT 1 FROM users WHERE email = :e AND "deletedAt" IS NULL'
              " AND id IS DISTINCT FROM CAST(:x AS uuid)")


def admin_email_taken(conn: Connection, params: dict) -> bool:
    return bool(conn.execute(text(EMAIL_BASE + " AND \"userType\" = 'ADMIN' LIMIT 1"), params).first())


def host_tenant_id(conn: Connection, params: dict):
    return conn.execute(text('SELECT "hostTenantId" FROM tenants WHERE id = :t'), params).scalar()


def hosted_tenant_ids(conn: Connection, root: str) -> list:
    return list(conn.execute(
        text('SELECT id FROM tenants WHERE "hostTenantId" = :r'), {"r": root}).scalars())


def tenant_email_taken(conn: Connection, params: dict, group: list) -> bool:
    return bool(conn.execute(
        text(EMAIL_BASE + " AND \"userType\" = 'TENANT' AND \"tenantId\" = ANY(CAST(:g AS uuid[]))"
                    " LIMIT 1"),
        {**params, "g": group}).first())


def find_plan(conn: Connection, plan_id) -> dict | None:
    return one(conn, 'SELECT * FROM plans WHERE id = :id AND "deletedAt" IS NULL', id=plan_id)


def find_plan_brief(conn: Connection, plan_id) -> dict | None:
    return one(conn, 'SELECT id, name FROM plans WHERE id = :id AND "deletedAt" IS NULL',
               id=plan_id)


def plan_feature_slugs(conn: Connection, plan_id) -> list:
    return list(conn.execute(text(
        'SELECT f.slug FROM plan_features pf JOIN features f ON f.id = pf."featureId"'
        ' WHERE pf."planId" = :p AND f."deletedAt" IS NULL AND f."isActive" IS NOT FALSE'),
        {"p": plan_id}).scalars())


def tenant_user_ids(conn: Connection, tenant_id) -> list:
    return conn.execute(text(
        'SELECT id FROM users WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": tenant_id}).scalars().all()


def revoke_sessions(conn: Connection, by, reason: str, user_id) -> int:
    return conn.execute(text(
        'UPDATE user_sessions SET "revokedAt" = now(), "revokedByUserId" = :by,'
        ' "revokeReason" = :reason, "updatedAt" = now()'
        ' WHERE "userId" = :u AND "revokedAt" IS NULL'),
        {"by": by, "reason": reason, "u": user_id}).rowcount


def insert(conn: Connection, table: str, values: dict) -> str:
    columns = ", ".join(f'"{k}"' for k in values)
    binds = ", ".join(f":{k}" for k in values)
    return str(conn.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({binds}) RETURNING id"),
                            values).scalar_one())


def upsert_diagnosis(conn: Connection, code, description) -> None:
    conn.execute(text(
        'INSERT INTO system_diagnosis_master (code, description, "isActive")'
        " VALUES (:c, :d, true) ON CONFLICT (code, description) DO UPDATE SET"
        ' "isActive" = true, "updatedAt" = now()'), {"c": code, "d": description})


def find_master(conn: Connection, table: str, name: str) -> dict | None:
    return one(conn, f"SELECT id FROM {table} WHERE lower(name) = :n"
                     ' AND "deletedAt" IS NULL LIMIT 1', n=name)


def refresh_master(conn: Connection, table: str, description, master_id) -> None:
    conn.execute(text(
        f'UPDATE {table} SET description = :d, "isActive" = true'
        ' WHERE id = :id AND (description IS DISTINCT FROM :d OR NOT "isActive")'),
        {"d": description, "id": master_id})


def tenant_permissions(conn: Connection) -> dict:
    return {slug: str(pid) for slug, pid in conn.execute(text(
        'SELECT slug, id FROM permissions WHERE "user"::text = \'tenant\' AND "deletedAt" IS NULL'))}


def grant_permissions(conn: Connection, rows: list) -> None:
    conn.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                      " VALUES (:r, :p)"), rows)


def save(conn: Connection, table: str, row_id, old: dict, new: dict) -> None:
    """TypeORM save: only changed columns are written. updatedAt keeps its value, as in
    NestJS, where the timestamp transformer writes the loaded one back."""
    changed = {k: v for k, v in new.items() if str(old.get(k)) != str(v)}
    if changed:
        sets = ", ".join(f'"{k}" = :{k}' for k in changed)
        conn.execute(text(f'UPDATE {table} SET {sets} WHERE id = :_id'),
                     {**changed, "_id": row_id})


def active_subscription(conn: Connection, tenant_id) -> dict | None:
    return one(conn, 'SELECT id, "planId", "entitlementSnapshot" FROM subscriptions'
                     ' WHERE "tenantId" = :t AND status = \'active\' AND "deletedAt" IS NULL'
                     ' ORDER BY "createdAt" DESC LIMIT 1', t=tenant_id)


def change_subscription_plan(conn: Connection, sub_id, plan_id, snapshot_json) -> None:
    conn.execute(text(
        'UPDATE subscriptions SET "planId" = :p, "entitlementSnapshot" = CAST(:s AS jsonb)'
        ' WHERE id = :id'),
        {"p": plan_id, "s": snapshot_json, "id": sub_id})


def soft_delete_tenant(conn: Connection, tenant_id) -> None:
    conn.execute(text("UPDATE tenants SET status = 'inactive', \"deletedAt\" = now(),"
                      ' "updatedAt" = now() WHERE id = :id'), {"id": tenant_id})


def soft_delete_profile(conn: Connection, profile_id) -> None:
    conn.execute(text('UPDATE tenant_profiles SET "deletedAt" = now(), "updatedAt" = now()'
                      " WHERE id = :id"), {"id": profile_id})
