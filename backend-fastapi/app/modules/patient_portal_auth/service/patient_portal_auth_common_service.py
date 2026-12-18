"""Shared by the patient portal packages: the PatientAuthGuard and small lookups (service helper)."""

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import forbidden
from app.common.guards.route_throttle import signed_in

_SIGNED_IN = signed_in()


def patient_only(request: Request) -> User:
    """Global throttle, JwtAuthGuard, then PatientAuthGuard."""
    user = _SIGNED_IN(request)
    if user.type != "PATIENT":
        raise forbidden("Patient access required")
    return user


def tenant_slug(request: Request) -> str | None:
    """resolveRequestTenantSlug: the clinic the portal was opened for."""
    return request.headers.get("x-tenant-subdomain")


def with_asset_scope(url: str | None, tenant_id) -> str | None:
    if not url:
        return None
    if not url.startswith("/public/uploads/") or not tenant_id or "tenantId=" in url:
        return url
    return f"{url}?tenantId={tenant_id}"
