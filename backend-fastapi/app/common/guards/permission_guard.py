"""The request pipeline, in the NestJS order: throttle, JWT, tenant, permission."""

from fastapi import Depends, Request

from app.common.guards.auth import User, authenticate, require_tenant_match
from app.common.guards.permissions import assert_any_permission
from app.common.guards.subscription import assert_write_allowed
from app.common.guards.throttle import enforce_throttle


def require_permission(*keys: str):
    def dependency(request: Request, _=Depends(enforce_throttle)) -> User:
        user = authenticate(request)
        require_tenant_match(request, user)
        if not keys:  # signed in to this clinic is enough; nothing more is checked
            return user
        with request.app.state.engine.connect() as conn:
            assert_any_permission(conn, user, keys)
        if user.tenant_id and user.type == "TENANT":
            assert_write_allowed(request, user)
        return user

    return dependency
