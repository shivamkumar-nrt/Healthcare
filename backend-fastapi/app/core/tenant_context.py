"""buildTenantRequestContext's refusal, for routes whose controller calls it."""

from fastapi import Depends

from app.common.guards.auth import User
from app.common.filters.errors import bad_request


def with_tenant(guard):
    def dependency(user: User = Depends(guard)) -> User:
        if not user.tenant_id:
            raise bad_request("Authenticated user does not belong to a tenant.")
        return user

    return dependency
