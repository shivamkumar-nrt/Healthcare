"""All SQL for branches. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.branches.entity.branches_entity import FIELDS, PAGINATION, SCOPED, SELECT, TABLE


def find_all(conn: Connection, tenant_id: str, extra: str = "", **params) -> list:
    return conn.execute(
        text(f"SELECT {SELECT} FROM {TABLE} b WHERE {SCOPED}{extra}"),
        {"tenant": tenant_id, **params},
    ).mappings().all()


def paginate_all(conn: Connection, query: dict, tenant_id: str, allowed: list | None):
    """`allowed` is None for no restriction, else the branch ids the list is limited to."""
    where, params = [SCOPED], {"tenant": tenant_id}
    if allowed is not None:
        if allowed:
            where.append("b.id = ANY(CAST(:allowed AS uuid[]))")
            params["allowed"] = allowed
        else:
            where.append("1 = 0")
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=f"{TABLE} b", where=where, params=params,
    )


def count_patients(conn: Connection, tenant_id, name, branch_id, is_primary) -> int:
    return conn.execute(text(
        'SELECT COUNT(DISTINCT p.id)::int FROM patient_tenant_links l'
        ' JOIN patients p ON p.id = l."patientId" AND p."deletedAt" IS NULL'
        ' WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL AND ('
        ' lower(btrim(p.branch)) = lower(btrim(:name))'
        " OR (:is_primary AND NULLIF(btrim(p.branch), '') IS NULL)"
        ' OR EXISTS (SELECT 1 FROM appointments a WHERE a."tenantId" = :tenant'
        ' AND a."patientId" = p.id AND a."branchId" = :branch AND a."deletedAt" IS NULL))'),
        {"tenant": tenant_id, "name": name, "branch": branch_id, "is_primary": is_primary},
    ).scalar_one()


def count_profiles(conn: Connection, branch_id) -> int:
    return conn.execute(
        text('SELECT count(*) FROM user_profiles WHERE "branchId" = :id AND "deletedAt" IS NULL'),
        {"id": branch_id},
    ).scalar_one()


def count_assignments(conn: Connection, tenant_id, branch_id) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM user_branch_assignments WHERE "tenantId" = :tenant'
        ' AND "branchId" = :id AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "id": branch_id},
    ).scalar_one()


def plan_branches_limit(conn: Connection, plan_id):
    return conn.execute(
        text('SELECT "branchesLimit" FROM plans WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": plan_id},
    ).scalar()


def count_secondary_active(conn: Connection, tenant_id: str) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM branches WHERE "tenantId" = :tenant AND "isPrimary" = false'
        ' AND "isActive" = true AND "deletedAt" IS NULL'),
        {"tenant": tenant_id},
    ).scalar_one()


def count_all(conn: Connection, tenant_id: str) -> int:
    return conn.execute(
        text('SELECT count(*) FROM branches WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": tenant_id},
    ).scalar_one()


def tenant_admin_role(conn: Connection, user_id, tenant_id):
    return conn.execute(
        text(
            'SELECT r.name FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
            ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."userType" = \'TENANT\''
            ' AND u."isActive" = true AND u."deletedAt" IS NULL'
        ),
        {"user": user_id, "tenant": tenant_id},
    ).scalar()


def clear_primary(conn: Connection, tenant_id: str, exclude=None) -> None:
    conn.execute(
        text(
            'UPDATE branches SET "isPrimary" = false, "updatedAt" = now() WHERE "tenantId" = :tenant'
            ' AND "isPrimary" = true AND "deletedAt" IS NULL'
            ' AND id IS DISTINCT FROM CAST(:exclude AS uuid)'
        ),
        {"tenant": tenant_id, "exclude": exclude},
    )


def tenant_pharmacy_mode(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "pharmacyMode" FROM tenants WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": tenant_id},
    ).mappings().first()


def multiple_pharmacies_enabled(conn: Connection, tenant_id: str):
    return conn.execute(
        text(
            'SELECT "enableMultiplePharmacies" FROM pharmacy_pos_settings'
            ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1'
        ),
        {"tenant": tenant_id},
    ).scalar()


def branch_pharmacy_modes(conn: Connection, tenant_id: str) -> list:
    return list(conn.execute(
        text('SELECT "pharmacyMode" FROM branches WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"tenant": tenant_id},
    ).scalars())


def insert(conn: Connection, values: dict) -> str:
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    return str(conn.execute(
        text(f"INSERT INTO branches ({columns}) VALUES ({binds}) RETURNING id"), values
    ).scalar_one())


def update(conn: Connection, values: dict) -> None:
    assignments = ", ".join(f'"{key}" = :{key}' for key in FIELDS)
    conn.execute(
        text(f'UPDATE branches SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        values,
    )


def delete(conn: Connection, tenant_id: str, branch_id: str) -> None:
    conn.execute(
        text('DELETE FROM branches WHERE id = :id AND "tenantId" = :tenant'),
        {"id": branch_id, "tenant": tenant_id},
    )
