"""All SQL for the report builder. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text

from app.core.pharmacy_common import fetch_one, insert
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_report_builder.entity.pharmacy_report_builder_entity import (
    DEFINITIONS, RUNS, RUNS_TABLE, SCHEDULE_SOURCE, SCHEDULES, STATEMENT_TIMEOUT_SQL,
)


def build_query(compiled: dict) -> str:
    """The one SELECT; every string in it comes from the registry or is a generated alias."""
    dataset = compiled["dataset"]
    table, alias = dataset["root"]
    joins = "".join(f' {"INNER" if j["kind"] == "inner" else "LEFT"} JOIN "{j["table"]}"'
                    f' "{j["alias"]}" ON {j["on"]}' for j in dataset["joins"])
    selects = ", ".join(f'{expr} AS "{name}"' for expr, name in compiled["selects"])
    sql = f'SELECT {selects} FROM "{table}" "{alias}"{joins} WHERE ' \
          + " AND ".join(compiled["where"])
    if compiled["groupBy"]:
        sql += " GROUP BY " + ", ".join(compiled["groupBy"])
    sql += " ORDER BY " + ", ".join(f'"{o["alias"]}" {o["dir"]}' for o in compiled["orderBy"])
    return f"{sql} LIMIT {int(compiled['fetchLimit'])}"


def run_report(conn, compiled: dict) -> list:
    """Read-only, under a fixed statement timeout; the caller owns the transaction."""
    conn.execute(text("SET TRANSACTION READ ONLY"))
    conn.execute(text(STATEMENT_TIMEOUT_SQL))
    result = conn.execute(text(build_query(compiled)), compiled["params"])
    return [dict(row) for row in result.mappings()]


# --- saved definitions -------------------------------------------------------------------

def find_visible_definition(conn, tenant_id: str, row_id: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_report_definitions WHERE id = :id'
                           ' AND "tenantId" = :tenant AND "deletedAt" IS NULL',
                     id=row_id, tenant=tenant_id)


def paginate_definitions(conn, query: dict, tenant_id: str, user_id: str):
    return paginate(
        conn, query, DEFINITIONS, select="d.*",
        source="pharmacy_report_definitions d",
        where=['d."tenantId" = :tenant', 'd."deletedAt" IS NULL',
               '(d."ownerUserId" = :user OR d.visibility = :shared)'],
        params={"tenant": tenant_id, "user": user_id, "shared": "shared"})


def insert_definition(conn, values: dict) -> dict:
    return insert(conn, "pharmacy_report_definitions", values)


def update_definition(conn, definition_id, tenant_id: str, changed: dict) -> dict:
    sets = [f'"{k}" = :p{i}' for i, k in enumerate(changed)] + ['"updatedAt" = now()']
    params = {f"p{i}": json.dumps(v) if isinstance(v, dict) else v
              for i, v in enumerate(changed.values())}
    return dict(conn.execute(
        text(f'UPDATE pharmacy_report_definitions SET {", ".join(sets)} WHERE id = :id'
             ' AND "tenantId" = :tenant RETURNING *'),
        {**params, "id": definition_id, "tenant": tenant_id}).mappings().one())


def delete_definition(conn, tenant_id: str, definition_id) -> None:
    # Its schedules go with it, as TypeORM's softDelete does: no live-row filter.
    conn.execute(text('UPDATE pharmacy_report_schedules SET "deletedAt" = now(),'
                      ' "updatedAt" = now() WHERE "tenantId" = :tenant'
                      ' AND "reportDefinitionId" = :id'),
                 {"tenant": tenant_id, "id": definition_id})
    conn.execute(text('UPDATE pharmacy_report_definitions SET "deletedAt" = now(),'
                      ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
                 {"tenant": tenant_id, "id": definition_id})


# --- schedules ---------------------------------------------------------------------------

def find_manageable_schedule(conn, tenant_id: str, row_id: str):
    return fetch_one(
        conn, 'SELECT s.*, d.name AS "reportName", d.id AS "definitionId",'
              ' d.spec AS "definitionSpec", d.visibility AS "definitionVisibility",'
              ' d."ownerUserId" AS "definitionOwner" FROM pharmacy_report_schedules s'
              ' LEFT JOIN pharmacy_report_definitions d ON d.id = s."reportDefinitionId"'
              ' AND d."deletedAt" IS NULL WHERE s.id = :id AND s."tenantId" = :tenant'
              ' AND s."deletedAt" IS NULL', id=row_id, tenant=tenant_id)


def paginate_schedules(conn, query: dict, where: list, params: dict):
    return paginate(
        conn, query, SCHEDULES, select='s.*, d.name AS "reportName"',
        source=SCHEDULE_SOURCE, where=where, params=params)


def insert_schedule(conn, values: dict) -> dict:
    return insert(conn, "pharmacy_report_schedules", values)


def update_schedule(conn, schedule_id, tenant_id: str, changed: dict) -> dict:
    sets = [f'"{k}" = :p{i}' for i, k in enumerate(changed)] + ['"updatedAt" = now()']
    params = {f"p{i}": json.dumps(v) if k == "recipients" else v
              for i, (k, v) in enumerate(changed.items())}
    return dict(conn.execute(
        text(f'UPDATE pharmacy_report_schedules SET {", ".join(sets)} WHERE id = :id'
             ' AND "tenantId" = :tenant RETURNING *'),
        {**params, "id": schedule_id, "tenant": tenant_id}).mappings().one())


def delete_schedule(conn, tenant_id: str, schedule_id) -> None:
    conn.execute(text('UPDATE pharmacy_report_schedules SET "deletedAt" = now(),'
                      ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": schedule_id, "tenant": tenant_id})


def mark_schedule_ran(conn, schedule_id: str, tenant_id: str, started) -> None:
    conn.execute(text('UPDATE pharmacy_report_schedules SET "lastRunAt" = :at,'
                      ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
                 {"at": started, "id": schedule_id, "tenant": tenant_id})


# --- runs --------------------------------------------------------------------------------

def paginate_runs(conn, query: dict, tenant_id: str, schedule_id: str):
    return paginate(
        conn, query, RUNS, select="r.*", source="pharmacy_report_runs r",
        where=['r."tenantId" = :tenant', 'r."deletedAt" IS NULL', 'r."scheduleId" = :schedule'],
        params={"tenant": tenant_id, "schedule": schedule_id})


def insert_run(conn, values: dict) -> dict:
    return insert(conn, RUNS_TABLE, values)


def find_owner(conn, user_id: str, tenant_id: str):
    return fetch_one(conn, 'SELECT u.id, u."isActive", u."userType"::text AS "userType",'
                           ' r.name AS "role" FROM users u LEFT JOIN roles r ON r.id ='
                           ' u."roleId" AND r."deletedAt" IS NULL WHERE u.id = :id'
                           ' AND u."tenantId" = :tenant AND u."deletedAt" IS NULL',
                     id=user_id, tenant=tenant_id)
