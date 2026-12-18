"""Access and challenge tokens, and the sign-in that issues an access token."""

import logging
import time

import jwt

from app.core import sessions
from app.core.audit import AuditContext
from app.core.clock import iso, now_local
from app.common.filters.errors import unauthorized
from app.core.tenants import OPERATOR_TYPE
from app.modules.auth.repository import auth_repository as repo
from app.modules.auth.entity.auth_entity import CHALLENGE_TTL_SECONDS

logger = logging.getLogger("klinivate")


def sign_in_slug(tenant: dict | None) -> str | None:
    """A clinic's own slug; the host hospital's for an outside pharmacy operator."""
    if not tenant:
        return None
    if tenant["type"] == OPERATOR_TYPE and tenant["hostTenantId"]:
        return tenant["hostSlug"]
    return tenant["slug"]


def with_slug(values: dict, key: str, tenant: dict | None) -> dict:
    """Leaves the key out when there is no slug, as JSON drops `undefined`."""
    slug = sign_in_slug(tenant)
    if slug is not None:
        values[key] = slug
    return values


def _sign(secret: str, payload: dict, ttl: int) -> str:
    now = int(time.time())
    return jwt.encode({**payload, "iat": now, "exp": now + ttl}, secret, algorithm="HS256")


def challenge_token(secret: str, user: dict, purpose: str, remember: bool = False) -> str:
    return _sign(secret, {
        "sub": user["id"], "purpose": purpose, "tenantId": user["tenantId"],
        "rememberDevice": remember,
    }, CHALLENGE_TTL_SECONDS)


def verify_challenge(secret: str, token: str, purposes: tuple[str, ...]) -> dict:
    try:
        payload = jwt.decode(
            token, secret, algorithms=["HS256", "HS384", "HS512"],
            options={"verify_sub": False, "verify_aud": False},
        )
    except jwt.PyJWTError:
        raise unauthorized("Invalid or expired challenge token.") from None
    if payload.get("purpose") not in purposes:
        raise unauthorized("Invalid challenge token purpose.")
    return payload


def issue_access_token(engine, settings, user: dict, context: AuditContext,
                       mfa: bool = False, trusted: tuple | None = None) -> dict:
    """Opens the server session whose id is the token's `jti`, then signs it."""
    session_id = None
    try:
        session_id = sessions.create_session(engine, user, context.ip, context.user_agent)
    except Exception:
        if settings.session_enforcement.strip().lower() == "strict":
            raise
        logger.warning("Could not open a session for user %s; untracked token", user["id"])
    try:
        with engine.begin() as conn:
            repo.record_last_login(conn, user["id"], now_local())
    except Exception:
        logger.warning("Could not record last login for user %s", user["id"])

    tenant = user["tenant"]
    status = tenant["status"] if tenant else None
    payload = {"sub": user["id"], "email": user["email"], "tenantId": user["tenantId"]}
    if user["role"]:
        payload["role"] = user["role"]["name"]
    payload |= {"type": user["userType"], "mfaVerified": mfa}
    if session_id:
        payload["jti"] = session_id

    summary = with_slug(
        {"id": user["id"], "email": user["email"], "userType": user["userType"]},
        "tenant", tenant,
    )
    summary["tenantStatus"] = status
    result = with_slug({
        "challengeType": "LOGIN_SUCCESS",
        "access_token": _sign(settings.jwt_secret, payload, sessions.ACCESS_TOKEN_TTL_SECONDS),
        "user": summary,
    }, "tenantSlug", tenant)
    result["tenantStatus"] = status
    result["requiresPaymentGate"] = (
        user["userType"] == "TENANT" and status in ("pending_payment", "payment_review")
    )
    if trusted:
        result["trustedDeviceToken"], result["trustedDeviceExpiresAt"] = trusted[0], iso(trusted[1])
    return result
