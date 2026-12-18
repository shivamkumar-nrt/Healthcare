"""All SQL for settings/ai. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.settings.entity.ai import PROVIDERS


def find_global(conn: Connection):
    """The single platform-wide ai_provider_settings row."""
    return conn.execute(
        text(f'SELECT * FROM {PROVIDERS} WHERE "tenantId" IS NULL AND "deletedAt" IS NULL LIMIT 1')
    ).mappings().first()
