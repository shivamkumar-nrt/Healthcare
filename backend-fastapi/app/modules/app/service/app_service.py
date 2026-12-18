"""API root business logic: the greeting and the tenant resolved from the host."""

from fastapi import Request

from app.common.guards.tenancy import resolve_subdomain


def _tenant(request: Request) -> str | None:
    return resolve_subdomain(request, request.app.state.settings.root_domains)


def hello(request: Request) -> dict:
    tenant = _tenant(request)
    # An unresolved tenant is left out of the JSON, as `undefined` is by NestJS.
    return {"message": "Hello World!", **({} if tenant is None else {"tenant": tenant})}


def tenant_info(request: Request) -> dict:
    tenant = _tenant(request)
    data = {} if tenant is None else {"tenant": tenant}
    data["message"] = f"You are accessing the tenant: {tenant or 'default/public'}"
    return data
