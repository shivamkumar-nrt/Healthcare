"""All SQL for biomedical masters. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.core import biomedical as bme
from app.core.ipd_second import save
from app.modules.biomedical_masters.entity.biomedical_masters_entity import (
    CATEGORY_COLUMNS, CATEGORY_TABLE, VENDOR_COLUMNS, VENDOR_TABLE)


def list_categories(conn, tenant_id: str, show_all: bool):
    active = "" if show_all else ' AND "isActive" = true'
    return bme.fetch(conn, f'SELECT {CATEGORY_COLUMNS} FROM bme_categories WHERE "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{active} ORDER BY name ASC', t=tenant_id)


def equipment_counts(conn, tenant_id: str) -> dict:
    return {row["id"]: row["n"] for row in bme.fetch(
        conn, 'SELECT "categoryId" AS id, count(*)::int AS n FROM bme_equipment'
              ' WHERE "tenantId" = :t AND "deletedAt" IS NULL GROUP BY 1', t=tenant_id)}


def insert_category(conn, tenant_id: str, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_categories ("tenantId", name, description, "pmIntervalDays",'
        ' "calibrationIntervalDays", "isActive") VALUES (:t, :name, :description, :pm,'
        " :cal, true) RETURNING id"),
        {"t": tenant_id, "name": values["name"], "description": values["description"],
         "pm": values["pmIntervalDays"], "cal": values["calibrationIntervalDays"]}
    ).scalar_one()


def find_category(conn, tenant_id: str, category_id: str):
    return bme.fetch_one(conn, f'SELECT {CATEGORY_COLUMNS} FROM bme_categories WHERE id = :id'
                               ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                         id=category_id, t=tenant_id)


def save_category(conn, row: dict, changes: dict):
    return save(conn, CATEGORY_TABLE, row, changes)


def list_vendors(conn, tenant_id: str, show_all: bool):
    active = "" if show_all else ' AND "isActive" = true'
    return bme.fetch(conn, f'SELECT {VENDOR_COLUMNS} FROM bme_vendors WHERE "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{active} ORDER BY name ASC',
                     t=tenant_id)


def insert_vendor(conn, tenant_id: str, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_vendors ("tenantId", name, "contactPerson", phone, email, address,'
        ' gstin, notes, "isActive") VALUES (:t, :name, :contactPerson, :phone, :email,'
        " :address, :gstin, :notes, true) RETURNING id"),
        {"t": tenant_id, **values}).scalar_one()


def find_vendor(conn, tenant_id: str, vendor_id: str):
    return bme.fetch_one(conn, f'SELECT {VENDOR_COLUMNS} FROM bme_vendors WHERE id = :id'
                               ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                         id=vendor_id, t=tenant_id)


def save_vendor(conn, row: dict, changes: dict):
    return save(conn, VENDOR_TABLE, row, changes)


def update_settings(conn, tenant_id: str, expiry_days, soon_days) -> None:
    conn.execute(text(
        'UPDATE bme_settings SET "expiryAlertDays" = :expiry, "pmDueSoonDays" = :soon,'
        " \"updatedAt\" = (now() AT TIME ZONE 'UTC') WHERE \"tenantId\" = :t"),
        {"t": tenant_id, "expiry": expiry_days, "soon": soon_days})
