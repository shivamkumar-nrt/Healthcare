"""All SQL for the CMS landing page and menus. Receives an open connection."""

import json

from sqlalchemy import text

from app.modules.cms_landing.entity.cms_landing_entity import ITEMS_SELECT, SECTIONS_SELECT


def tenant_by_slug(conn, slug: str) -> str | None:
    return conn.execute(text(
        'SELECT id::text FROM tenants WHERE slug = :s AND "deletedAt" IS NULL LIMIT 1'),
        {"s": slug}).scalar()


def stored_sections(conn, tenant_id: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        text(SECTIONS_SELECT + ' ORDER BY "sortOrder"'), {"t": tenant_id}).mappings()]


def insert_section(conn, tenant_id: str, section: dict) -> None:
    conn.execute(text(
        'INSERT INTO cms_landing_sections ("tenantId", "sectionKey", enabled,'
        ' "sortOrder", content) VALUES (:t, :key, :enabled, :order,'
        " CAST(:content AS jsonb)) ON CONFLICT DO NOTHING"),
        {"t": tenant_id, "key": section["sectionKey"], "enabled": section["enabled"],
         "order": section["sortOrder"], "content": json.dumps(section["content"])})


def save_section(conn, section: dict) -> None:
    conn.execute(text(
        'UPDATE cms_landing_sections SET enabled = :enabled, "sortOrder" = :order,'
        ' content = CAST(:content AS jsonb) WHERE id = :id'),
        {"id": section["id"], "enabled": section["enabled"], "order": section["sortOrder"],
         "content": json.dumps(section["content"])})


def stored_items(conn, tenant_id: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        text(ITEMS_SELECT + ' ORDER BY area, "sortOrder"'), {"t": tenant_id}).mappings()]


def insert_item(conn, tenant_id: str, values: dict) -> dict:
    return dict(conn.execute(text(
        'INSERT INTO cms_navigation_items ("tenantId", area, label, url, "linkType",'
        ' "sortOrder", enabled, "openInNewTab") VALUES (:t, :area, :label, :url, :linkType,'
        ' :sortOrder, :enabled, :openInNewTab) RETURNING id::text AS id, area, label, url,'
        ' "linkType", "sortOrder", enabled, "openInNewTab", "updatedAt"'),
        {**values, "t": tenant_id}).mappings().one())


def find_item(conn, tenant_id: str, item_id: str):
    row = conn.execute(text(ITEMS_SELECT + " AND id = :id"),
                       {"t": tenant_id, "id": item_id}).mappings().first()
    return dict(row) if row else None


def save_item(conn, item: dict) -> None:
    conn.execute(text(
        'UPDATE cms_navigation_items SET area = :area, label = :label, url = :url,'
        ' "linkType" = :linkType, "sortOrder" = :sortOrder, enabled = :enabled,'
        ' "openInNewTab" = :openInNewTab WHERE id = :id'),
        {k: v for k, v in item.items() if k != "updatedAt"})


def delete_item(conn, tenant_id: str, item_id: str) -> int:
    """Soft delete; the number of rows removed."""
    return conn.execute(text(
        'UPDATE cms_navigation_items SET "deletedAt" = now(), "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :t'), {"id": item_id, "t": tenant_id}).rowcount
