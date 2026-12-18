"""A clinic's security settings. Port of SecuritySettingsService.getByTenantId."""

from sqlalchemy import text
from sqlalchemy.engine import Engine


def get_settings(engine: Engine, tenant_id) -> dict:
    """The clinic's row, created with the column defaults on first look."""
    query = text(
        'SELECT * FROM security_settings WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
    )
    with engine.begin() as conn:
        row = conn.execute(query, {"tenant": str(tenant_id)}).mappings().first()
        if not row:
            conn.execute(
                text('INSERT INTO security_settings ("tenantId") VALUES (:tenant)'),
                {"tenant": str(tenant_id)},
            )
            row = conn.execute(query, {"tenant": str(tenant_id)}).mappings().first()
    return dict(row)
