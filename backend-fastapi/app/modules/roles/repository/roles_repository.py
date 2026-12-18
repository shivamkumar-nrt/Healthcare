"""All SQL for roles. Receives an open connection; owns no transactions."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.roles.entity.roles_entity import PAGINATION, ROLE_SCOPED, SELECT


def find_role(conn: Connection, role_id: str, tenant_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM roles r WHERE r.id = :id AND {ROLE_SCOPED}"),
        {"id": role_id, "tenant": tenant_id},
    ).mappings().first()


def paginate_roles(conn: Connection, query: dict, where: list, params: dict):
    return paginate(conn, query, PAGINATION, select=SELECT, source="roles r",
                    where=where, params=params)


def permissions_of(conn: Connection, role_ids: list[str]) -> dict[str, list]:
    found: dict[str, list] = {}
    if role_ids:
        for row in conn.execute(
            text('SELECT rp."roleId", p.* FROM role_permissions rp JOIN permissions p ON'
                 ' p.id = rp."permissionId" AND p."deletedAt" IS NULL WHERE rp."roleId" IN :ids')
            .bindparams(bindparam("ids", expanding=True)), {"ids": role_ids},
        ).mappings():
            found.setdefault(str(row["roleId"]), []).append(row)
    return found


def name_owner(conn: Connection, name: str, tenant_id: str):
    return conn.execute(
        text(f"SELECT r.id FROM roles r WHERE r.name = :name AND {ROLE_SCOPED} LIMIT 1"),
        {"name": name.strip(), "tenant": tenant_id},
    ).scalar()


def held_slugs(conn: Connection, user_id: str, tenant_id: str) -> set:
    return set(conn.execute(
        text('SELECT p.slug FROM users u JOIN roles r ON r.id = u."roleId" AND'
             ' r."deletedAt" IS NULL JOIN role_permissions rp ON rp."roleId" = r.id'
             ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
             ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
        {"user": user_id, "tenant": tenant_id},
    ).scalars())


def permissions_by_slugs(conn: Connection, slugs: list, namespace: str) -> list:
    return conn.execute(
        text('SELECT * FROM permissions WHERE slug IN :slugs AND "user"::text = :namespace'
             ' AND "deletedAt" IS NULL').bindparams(bindparam("slugs", expanding=True)),
        {"slugs": slugs, "namespace": namespace},
    ).mappings().all()


def link_permission(conn: Connection, role_id: str, permission_id: str) -> None:
    conn.execute(
        text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'
             " ON CONFLICT DO NOTHING"),
        {"r": role_id, "p": permission_id},
    )


def insert_role(conn: Connection, name: str, description, tenant_id: str, scope: str) -> str:
    return str(conn.execute(
        text('INSERT INTO roles (name, description, "tenantId", "isPrimary", scope) VALUES'
             " (:name, :description, :tenant, 0, :scope) RETURNING id"),
        {"name": name, "tenant": tenant_id, "scope": scope, "description": description},
    ).scalar_one())


def unlink_except(conn: Connection, role_id: str, keep: list) -> None:
    conn.execute(text('DELETE FROM role_permissions WHERE "roleId" = :id'
                      ' AND "permissionId" NOT IN :keep')
                 .bindparams(bindparam("keep", expanding=True)),
                 {"id": role_id, "keep": keep})


def update_role(conn: Connection, role_id: str, tenant_id: str, name, description) -> None:
    conn.execute(
        text('UPDATE roles SET name = :name, description = :description,'
             ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
        {"name": name, "description": description, "id": role_id, "tenant": tenant_id},
    )


def delete_role(conn: Connection, role_id: str, tenant_id: str) -> None:
    conn.execute(text('DELETE FROM role_permissions WHERE "roleId" = :id'), {"id": role_id})
    conn.execute(text('DELETE FROM roles WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": role_id, "tenant": tenant_id})


def list_permissions(conn: Connection, namespace: str):
    return conn.execute(
        text('SELECT * FROM permissions WHERE "user"::text = :namespace'
             ' AND "deletedAt" IS NULL ORDER BY feature ASC, permission ASC'),
        {"namespace": namespace},
    ).mappings().all()
