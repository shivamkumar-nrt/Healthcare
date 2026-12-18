"""What the settings services share: the caller's-own-permission check."""

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.guards.permissions import assert_any_permission


def assert_own(conn: Connection, user: User, admin_key: str, tenant_key: str) -> None:
    """The route accepts either permission; the service asks for the caller's own kind."""
    assert_any_permission(conn, user, (admin_key if user.type == "ADMIN" else tenant_key,))
