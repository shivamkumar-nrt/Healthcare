"""The signup token and the clock it is stamped with."""

import time
from datetime import datetime

import jwt

from app.common.filters.errors import unauthorized
from app.modules.onboarding.entity.onboarding_entity import PURPOSE


def now_ms() -> datetime:
    """`new Date()`: local wall clock to the millisecond."""
    now = datetime.now()
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


def create_token(secret: str, user_id, tenant_id) -> str:
    now = int(time.time())
    return jwt.encode(
        {"sub": str(user_id), "tenantId": str(tenant_id), "purpose": PURPOSE,
         "iat": now, "exp": now + 12 * 3600},
        secret, algorithm="HS256",
    )


def verify_token(secret: str, token: str) -> dict:
    try:
        payload = jwt.decode(token, secret, algorithms=["HS256", "HS384", "HS512"],
                             options={"verify_sub": False, "verify_aud": False})
    except jwt.PyJWTError:
        raise unauthorized("Invalid or expired onboarding token.") from None
    if payload.get("purpose") != PURPOSE:
        raise unauthorized("Invalid onboarding token purpose.")
    return payload
