"""Per-route limits (@Throttle) that replace the global 100 a minute."""

import math
import threading

from fastapi import Request

from app.common.guards.auth import User, authenticate, require_tenant_match
from app.common.filters.errors import ApiError
from app.common.guards.throttle import enforce_throttle, make_throttle, tracker

_lock = threading.Lock()


def throttled(limit: int, window: int):
    """A dependency counting requests against this route's own limit."""

    def dependency(request: Request) -> None:
        state = request.app.state
        with _lock:
            throttles = getattr(state, "route_throttles", None)
            if throttles is None:
                throttles = state.route_throttles = {}
            throttle = throttles.setdefault((limit, window), make_throttle(state.engine, limit, window))
        route = request.scope.get("route")
        path = getattr(route, "path", request.url.path)
        wait = throttle.hit(f"{request.method} {path} {tracker(request)}")
        if wait is None:
            return
        amount, unit = (max(1, wait), "second") if wait < 60 else (math.ceil(wait / 60), "minute")
        plural = "" if amount == 1 else "s"
        raise ApiError(
            429,
            f"Too many attempts. Please wait {amount} {unit}{plural} and try again.",
            {"Retry-After": str(wait)},
        )

    return dependency


def signed_in(limit: int | None = None, window: int | None = None):
    """Throttle, then JwtAuthGuard + TenantMismatchGuard."""
    limiter = enforce_throttle if limit is None else throttled(limit, window)

    def dependency(request: Request) -> User:
        limiter(request)
        user = authenticate(request)
        require_tenant_match(request, user)
        return user

    return dependency
