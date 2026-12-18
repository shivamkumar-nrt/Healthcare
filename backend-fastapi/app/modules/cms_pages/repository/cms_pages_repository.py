"""CMS pages data access (all SQL for the module)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.cms_pages.entity.cms_pages_entity import PAGINATION, SCOPED, SELECT, SOURCE


def find(conn: Connection, tenant_id: str, page_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND c.id = :id"),
        {"tenant": tenant_id, "id": page_id},
    ).mappings().first()


def slug_exists(conn: Connection, tenant_id: str, slug: str, exclude=None):
    return conn.execute(
        text('SELECT 1 FROM cms_pages WHERE slug = :slug AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1'),
        {"slug": slug, "tenant": tenant_id, "exclude": exclude},
    ).first()


def find_updater(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text(
            'SELECT u.email, p."firstName", p."lastName" FROM users u'
            ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
            ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'
        ),
        {"user": user_id, "tenant": tenant_id},
    ).mappings().first()


def paginate_pages(conn: Connection, query: dict, tenant_id: str):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=SOURCE, where=[SCOPED],
        params={"tenant": tenant_id},
    )


def insert(conn: Connection, values: dict) -> str:
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    return str(conn.execute(
        text(f"INSERT INTO cms_pages ({columns}) VALUES ({binds}) RETURNING id"), values
    ).scalar_one())


def update(conn: Connection, tenant_id: str, page_id: str, values: dict) -> None:
    assignments = ", ".join(f'"{k}" = :{k}' for k in values)
    conn.execute(
        text(f'UPDATE cms_pages SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :_id AND "tenantId" = :_tenant'),
        {**values, "_id": page_id, "_tenant": tenant_id},
    )


def soft_delete(conn: Connection, tenant_id: str, page_id: str) -> None:
    conn.execute(
        text('UPDATE cms_pages SET "deletedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
        {"id": page_id, "tenant": tenant_id},
    )
