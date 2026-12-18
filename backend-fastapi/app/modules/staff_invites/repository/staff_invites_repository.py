"""All SQL for staff invite links. Receives an open connection; owns no transactions."""

import datetime as dt

from sqlalchemy import text
from sqlalchemy.engine import Connection


def find_person(conn: Connection, tenant_id: str, user_id: str):
    return conn.execute(
        text('SELECT u.email, p."firstName", p."lastName", p."onboardingStatus",'
             ' p."onboardingReviewOutcome", t.name AS clinic, t.slug FROM users u'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' LEFT JOIN tenants t ON t.id = u."tenantId" AND t."deletedAt" IS NULL'
             ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
        {"user": user_id, "tenant": tenant_id},
    ).mappings().first()


def revoke_open_invites(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(
        text('UPDATE staff_invites SET "revokedAt" = :now, "updatedAt" = now()'
             ' WHERE "userId" = :user AND "tenantId" = :tenant AND "usedAt" IS NULL'
             ' AND "revokedAt" IS NULL'),
        {"now": dt.datetime.now(), "user": user_id, "tenant": tenant_id})


def insert_invite(conn: Connection, tenant_id: str, user_id: str, token_hash: str,
                  expires: dt.datetime, created_by: str) -> None:
    conn.execute(
        text('INSERT INTO staff_invites ("tenantId", "userId", "tokenHash", "expiresAt",'
             ' "createdByUserId") VALUES (:tenant, :user, :hash, :expires, :by)'),
        {"tenant": tenant_id, "user": user_id, "hash": token_hash,
         "expires": expires, "by": created_by})


def find_invite(conn: Connection, token_hash: str):
    return conn.execute(
        text('SELECT * FROM staff_invites WHERE "tokenHash" = :hash AND "deletedAt" IS NULL'),
        {"hash": token_hash},
    ).mappings().first()


def find_tenant(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT name, slug FROM tenants WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": tenant_id}).mappings().first()


def active_departments(conn: Connection, tenant_id: str) -> list:
    return list(conn.execute(
        text('SELECT id, name FROM departments WHERE "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL ORDER BY name'),
        {"tenant": tenant_id}))


def claim_invite(conn: Connection, invite_id) -> int:
    return conn.execute(
        text('UPDATE staff_invites SET "usedAt" = :now, "updatedAt" = now() WHERE id = :id'
             ' AND "usedAt" IS NULL AND "revokedAt" IS NULL'),
        {"now": dt.datetime.now(), "id": invite_id}).rowcount


def release_invite(conn: Connection, invite_id) -> None:
    conn.execute(text('UPDATE staff_invites SET "usedAt" = NULL, "updatedAt" = now()'
                      " WHERE id = :id"), {"id": invite_id})
