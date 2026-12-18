"""All SQL for auth. Receives an open connection; owns no transactions.

Account rows come back the way TypeORM loads them: soft-deleted rows and relations are absent.
"""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection

from app.modules.auth.entity.auth_entity import USER_SELECT


def _in(sql: str, *names: str):
    return text(sql).bindparams(*(bindparam(name, expanding=True) for name in names))


# -- accounts --------------------------------------------------------------------------------

def _user(row) -> dict:
    user = dict(row)
    user["id"] = str(user["id"])
    user["tenantId"] = None if user["tenantId"] is None else str(user["tenantId"])
    user["tenant"] = None if row["t_id"] is None else {
        "id": str(row["t_id"]), "slug": row["t_slug"], "name": row["t_name"],
        "status": row["t_status"], "type": row["t_type"],
        "hostTenantId": None if row["t_host"] is None else str(row["t_host"]),
        "suspendedAt": row["t_suspended"], "hostSlug": row["h_slug"], "hostName": row["h_name"],
    }
    user["role"] = None if row["r_id"] is None else {
        "id": str(row["r_id"]), "name": row["r_name"], "scope": row["r_scope"],
    }
    return user


def user_by_id(conn: Connection, user_id) -> dict | None:
    row = conn.execute(text(USER_SELECT + " AND u.id = :id"),
                       {"id": str(user_id)}).mappings().first()
    return _user(row) if row else None


def users_by_email(conn: Connection, email: str) -> list[dict]:
    rows = conn.execute(text(USER_SELECT + " AND u.email = :email"), {"email": email}).mappings()
    return [_user(row) for row in rows]


def onboarding_status(conn: Connection, user_id):
    return conn.execute(
        text('SELECT "onboardingStatus"::text FROM user_profiles'
             ' WHERE "userId" = :id AND "deletedAt" IS NULL LIMIT 1'),
        {"id": user_id},
    ).scalar()


def profile_phone(conn: Connection, user_id):
    return conn.execute(
        text('SELECT "phoneNumber" FROM user_profiles WHERE "userId" = :id'
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"id": user_id},
    ).scalar()


def record_last_login(conn: Connection, user_id, now) -> None:
    conn.execute(
        text('UPDATE users SET "lastLoginAt" = :now, "updatedAt" = now() WHERE id = :id'),
        {"now": now, "id": user_id},
    )


def policy_tenant_id(conn: Connection, slug: str):
    return conn.execute(
        text('SELECT id FROM tenants WHERE "deletedAt" IS NULL AND '
             + ("slug = :slug" if slug else "type = 'admin'") + " LIMIT 1"),
        {"slug": slug},
    ).scalar()


# -- profile ---------------------------------------------------------------------------------

def profile_row(conn: Connection, user_id) -> dict | None:
    row = conn.execute(
        text('SELECT * FROM user_profiles WHERE "userId" = :id'
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"id": str(user_id)},
    ).mappings().first()
    return dict(row) if row else None


def role_permission_slugs(conn: Connection, role_id) -> list:
    return conn.execute(
        text('SELECT p.slug FROM role_permissions rp JOIN permissions p'
             ' ON p.id = rp."permissionId" WHERE rp."roleId" = :role'
             ' AND p."deletedAt" IS NULL'),
        {"role": role_id},
    ).scalars().all()


def insert_profile(conn: Connection, user_id, values: dict) -> None:
    names = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    conn.execute(
        text(f'INSERT INTO user_profiles ("userId", {names}) VALUES (:userId, {binds})'),
        {**values, "userId": user_id},
    )


def update_profile(conn: Connection, profile_id, values: dict) -> None:
    sets = ", ".join(f'"{key}" = :{key}' for key in values)
    conn.execute(
        text(f'UPDATE user_profiles SET {sets}, "updatedAt" = now() WHERE id = :id'),
        {**values, "id": profile_id},
    )


# -- two factor ------------------------------------------------------------------------------

_TWO_FACTOR = 'SELECT * FROM user_two_factor_settings WHERE "userId" = :id AND "deletedAt" IS NULL'


def find_two_factor(conn: Connection, user_id) -> dict | None:
    row = conn.execute(text(_TWO_FACTOR + " LIMIT 1"), {"id": user_id}).mappings().first()
    return dict(row) if row else None


def get_or_create_two_factor(conn: Connection, user_id) -> dict:
    """getOrCreateTwoFactorSetting."""
    query = text(_TWO_FACTOR)
    row = conn.execute(query, {"id": user_id}).mappings().first()
    if not row:
        conn.execute(
            text('INSERT INTO user_two_factor_settings ("userId") VALUES (:id)'),
            {"id": user_id},
        )
        row = conn.execute(query, {"id": user_id}).mappings().first()
    return dict(row)


def update_two_factor(conn: Connection, row_id, changes: dict) -> None:
    sets = ", ".join(f'"{name}" = :{name}' for name in changes)
    conn.execute(
        text(f'UPDATE user_two_factor_settings SET {sets}, "updatedAt" = now()'
             " WHERE id = :id"),
        {**changes, "id": row_id},
    )


# -- trusted devices -------------------------------------------------------------------------

def find_trusted_device(conn: Connection, user_id, tenant_id, token_hash: str):
    return conn.execute(
        text(
            'SELECT id, "expiresAt", "userAgentHash" FROM user_trusted_devices'
            ' WHERE "userId" = :user AND "tenantId" = :tenant AND "tokenHash" = :hash'
            ' AND "deletedAt" IS NULL LIMIT 1'
        ),
        {"user": user_id, "tenant": tenant_id, "hash": token_hash},
    ).mappings().first()


def touch_trusted_device(conn: Connection, device_id, now) -> None:
    conn.execute(
        text('UPDATE user_trusted_devices SET "lastUsedAt" = :now, "updatedAt" = now()'
             " WHERE id = :id"),
        {"now": now, "id": device_id},
    )


def insert_trusted_device(conn: Connection, user_id, tenant_id, token_hash: str,
                          agent_hash: str, expires) -> None:
    conn.execute(
        text(
            'INSERT INTO user_trusted_devices ("userId", "tenantId", "tokenHash",'
            ' "userAgentHash", "expiresAt") VALUES (:user, :tenant, :hash, :agent, :expires)'
        ),
        {"user": user_id, "tenant": tenant_id, "hash": token_hash, "agent": agent_hash,
         "expires": expires},
    )


# -- one-time codes --------------------------------------------------------------------------

def count_codes_since(conn: Connection, user_id, purposes, since) -> int:
    query = _in(
        'SELECT count(*) FROM otps WHERE "userId" = :user AND purpose IN :purposes'
        ' AND "createdAt" > :since AND "deletedAt" IS NULL', "purposes")
    return conn.execute(query, {
        "user": user_id, "purposes": list(purposes), "since": since,
    }).scalar_one()


def retire_codes(conn: Connection, user_id, purposes) -> None:
    conn.execute(
        _in('UPDATE otps SET "isUsed" = true, "updatedAt" = now() WHERE "userId" = :user'
            ' AND purpose IN :purposes AND "isUsed" = false', "purposes"),
        {"user": user_id, "purposes": list(purposes)},
    )


def insert_code(conn: Connection, user_id, code_hash: str, expires, purpose: str) -> None:
    conn.execute(
        text('INSERT INTO otps (code, "userId", "expiresAt", purpose)'
             " VALUES (:code, :user, :expires, :purpose)"),
        {"code": code_hash, "user": user_id, "expires": expires, "purpose": purpose},
    )


def find_code(conn: Connection, user_id, codes: list, purposes):
    query = _in(
        'SELECT id, purpose, "expiresAt" FROM otps WHERE "userId" = :user AND code IN :codes'
        ' AND "isUsed" = false AND purpose IN :purposes AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt" DESC LIMIT 1', "codes", "purposes")
    return conn.execute(
        query, {"user": user_id, "codes": codes, "purposes": list(purposes)}
    ).mappings().first()


def mark_code_used(conn: Connection, code_id) -> None:
    conn.execute(
        text('UPDATE otps SET "isUsed" = true, "updatedAt" = now() WHERE id = :id'),
        {"id": code_id},
    )


def latest_unused_code(conn: Connection, user_id, purposes):
    return conn.execute(
        _in('SELECT purpose, "createdAt" FROM otps WHERE "userId" = :user'
            ' AND "isUsed" = false AND purpose IN :purposes AND "deletedAt" IS NULL'
            ' ORDER BY "createdAt" DESC LIMIT 1', "purposes"),
        {"user": user_id, "purposes": list(purposes)},
    ).mappings().first()


def find_setup_code(conn: Connection, code_hash: str, purpose: str):
    return conn.execute(
        text('SELECT "userId", "expiresAt" FROM otps WHERE code = :code AND purpose = :p'
             ' AND "isUsed" = false AND "deletedAt" IS NULL LIMIT 1'),
        {"code": code_hash, "p": purpose},
    ).mappings().first()


# -- passwords -------------------------------------------------------------------------------

def password_history(conn: Connection, user_id, count: int) -> list:
    return conn.execute(
        text('SELECT "passwordHash" FROM user_password_history WHERE "userId" = :id'
             ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT :n'),
        {"id": user_id, "n": count},
    ).scalars().all()


def insert_password_history(conn: Connection, user_id, password_hash: str) -> None:
    conn.execute(
        text('INSERT INTO user_password_history ("userId", "passwordHash") VALUES (:id, :hash)'),
        {"id": user_id, "hash": password_hash},
    )


def update_password(conn: Connection, user_id, password_hash: str, now,
                    clear_flag: bool) -> None:
    flag = ', "mustChangePassword" = false' if clear_flag else ""
    conn.execute(
        text('UPDATE users SET password = :hash, "passwordChangedAt" = :now,'
             f' "updatedAt" = now(){flag} WHERE id = :id'),
        {"hash": password_hash, "now": now, "id": user_id},
    )
