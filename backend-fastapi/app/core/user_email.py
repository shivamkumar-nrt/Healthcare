"""Where a sign-in email must be unique. Port of staff-email-scope.util.ts."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def is_user_email_taken(conn: Connection, *, email: str, user_type: str, tenant_id,
                        exclude_user_id=None) -> bool:
    """A platform admin's email is unique everywhere; a staff email within its sign-in group."""
    params = {"email": email.strip().lower(), "self": str(exclude_user_id or "")}
    held = ('SELECT count(*) FROM users WHERE "deletedAt" IS NULL AND email = :email'
            " AND CAST(id AS text) <> :self")

    def count(extra: str = "", **more) -> int:
        return conn.execute(text(held + extra), {**params, **more}).scalar_one()

    if user_type != "TENANT":
        return count() > 0
    if count(" AND \"userType\" = 'ADMIN'") > 0:
        return True
    if not tenant_id:
        return False
    tenant = str(tenant_id)
    root = conn.execute(text('SELECT "hostTenantId" FROM tenants WHERE id = :t'),
                        {"t": tenant}).scalar() or tenant
    operators = conn.execute(text('SELECT id FROM tenants WHERE "hostTenantId" = :t'),
                             {"t": str(root)}).scalars()
    group = sorted({str(root), tenant, *map(str, operators)})
    return count(" AND \"userType\" = 'TENANT' AND CAST(\"tenantId\" AS text) = ANY(:group)",
                 group=group) > 0
