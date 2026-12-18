"""All SQL for medical masters. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.medical_masters.entity.medical_masters_entity import (DIAGNOSIS_PAGINATION, LIVE, NAMED_COLUMNS,
                                                OWN_DIAGNOSIS, VIEW_SELECT, VISIBLE)


# ── Diagnoses ────────────────────────────────────────────────────────────────

def paginate_diagnoses(conn, query: dict, tenant_id: str):
    return paginate(
        conn, query, DIAGNOSIS_PAGINATION, select=VIEW_SELECT,
        source="medical_diagnosis_catalog d", where=list(VISIBLE),
        params={"tenant": tenant_id},
    )


def find_diagnosis_view(conn, tenant_id: str, diagnosis_id: str):
    return conn.execute(
        text(f"SELECT {VIEW_SELECT} FROM medical_diagnosis_catalog d"
             f" WHERE d.id = :id AND {VISIBLE[0]} LIMIT 1"),
        {"id": diagnosis_id, "tenant": tenant_id},
    ).mappings().first()


def lookup_diagnoses(conn, tenant_id: str, search: str, limit: int) -> list:
    where = [*VISIBLE, 'd."isActive" = true']
    if search:
        where.append("(LOWER(d.code) LIKE :search OR LOWER(d.description) LIKE :search)")
    return conn.execute(
        text(f"SELECT {VIEW_SELECT} FROM medical_diagnosis_catalog d WHERE "
             + " AND ".join(where)
             + " ORDER BY CASE WHEN d.source = 'system' THEN 0 ELSE 1 END ASC,"
               " d.description ASC LIMIT :limit"),
        {"tenant": tenant_id, "search": f"%{search}%", "limit": limit * 3},
    ).mappings().all()


def tenant_codes(conn, tenant_id) -> list:
    return list(conn.execute(
        text(f'SELECT code FROM tenant_diagnosis_master WHERE "tenantId" = :tenant AND {LIVE}'),
        {"tenant": tenant_id},
    ).scalars())


def system_diagnoses(conn) -> list:
    return conn.execute(
        text("SELECT id, code, description FROM system_diagnosis_master"
             f' WHERE "isActive" = true AND {LIVE} ORDER BY description ASC')
    ).mappings().all()


def system_diagnoses_by_ids(conn, ids: list) -> list:
    return conn.execute(
        text("SELECT code, description FROM system_diagnosis_master"
             " WHERE id = ANY(CAST(:ids AS uuid[]))"
             f' AND "isActive" = true AND {LIVE} ORDER BY description ASC'),
        {"ids": ids},
    ).mappings().all()


def import_default_diagnosis(conn, tenant_id: str, code: str, description: str):
    return conn.execute(
        text('INSERT INTO tenant_diagnosis_master ("tenantId", code, description,'
             ' "isActive") VALUES (:tenant, :code, :description, true)'
             f" RETURNING {OWN_DIAGNOSIS}"),
        {"tenant": tenant_id, "code": code, "description": description},
    ).mappings().one()


def find_own_diagnosis(conn, tenant_id: str, diagnosis_id: str):
    return conn.execute(
        text(f"SELECT {OWN_DIAGNOSIS} FROM tenant_diagnosis_master"
             f' WHERE id = :id AND "tenantId" = :tenant AND {LIVE}'),
        {"id": diagnosis_id, "tenant": tenant_id},
    ).mappings().first()


def system_code_exists(conn, code: str) -> bool:
    return bool(conn.execute(
        text(f"SELECT 1 FROM system_diagnosis_master WHERE code = :code AND {LIVE} LIMIT 1"),
        {"code": code},
    ).first())


def tenant_code_id(conn, tenant_id: str, code: str):
    return conn.execute(
        text("SELECT id FROM tenant_diagnosis_master"
             f' WHERE "tenantId" = :tenant AND code = :code AND {LIVE} LIMIT 1'),
        {"tenant": tenant_id, "code": code},
    ).scalar()


def insert_own_diagnosis(conn, tenant_id: str, code: str, description: str, active: bool):
    return conn.execute(
        text('INSERT INTO tenant_diagnosis_master ("tenantId", code, description, "isActive")'
             " VALUES (:tenant, :code, :description, :active)"
             f" RETURNING {OWN_DIAGNOSIS}"),
        {"tenant": tenant_id, "code": code, "description": description, "active": active},
    ).mappings().one()


def save(conn, table: str, row, values: dict, returning: str):
    """TypeORM save: an unchanged row is not written, so `updatedAt` stays."""
    changed = {k: v for k, v in values.items() if row[k] != v}
    if not changed:
        return row
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    return conn.execute(
        text(f'UPDATE {table} SET {sets}, "updatedAt" = now() WHERE id = :_id'
             f" RETURNING {returning}"),
        {**changed, "_id": row["id"]},
    ).mappings().one()


def delete_own_diagnosis(conn, diagnosis_id: str, tenant_id: str) -> None:
    conn.execute(
        text('DELETE FROM tenant_diagnosis_master WHERE id = :id AND "tenantId" = :tenant'),
        {"id": diagnosis_id, "tenant": tenant_id},
    )


# ── Named masters ────────────────────────────────────────────────────────────
# `table` is always built from a key of NAMED, so the table names below are fixed text.

def find_named(conn, table: str, entry_id: str, tenant_id: str | None = None):
    scope = ' AND "tenantId" = :tenant' if tenant_id else ""
    return conn.execute(
        text(f"SELECT {NAMED_COLUMNS} FROM {table} WHERE id = :id{scope} AND {LIVE}"),
        {"id": entry_id, "tenant": tenant_id},
    ).mappings().first()


def list_named(conn, system: str, own: str, tenant_id: str) -> list:
    rows = list(conn.execute(
        text(f"SELECT {NAMED_COLUMNS} FROM {system} WHERE {LIVE}")).mappings())
    rows += conn.execute(
        text(f'SELECT {NAMED_COLUMNS} FROM {own} WHERE "tenantId" = :tenant AND {LIVE}'),
        {"tenant": tenant_id},
    ).mappings()
    return rows


def find_by_name(conn, table: str, name: str, tenant_id: str | None = None):
    scope = ' AND "tenantId" = :tenant' if tenant_id else ""
    return conn.execute(
        text(f"SELECT id FROM {table} WHERE LOWER(name) = :name{scope} AND {LIVE} LIMIT 1"),
        {"name": name.strip().lower(), "tenant": tenant_id},
    ).scalar()


def insert_named(conn, table, tenant_id, name, description, active):
    return conn.execute(
        text(f'INSERT INTO {table} ("tenantId", name, description, "isActive")'
             f" VALUES (:tenant, :name, :description, :active) RETURNING {NAMED_COLUMNS}"),
        {"tenant": tenant_id, "name": name, "description": description, "active": active},
    ).mappings().one()


def delete_named(conn, table: str, entry_id: str, tenant_id: str) -> None:
    conn.execute(text(f'DELETE FROM {table} WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": entry_id, "tenant": tenant_id})
