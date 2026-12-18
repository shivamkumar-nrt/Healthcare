"""Pharmacy appearance SQL."""

from app.core.pharmacy_common import fetch_one, insert, update
from app.modules.pharmacy_appearance.entity.pharmacy_appearance_entity import TABLE


def find_settings(conn, tenant):
    return fetch_one(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL',
                     t=tenant)


def find_tenant_by_slug(conn, slug):
    return fetch_one(conn, 'SELECT id FROM tenants WHERE slug = :s'
                           ' AND "deletedAt" IS NULL', s=slug)


def update_settings(conn, row, settings):
    return update(conn, TABLE, row, {"settings": settings})


def insert_settings(conn, tenant, settings):
    return insert(conn, TABLE, {"tenantId": tenant, "settings": settings})
