"""UserSeeder (+ adminUserSeeder), RoleSeeder, EmailTemplateSeeder."""

import os

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.passwords import hash_password
from app.core.pharmacy_roles import is_pharmacy_role_permission, role_scope

from ._common import catalogs, env_secret, load_json, table_exists

ADMIN_EMAIL = "admin@klinivate.com"
TENANT_USER_EMAIL = "user@test.local"
ADMIN_OWNER_ROLE_NAME = "Admin Owner"
PHARMACY_OPERATOR_TENANT_TYPE = "pharmacy_operator"


def _upsert_payment_gateway_settings(conn: Connection, tenant_id) -> None:
    publishable = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
    secret = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
    keys = {"razorpayPublishableKey": publishable, "razorpaySecretKey": secret} \
        if publishable and secret else {}
    existing = conn.execute(text(
        'SELECT id FROM payment_gateway_settings WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        " LIMIT 1"), {"t": tenant_id}).scalar()
    if existing:
        sets = ", ".join(f'"{k}" = :{k}' for k in keys)
        conn.execute(text('UPDATE payment_gateway_settings SET "razorpayEnabled" = true,'
                          ' "razorpayTestMode" = true' + (", " + sets if sets else "") +
                          ', "updatedAt" = now() WHERE id = :id'), {**keys, "id": existing})
        return
    values = {"tenantId": tenant_id, "razorpayEnabled": True, "razorpayTestMode": True, **keys}
    conn.execute(text(
        "INSERT INTO payment_gateway_settings (" + ", ".join(f'"{k}"' for k in values) +
        ") VALUES (" + ", ".join(f":{k}" for k in values) + ")"), values)


def admin_user_seeder(conn: Connection) -> None:
    """The platform administrator and its tenant. Never touches an existing password."""
    tenant = conn.execute(text(
        "SELECT id, type, status FROM tenants WHERE slug = 'admin' AND \"deletedAt\" IS NULL"
    )).first()
    if tenant is None:
        tenant_id = conn.execute(text(
            'INSERT INTO tenants (name, slug, type, status, "isSeededTenant")'
            " VALUES ('admin', 'admin', 'admin', 'active', false) RETURNING id")).scalar_one()
    else:
        tenant_id = tenant.id
        if tenant.type != "admin" or tenant.status != "active":
            conn.execute(text("UPDATE tenants SET type = 'admin', status = 'active',"
                              ' "updatedAt" = now() WHERE id = :t'), {"t": tenant_id})
    _upsert_payment_gateway_settings(conn, tenant_id)

    existing = conn.execute(text(
        'SELECT id, "tenantId", "userType" FROM users WHERE email = :e AND "deletedAt" IS NULL'
        " LIMIT 1"), {"e": ADMIN_EMAIL}).first()
    if existing is None:
        owner_exists = conn.execute(text(
            'SELECT 1 FROM users WHERE "tenantId" = :t AND "isTenantOwner" = true'
            ' AND "deletedAt" IS NULL LIMIT 1'), {"t": tenant_id}).scalar() is not None
        conn.execute(text(
            'INSERT INTO users (email, password, "userType", "tenantId", "isTenantOwner")'
            " VALUES (:e, :p, 'ADMIN', :t, :o)"),
            {"e": ADMIN_EMAIL, "p": hash_password(env_secret("SEED_ADMIN_PASSWORD", "Password@1234")),
             "t": tenant_id, "o": not owner_exists})
        print(f"Seeded admin user: {ADMIN_EMAIL}")
    elif existing.tenantId != tenant_id or existing.userType != "ADMIN":
        conn.execute(text("UPDATE users SET \"tenantId\" = :t, \"userType\" = 'ADMIN',"
                          ' "updatedAt" = now() WHERE id = :id'),
                     {"t": tenant_id, "id": existing.id})
        print(f"Updated seeded admin user tenant mapping: {ADMIN_EMAIL}")


def user_seeder(conn: Connection) -> None:
    tenant = conn.execute(text(
        "SELECT id, \"isSeededTenant\" FROM tenants WHERE slug = 'test' AND \"deletedAt\" IS NULL"
    )).first()
    if tenant is None:
        tenant_id = conn.execute(text(
            'INSERT INTO tenants (name, slug, type, status, "isSeededTenant")'
            " VALUES ('test', 'test', 'medical', 'active', true) RETURNING id")).scalar_one()
    else:
        tenant_id = tenant.id
        if not tenant.isSeededTenant:
            conn.execute(text('UPDATE tenants SET "isSeededTenant" = true, "updatedAt" = now()'
                              " WHERE id = :t"), {"t": tenant_id})
    _upsert_payment_gateway_settings(conn, tenant_id)
    admin_user_seeder(conn)

    if conn.execute(text('SELECT 1 FROM users WHERE email = :e AND "deletedAt" IS NULL'),
                    {"e": TENANT_USER_EMAIL}).scalar() is None:
        conn.execute(text(
            'INSERT INTO users (email, password, "userType", "tenantId")'
            " VALUES (:e, :p, 'TENANT', :t)"),
            {"e": TENANT_USER_EMAIL,
             "p": hash_password(env_secret("SEED_TENANT_USER_PASSWORD", "Password@1234")),
             "t": tenant_id})
        print(f"Seeded tenant user: {TENANT_USER_EMAIL} for tenant: test")


# --- roles ---------------------------------------------------------------------------------

_ROLES = load_json("predefined_roles.json")


def _tenant_role_configs(permission_slugs: list[str]) -> list[dict]:
    """buildTenantPredefinedRoleConfigs: Director holds every tenant permission."""
    configs = []
    for config in _ROLES["roles"]:
        if config["name"] == _ROLES["tenantAdmin"]:
            slugs = list(permission_slugs)
        elif config["name"] == _ROLES["pharmacyAdmin"]:
            slugs = [s for s in permission_slugs if is_pharmacy_role_permission(s)]
        else:
            slugs = config["permissionSlugs"]
        configs.append({**config, "permissionSlugs": slugs})
    return configs


def _pharmacy_admin_config(permission_slugs: list[str]) -> dict:
    cfg = next(r for r in _ROLES["roles"] if r["name"] == _ROLES["pharmacyAdmin"])
    return {**cfg, "permissionSlugs": [s for s in dict.fromkeys(permission_slugs)
                                       if is_pharmacy_role_permission(s)]}


def role_seeder(conn: Connection, only_admin_tenant: bool = False) -> None:
    tenants = conn.execute(text(
        'SELECT id, slug, type FROM tenants WHERE "deletedAt" IS NULL')).all()
    if only_admin_tenant:
        tenants = [t for t in tenants if t.slug.lower() == "admin"]
    admin_roles = catalogs()["adminRoles"]
    admin_slugs = list(dict.fromkeys(s for r in admin_roles for s in r["permissionSlugs"]))

    for tenant in tenants:
        is_admin = tenant.slug.lower() == "admin"
        if is_admin:
            rows = conn.execute(text(
                'SELECT id, slug FROM permissions WHERE slug = ANY(:s) AND "deletedAt" IS NULL'),
                {"s": admin_slugs}).all()
        else:
            rows = conn.execute(text(
                "SELECT id, slug FROM permissions WHERE \"user\" = 'tenant'"
                ' AND "deletedAt" IS NULL')).all()
        perm_map = {r.slug: r.id for r in rows}
        slugs = [r.slug for r in rows]
        if is_admin:
            configs = admin_roles
        elif tenant.type == PHARMACY_OPERATOR_TENANT_TYPE:
            configs = [_pharmacy_admin_config(slugs)]
        else:
            configs = _tenant_role_configs(slugs)

        for config in configs:
            want = {perm_map[s] for s in config["permissionSlugs"] if s in perm_map}
            scope = role_scope(config.get("scope")) if config.get("scope") else "emr"
            existing = conn.execute(text(
                'SELECT id, description, "isPrimary", scope FROM roles WHERE "tenantId" = :t'
                ' AND name = :n AND "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1'),
                {"t": tenant.id, "n": config["name"]}).first()
            if existing:
                have = {r.permissionId for r in conn.execute(text(
                    'SELECT "permissionId" FROM role_permissions WHERE "roleId" = :r'),
                    {"r": existing.id})}
                if have != want or existing.description != config["description"] \
                        or existing.isPrimary != 1 or existing.scope != scope:
                    conn.execute(text(
                        'UPDATE roles SET description = :d, "isPrimary" = 1, scope = :s,'
                        ' "updatedAt" = now() WHERE id = :id'),
                        {"d": config["description"], "s": scope, "id": existing.id})
                    _set_role_permissions(conn, existing.id, have, want)
                continue
            role_id = conn.execute(text(
                'INSERT INTO roles (name, description, "tenantId", "isPrimary", scope)'
                " VALUES (:n, :d, :t, 1, :s) RETURNING id"),
                {"n": config["name"], "d": config["description"], "t": tenant.id,
                 "s": scope}).scalar_one()
            _set_role_permissions(conn, role_id, set(), want)

        if is_admin:
            admin = conn.execute(text(
                'SELECT id, "roleId" FROM users WHERE email = :e AND "tenantId" = :t'
                ' AND "deletedAt" IS NULL LIMIT 1'), {"e": ADMIN_EMAIL, "t": tenant.id}).first()
            owner = conn.execute(text(
                'SELECT id FROM roles WHERE "tenantId" = :t AND name = :n AND "deletedAt" IS NULL'
                " LIMIT 1"), {"t": tenant.id, "n": ADMIN_OWNER_ROLE_NAME}).scalar()
            if admin and owner and admin.roleId != owner:
                conn.execute(text('UPDATE users SET "roleId" = :r, "updatedAt" = now()'
                                  " WHERE id = :id"), {"r": owner, "id": admin.id})
            continue

        tenant_user = conn.execute(text(
            'SELECT id, "roleId" FROM users WHERE email = :e AND "tenantId" = :t'
            ' AND "deletedAt" IS NULL LIMIT 1'), {"e": TENANT_USER_EMAIL, "t": tenant.id}).first()
        admin_role = conn.execute(text(
            'SELECT id FROM roles WHERE "tenantId" = :t AND name = :n AND "deletedAt" IS NULL'
            " LIMIT 1"), {"t": tenant.id, "n": _ROLES["tenantAdmin"]}).scalar()
        if tenant_user and admin_role and tenant_user.roleId != admin_role:
            conn.execute(text('UPDATE users SET "roleId" = :r, "updatedAt" = now()'
                              " WHERE id = :id"), {"r": admin_role, "id": tenant_user.id})


def _set_role_permissions(conn: Connection, role_id, have: set, want: set) -> None:
    if have - want:
        conn.execute(text('DELETE FROM role_permissions WHERE "roleId" = :r'
                          ' AND "permissionId" = ANY(:p)'), {"r": role_id, "p": list(have - want)})
    if want - have:
        conn.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                     [{"r": role_id, "p": p} for p in want - have])


# --- email templates -----------------------------------------------------------------------

_EMAIL_IDS = ["auth_login_otp", "auth_password_reset_otp", "tenant_admin_temporary_password",
              "tenant_admin_account_setup"]


def email_template_seeder(conn: Connection) -> None:
    if not table_exists(conn, "email_templates"):
        print("Skipping email template seeder: email_templates table does not exist yet.")
        return
    defaults = load_json("email_templates.json")["defaults"]
    for identifier in _EMAIL_IDS:
        d = defaults[identifier]
        params = {"name": d["name"], "identifier": identifier, "subject": d["subject"],
                  "previewText": d.get("previewText"), "htmlContent": d["htmlContent"],
                  "layoutKey": d["layoutKey"], "category": d["category"]}
        existing = conn.execute(text(
            'SELECT id FROM email_templates WHERE identifier = :i AND "tenantId" IS NULL'
            ' AND "deletedAt" IS NULL LIMIT 1'), {"i": identifier}).scalar()
        if existing:
            conn.execute(text(
                'UPDATE email_templates SET name=:name, subject=:subject, "previewText"=:previewText,'
                ' "htmlContent"=:htmlContent, "layoutKey"=:layoutKey, category=:category,'
                " status='active', \"isActive\"=true, \"updatedAt\"=now() WHERE id=:id"),
                {**params, "id": existing})
        else:
            conn.execute(text(
                'INSERT INTO email_templates (name, identifier, subject, "previewText",'
                ' "htmlContent", "layoutKey", category, status, "isActive", "tenantId")'
                " VALUES (:name, :identifier, :subject, :previewText, :htmlContent, :layoutKey,"
                " :category, 'active', true, NULL)"), params)
