"""Guards the settings controllers share: the tenant-context check."""

from fastapi import Depends

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission


def with_tenant(guard):
    def dependency(user: User = Depends(guard)) -> User:
        if not user.tenant_id:
            raise bad_request("Authenticated user does not belong to a tenant.")
        return user

    return dependency


def permission(*keys: str):
    return with_tenant(require_permission(*keys))
