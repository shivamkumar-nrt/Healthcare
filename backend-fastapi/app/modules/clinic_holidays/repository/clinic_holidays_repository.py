"""All SQL for clinic holidays. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.clinic_holidays.entity.clinic_holidays_entity import (
    ACTIVE_BOOKING_STATUSES, APPOINTMENT_DATE, PAGINATION, SELECT, SOURCE,
)


def _covers(date_column: str) -> str:
    """Does the closure starting :start_date cover this date? Yearly repeats project forward."""
    start = (
        "(CAST(:start_date AS date) + make_interval(years => "
        f"EXTRACT(YEAR FROM {date_column}::date)::int"
        " - EXTRACT(YEAR FROM CAST(:start_date AS date))::int + shift.years))::date"
    )
    span = "(CAST(:end_date AS date) - CAST(:start_date AS date))"
    return (
        "(CASE WHEN CAST(:repeats AS boolean) THEN EXISTS ("
        " SELECT 1 FROM (VALUES (-1), (0)) AS shift(years)"
        f" WHERE {start} >= CAST(:start_date AS date) AND {start} <= {date_column}::date"
        f" AND {start} + {span} >= {date_column}::date)"
        f" ELSE CAST(:start_date AS date) <= {date_column}::date"
        f" AND CAST(:end_date AS date) >= {date_column}::date END)"
    )


def find_one(conn: Connection, tenant_id, holiday_id: str):
    return conn.execute(
        text(f'SELECT {SELECT} FROM {SOURCE} WHERE h.id = :id AND h."tenantId" = :tenant'
             ' AND h."deletedAt" IS NULL'),
        {"id": holiday_id, "tenant": tenant_id},
    ).mappings().first()


def count_affected(conn: Connection, tenant_id, start, end, repeats, branches: list) -> int:
    sql = (
        'SELECT count(*) FROM appointments a WHERE a."tenantId" = :tenant'
        f' AND {_covers(APPOINTMENT_DATE)}'
        ' AND a.status::text = ANY(:statuses) AND a."deletedAt" IS NULL'
    )
    params = {"tenant": tenant_id, "start_date": start, "end_date": end,
              "repeats": repeats, "statuses": list(ACTIVE_BOOKING_STATUSES)}
    params["branches"] = branches
    return conn.execute(
        text(sql + ' AND a."branchId" = ANY(CAST(:branches AS uuid[]))'), params
    ).scalar_one()


def paginate_all(conn: Connection, query: dict, where: list, tenant_id, branches):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=SOURCE, where=where,
        params={"tenant": tenant_id, "branches": branches},
    )


def insert(conn: Connection, values: dict):
    return conn.execute(
        text(
            'INSERT INTO clinic_holidays ("tenantId", "branchId", name, "startDate", "endDate",'
            ' "holidayType", "repeatsAnnually", description, "isActive", "createdById")'
            " VALUES (:tenant, :branchId, :name, :startDate, :endDate, :holidayType,"
            " :repeats, :description, :active, :user) RETURNING id"
        ),
        values,
    ).scalar_one()


def update(conn: Connection, values: dict) -> None:
    conn.execute(
        text(
            'UPDATE clinic_holidays SET "branchId" = :branchId, name = :name,'
            ' "startDate" = :startDate, "endDate" = :endDate, "holidayType" = :holidayType,'
            ' "repeatsAnnually" = :repeatsAnnually, description = :description,'
            ' "isActive" = :isActive, "updatedAt" = now()'
            ' WHERE id = :id AND "tenantId" = :tenant'
        ),
        values,
    )


def soft_delete(conn: Connection, tenant_id, holiday_id: str) -> None:
    conn.execute(
        text('UPDATE clinic_holidays SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": holiday_id, "tenant": tenant_id},
    )
