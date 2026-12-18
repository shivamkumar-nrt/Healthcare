"""Bearer-token and tenant-mismatch checks.

Mirrors JwtStrategy + checkAccessTokenClaims, then TenantMismatchGuard. A valid
signature is not enough: challenge tokens, revoked sessions, closed clinics and
tokens presented on another clinic's subdomain are all refused here.
"""

import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import forbidden, unauthorized
from app.common.guards.tenancy import resolve_subdomain
from app.core.tenants import (
    find_tenant,
    is_operator,
    is_operator_access_open,
    is_tenant_access_open,
)

logger = logging.getLogger("klinivate")

USER_TYPES = {"ADMIN", "TENANT", "PATIENT"}
SESSION_TOUCH_INTERVAL = timedelta(minutes=5)
SESSION_ENDED = "Your session has ended. Please sign in again."
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)


@dataclass(frozen=True)
class User:
    id: str
    type: str
    tenant_id: str | None
    role: str | None = None


def is_uuid(value) -> bool:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


def _decode(request: Request, secret: str) -> dict:
    match = re.match(r"(\S+)\s+(\S+)", request.headers.get("authorization", ""))
    if not match or match.group(1).lower() != "bearer":
        raise unauthorized()
    try:
        return jwt.decode(
            match.group(2),
            secret,
            algorithms=["HS256", "HS384", "HS512"],
            options={"verify_sub": False, "verify_aud": False},
        )
    except jwt.PyJWTError:
        raise unauthorized() from None


def _check_session(engine: Engine, session_id, user_id) -> None:
    if not is_uuid(session_id):
        raise unauthorized(SESSION_ENDED)
    with engine.connect() as conn:
        row = conn.execute(
            text(
                'SELECT "userId", "revokedAt", "expiresAt", "lastSeenAt"'
                " FROM user_sessions WHERE id = :id"
            ),
            {"id": session_id},
        ).mappings().first()
    now = datetime.now(UTC)
    if (
        not row
        or str(row["userId"]) != user_id
        or row["revokedAt"]
        or row["expiresAt"] <= now
    ):
        raise unauthorized(SESSION_ENDED)
    if row["lastSeenAt"] and now - row["lastSeenAt"] < SESSION_TOUCH_INTERVAL:
        return
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    'UPDATE user_sessions SET "lastSeenAt" = :now, "updatedAt" = now()'
                    " WHERE id = :id"
                ),
                {"now": now, "id": session_id},
            )
    except Exception:  # bookkeeping only: never fail the request over it
        logger.warning("Could not update last-seen for session %s", session_id)


def _patient_is_open(conn: Connection, patient_id) -> bool:
    status = conn.execute(
        text('SELECT status::text FROM patients WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": patient_id},
    ).scalar()
    return status != "INACTIVE"


def _requires_2fa(engine: Engine, tenant_id) -> bool:
    query = text(
        'SELECT "require2FA" FROM security_settings'
        ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
    )
    with engine.begin() as conn:
        value = conn.execute(query, {"tenant": tenant_id}).scalar()
        if value is None:
            # First look creates the clinic's defaults, as the NestJS service does.
            conn.execute(
                text('INSERT INTO security_settings ("tenantId") VALUES (:tenant)'),
                {"tenant": tenant_id},
            )
            value = conn.execute(query, {"tenant": tenant_id}).scalar()
    return bool(value)


def authenticate(request: Request) -> User:
    settings = request.app.state.settings
    engine = request.app.state.engine
    payload = _decode(request, settings.jwt_secret)

    user_type = payload.get("type")
    if "purpose" in payload or not isinstance(user_type, str) or user_type not in USER_TYPES:
        raise unauthorized("Invalid access token.")
    user_id, tenant_id = payload.get("sub"), payload.get("tenantId")

    if user_type != "PATIENT":
        if payload.get("jti"):
            _check_session(engine, payload["jti"], user_id)
        elif settings.session_enforcement.strip().lower() == "strict":
            raise unauthorized(SESSION_ENDED)
    else:
        with engine.connect() as conn:
            if not _patient_is_open(conn, user_id):
                raise unauthorized(
                    "This patient account is inactive. Please contact your clinic."
                )

    if user_type == "TENANT" and tenant_id:
        with engine.connect() as conn:
            if not is_tenant_access_open(find_tenant(conn, tenant_id)):
                raise unauthorized(
                    "Your clinic account is suspended or no longer active."
                    " Please contact Klinivate support."
                )

    if tenant_id and _requires_2fa(engine, tenant_id) and payload.get("mfaVerified") is not True:
        raise unauthorized(
            "Session is not compliant with tenant 2FA policy. Please login again."
        )

    return User(id=user_id, type=user_type, tenant_id=tenant_id, role=payload.get("role"))


def require_tenant_match(request: Request, user: User) -> None:
    subdomain = resolve_subdomain(request, request.app.state.settings.root_domains)
    subdomain = subdomain.lower() if subdomain else None
    if not subdomain or subdomain == "admin" or user.type == "PATIENT":
        return
    mismatch = forbidden("Tenant context mismatch")
    if not user.tenant_id:
        raise mismatch
    with request.app.state.engine.connect() as conn:
        tenant = find_tenant(conn, user.tenant_id)
        if not tenant:
            raise mismatch
        # An outside pharmacy operator signs in at its host hospital's address.
        sign_in = find_tenant(conn, tenant["hostTenantId"]) if is_operator(tenant) else tenant
    if not sign_in or sign_in["slug"].lower() != subdomain:
        raise mismatch
    if not is_operator_access_open(tenant):
        raise forbidden("This pharmacy is no longer active.")
