"""Staff and platform-admin sign-in and passwords. Port of AuthService."""

import logging
import os
import secrets
from datetime import timedelta

from app.core import audit, mail, sessions
from app.core.audit import AuditContext
from app.core.clock import now_local, now_utc
from app.common.filters.errors import ApiError, bad_request, unauthorized
from app.common.guards.login_backoff import LoginBackoff, make_backoff
from app.core.one_time_code import send_one_time_code
from app.core.passwords import (
    DEFAULT_POLICY,
    assert_complies,
    hash_password,
    verify_password,
    verify_strict,
)
from app.core.security_settings import get_settings
from app.core.tenants import is_tenant_access_open
from app.modules.auth.repository import auth_repository as repo
from app.modules.auth.service import auth_security_service as security
from app.modules.auth.entity.auth_entity import (
    CLOSED_CLINIC, EXPIRED_PASSWORD, FORGOT_MESSAGE, INVALID_LINK, INVALID_RESET, LOGIN_PURPOSES,
    PASSWORD_GRANTING, PRIVILEGED_ROLES, RESET, SETUP)
from app.modules.auth.service.auth_tokens_service import (
    challenge_token,
    issue_access_token,
    sign_in_slug,
    verify_challenge,
    with_slug,
)

logger = logging.getLogger("klinivate")

_code_attempts = security.AttemptLimiter()
_password_attempts = security.AttemptLimiter()
_dummy_hash: str | None = None
_login_backoff: LoginBackoff | None = None


def _backoff(engine) -> LoginBackoff | None:
    """SECURITY.md: on by default, off when SECURITY_STRICT=false (shared via THROTTLE_STORE)."""
    global _login_backoff
    if os.environ.get("SECURITY_STRICT", "true").strip().lower() == "false":
        return None
    if _login_backoff is None:
        _login_backoff = make_backoff(engine)
    return _login_backoff


def _assert_backoff(backoff: LoginBackoff | None, subject: str) -> None:
    wait = backoff.check(subject) if backoff else 0
    if wait:
        raise ApiError(429, f"Too many attempts. Please wait {wait} seconds and try again.",
                       {"Retry-After": str(wait)})


def _failed(backoff: LoginBackoff | None, subject: str) -> None:
    if backoff:
        backoff.failed(subject)


def _cleared(backoff: LoginBackoff | None, subject: str) -> None:
    if backoff:
        backoff.cleared(subject)


def _assert_not_locked(limiter, key: str, reason: str, next_step: str = "") -> None:
    remaining = limiter.remaining(key)
    if remaining > 0:
        step = f" {next_step}" if next_step else ""
        raise ApiError(
            429, f"{reason} Please try again in {security.describe_wait(remaining)}.{step}"
        )


def _activity(conn, user: dict, context, action: str, new: dict) -> None:
    audit.record(
        conn, context, tenant_id=user["tenantId"], actor_id=user["id"],
        actor_type=user["userType"], action=action, entity_type="auth", entity_id=user["id"],
        new=new,
    )


def _log_failed_login(engine, email: str, reason: str, user, context) -> None:
    """Best effort: an audit fault must not block the answer."""
    try:
        with engine.begin() as conn:
            audit.record(
                conn, context,
                tenant_id=user["tenantId"] if user else None,
                actor_id=user["id"] if user else audit.NIL_USER_ID,
                actor_type=user["userType"] if user else None,
                action="LOGIN_FAILED", entity_type="auth",
                entity_id=user["id"] if user else None,
                new={"email": email[:320], "reason": reason},
            )
    except Exception:
        logger.warning("Failed to record failed-login audit entry")


def _context_allows(tenant: dict, current: str | None) -> bool:
    current = (current or "").strip().lower()
    return not current or (sign_in_slug(tenant) or "").lower() == current


def _accounts(engine, email: str, current: str | None) -> list[dict]:
    """Accounts with this email that may sign in where the request came from."""
    with engine.connect() as conn:
        rows = repo.users_by_email(conn, email.strip().lower())
    return [
        row for row in rows
        if row["userType"] != "TENANT"
        or (row["tenant"] and _context_allows(row["tenant"], current))
    ]


def _password_expired(user: dict, days: int | None) -> bool:
    changed = user["passwordChangedAt"]
    if days is None or not changed:
        return False
    return now_local() > changed + timedelta(days=days)


def login(engine, settings, dto: dict, current_tenant: str | None, context) -> dict:
    global _dummy_hash
    email, password = dto["email"], dto["password"]
    remember = dto.get("rememberDevice") is True
    candidates = _accounts(engine, email, current_tenant)

    # Per address, not per account: an unknown email locks like a known one.
    key = f"login:{email.strip().lower()}"
    backoff = _backoff(engine)
    _assert_backoff(backoff, key)
    _assert_not_locked(_password_attempts, key, "Too many failed sign-in attempts.")

    user = candidates[0] if len(candidates) == 1 else None
    if len(candidates) > 1:
        matching = [c for c in candidates if verify_password(c["password"], password)]
        if len(matching) > 1:
            domain = os.environ.get("ROOT_DOMAIN", "").strip() or "siliconbricks.in"
            raise unauthorized(
                "This email is registered at more than one clinic. Sign in from your clinic's"
                f" own address (yourclinic.{domain})."
            )
        if not matching:
            _password_attempts.fail(key)
            _failed(backoff, key)
            _log_failed_login(engine, email, "invalid_password", None, context)
            raise unauthorized("Invalid credentials")
        user = matching[0]

    if not user:
        # Same work as a real check, so timing does not tell who is registered.
        if _dummy_hash is None:
            _dummy_hash = hash_password(secrets.token_hex(32))
        verify_password(_dummy_hash, password)
        _password_attempts.fail(key)
        _failed(backoff, key)
        _log_failed_login(engine, email, "user_not_found", None, context)
        raise unauthorized("Invalid credentials")

    # The password is checked before anything about the account is revealed.
    if not verify_password(user["password"], password):
        _password_attempts.fail(key)
        _failed(backoff, key)
        _log_failed_login(engine, email, "invalid_password", user, context)
        raise unauthorized("Invalid credentials")
    _password_attempts.clear(key)
    _cleared(backoff, key)

    if not user["isActive"]:
        _log_failed_login(engine, email, "account_inactive", user, context)
        with engine.connect() as conn:
            status = repo.onboarding_status(conn, user["id"])
        if status == "submitted":
            raise unauthorized(
                "Your onboarding is awaiting approval by your clinic administrator."
            )
        raise unauthorized("Your account is inactive.")

    tenant = user["tenant"]
    if user["userType"] == "TENANT":
        if not tenant or not _context_allows(tenant, current_tenant):
            raise unauthorized("Invalid tenant access")
        if tenant["status"] == "pending_plan_selection":
            result = with_slug({
                "challengeType": "ONBOARDING_REQUIRED",
                "challengeToken": challenge_token(
                    settings.jwt_secret, user, "ONBOARDING_CONTINUE"),
                "userType": user["userType"],
            }, "tenantSlug", tenant)
            result |= {"tenantStatus": tenant["status"], "requiresPaymentGate": False}
            return result
        if not is_tenant_access_open(tenant):
            raise unauthorized(CLOSED_CLINIC)

    if not user["tenantId"]:
        return _otp_challenge(engine, settings, user, "email", remember)

    if user["mustChangePassword"]:
        return _challenge(settings, user, "PASSWORD_CHANGE_REQUIRED", "INITIAL_PASSWORD_CHANGE")

    policy = get_settings(engine, user["tenantId"])
    if _password_expired(user, policy["passwordExpirationDays"]):
        raise unauthorized(EXPIRED_PASSWORD)
    try:
        assert_complies(password, policy)
    except ApiError:
        raise unauthorized(
            "Your password does not meet current tenant policy. Please reset your password."
        ) from None
    return _after_password(engine, settings, user, remember, context)


def _challenge(settings, user: dict, kind: str, purpose: str, remember: bool = False) -> dict:
    return with_slug({
        "challengeType": kind,
        "challengeToken": challenge_token(settings.jwt_secret, user, purpose, remember),
        "userType": user["userType"],
    }, "tenantSlug", user["tenant"])


def _requires_2fa(policy: dict, role: dict | None) -> bool:
    if policy["require2FA"]:
        return True
    if os.environ.get("ENFORCE_PRIVILEGED_ROLE_2FA", "").strip().lower() != "true":
        return False
    name = ((role or {}).get("name") or "").strip().lower()
    return bool(name) and name in PRIVILEGED_ROLES


def _two_factor(engine, user_id) -> dict:
    """getOrCreateTwoFactorSetting."""
    with engine.begin() as conn:
        return repo.get_or_create_two_factor(conn, user_id)


def _save_two_factor(engine, row: dict, **changes) -> None:
    changes = {k: v for k, v in changes.items() if row[k] != v}
    if not changes:
        return
    with engine.begin() as conn:
        repo.update_two_factor(conn, row["id"], changes)


def _device_trusted(engine, user: dict, context: AuditContext) -> bool:
    if not user["tenantId"] or not context.trusted_device_token:
        return False
    with engine.begin() as conn:
        row = repo.find_trusted_device(conn, user["id"], user["tenantId"],
                                       security.sha256_hex(context.trusted_device_token))
        if (not row or row["expiresAt"] <= now_local()
                or row["userAgentHash"] != security.sha256_hex(context.user_agent or "")):
            return False
        repo.touch_trusted_device(conn, row["id"], now_local())
    return True


def _trust_device(engine, user: dict, context: AuditContext, remember: bool) -> tuple | None:
    if not remember or not user["tenantId"]:
        return None
    days = get_settings(engine, user["tenantId"])["rememberDeviceDays"]
    token = secrets.token_urlsafe(32)
    expires = now_local() + timedelta(days=days)
    with engine.begin() as conn:
        repo.insert_trusted_device(conn, user["id"], user["tenantId"], security.sha256_hex(token),
                                   security.sha256_hex(context.user_agent or ""), expires)
    return token, expires


def _signed_in(engine, settings, user: dict, context, mfa: bool = False,
               trusted: tuple | None = None, extra: dict | None = None) -> dict:
    result = issue_access_token(engine, settings, user, context, mfa, trusted)
    with engine.begin() as conn:
        _activity(conn, user, context, "LOGIN",
                  {"challengeType": result["challengeType"], **(extra or {})})
    return result


def _after_password(engine, settings, user: dict, remember: bool, context) -> dict:
    """resolvePostPasswordChallenge."""
    if not user["tenantId"]:
        return _otp_challenge(engine, settings, user, "email", remember)
    policy = get_settings(engine, user["tenantId"])
    if _password_expired(user, policy["passwordExpirationDays"]):
        raise unauthorized(EXPIRED_PASSWORD)
    if _device_trusted(engine, user, context):
        # Remembered after a second factor, so this sign-in counts as having done one.
        return _signed_in(engine, settings, user, context, mfa=True,
                          extra={"trustedDevice": True})
    if not _requires_2fa(policy, user["role"]):
        return _signed_in(engine, settings, user, context)

    two_factor = _two_factor(engine, user["id"])
    if policy["allow2FAApp"] and two_factor["authenticatorEnabled"]:
        return _challenge(settings, user, "AUTH_APP_CHALLENGE", "AUTH_APP_LOGIN", remember)
    if policy["allow2FAEmail"]:
        channel = "sms" if policy["allow2FASMS"] else "email"
        return _otp_challenge(engine, settings, user, channel, remember)
    if policy["allow2FAApp"]:
        return _challenge(
            settings, user, "AUTH_APP_ENROLL_REQUIRED", "AUTH_APP_ENROLL", remember)
    if policy["allow2FASMS"]:
        return _otp_challenge(engine, settings, user, "sms", remember)
    raise unauthorized(
        "No valid two-factor authentication method is configured for this tenant policy."
        if policy["require2FA"] else
        "This role requires two-factor authentication. Ask an administrator to enable an"
        " authenticator app, SMS or email as a second factor."
    )


# One-time codes --------------------------------------------------------------

def _purpose(channel: str, remember: bool) -> str:
    base = "login_sms" if channel == "sms" else "login"
    return f"{base}_remember" if remember else base


def _purpose_state(purpose: str | None) -> tuple[str, bool]:
    if purpose in ("login_sms", "login_sms_remember"):
        return "sms", purpose == "login_sms_remember"
    return "email", purpose == "login_remember"


def _reached_issue_limit(engine, user_id, purposes) -> bool:
    # As in NestJS, the local time is compared with the UTC `createdAt`: on a server
    # east of UTC the limit never triggers.
    with engine.connect() as conn:
        count = repo.count_codes_since(conn, user_id, purposes,
                                       now_local() - timedelta(minutes=15))
    return count >= 5


def _retire(conn, user_id, purposes) -> None:
    repo.retire_codes(conn, user_id, purposes)


def _insert_code(engine, user_id, code_hash: str, minutes: int, purpose: str) -> None:
    with engine.begin() as conn:
        repo.insert_code(conn, user_id, code_hash, now_local() + timedelta(minutes=minutes),
                         purpose)


def _log_dev_code(purpose: str, email: str, code: str) -> None:
    # Off unless a developer asks for it, and never in production.
    if os.environ.get("NODE_ENV") != "production" and os.environ.get("DEV_SHOW_OTP") == "true":
        logger.warning("[DEV OTP] purpose=%s email=%s otp=%s", purpose, email, code)


def _save_login_code(engine, settings, user_id, code: str, channel: str, remember: bool) -> None:
    _insert_code(engine, user_id, security.hash_code(settings.jwt_secret, user_id, code), 10,
                 _purpose(channel, remember))


def _email_code(engine, settings, user: dict, remember: bool) -> tuple[str, str]:
    code = security.generate_code()
    try:
        mail.send_template(engine, user["email"], "auth_login_otp",
                           {"otp": code, "otpExpiryMinutes": 10}, user["tenantId"])
    except Exception as error:
        logger.error("Login code could not be emailed to user %s: %s", user["id"],
                     type(error).__name__)
        raise ApiError(
            503,
            "We could not send your verification code right now. Please try again in a moment.",
        ) from None
    _save_login_code(engine, settings, user["id"], code, "email", remember)
    _log_dev_code("login", user["email"], code)
    return "email", "A verification code has been sent to your registered email."


def _indian_mobile(value: str | None) -> str | None:
    digits = "".join(c for c in value or "" if "0" <= c <= "9")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 10 and digits[0] in "6789" else None


def _fallback_code() -> str | None:
    # A fixed code is a back door: it needs an explicit opt-in, not just "not production".
    if os.environ.get("NODE_ENV") == "production" or os.environ.get("ALLOW_FALLBACK_OTP") != "true":
        return None
    value = os.environ.get("PATIENT_MOBILE_FALLBACK_OTP", "").strip()
    return value if len(value) == 6 and value.isascii() and value.isdigit() else None


def _sms_code(engine, settings, user: dict, remember: bool) -> tuple[str, str]:
    """SMS, else WhatsApp, else email or the development code; never pretend it was sent."""
    with engine.connect() as conn:
        phone = repo.profile_phone(conn, user["id"])
    mobile = _indian_mobile(phone)
    masked = f"+91 ******{mobile[-4:]}" if mobile else None
    if mobile and user["tenantId"]:
        code = security.generate_code()
        via = send_one_time_code(
            engine, user["tenantId"], f"+91{mobile}",
            f"{code} is your Klinivate sign-in verification code. It expires in 10 minutes."
            " Do not share it with anyone.",
        )
        if via:
            _save_login_code(engine, settings, user["id"], code, "sms", remember)
            _log_dev_code("login", masked, code)
            how = "on WhatsApp" if via == "whatsapp" else "by SMS"
            return "sms", f"A verification code has been sent {how} to {masked}."

    if user["tenantId"] and get_settings(engine, user["tenantId"])["allow2FAEmail"]:
        _email_code(engine, settings, user, remember)
        missing = ("SMS is not set up for this clinic" if mobile
                   else "There is no mobile number on your profile")
        return "email", (f"{missing}, so your verification code was sent to your registered"
                         " email instead.")

    fallback = _fallback_code()
    if fallback:
        _save_login_code(engine, settings, user["id"], fallback, "sms", remember)
        logger.warning("Staff sign-in code for user %s fell back to the development code",
                       user["id"])
        return "sms", ("SMS is not set up for this clinic yet. Enter the default verification"
                       " code to continue.")
    raise ApiError(503, (
        "SMS is not set up for this clinic, so a verification code cannot be sent. Ask your"
        " administrator to set up SMS or WhatsApp, or to allow another sign-in method."
        if mobile else
        "There is no mobile number on your profile to send a verification code to. Ask your"
        " administrator to add one."
    ))


def _issue_login_code(engine, settings, user: dict, channel: str,
                      remember: bool) -> tuple[str, str]:
    if _reached_issue_limit(engine, user["id"], LOGIN_PURPOSES):
        raise ApiError(
            429,
            "Too many verification codes have been requested for this account. Please wait a"
            " few minutes and try again.",
        )
    with engine.begin() as conn:
        _retire(conn, user["id"], LOGIN_PURPOSES)
    send = _sms_code if channel == "sms" else _email_code
    return send(engine, settings, user, remember)


def _otp_challenge(engine, settings, user: dict, channel: str, remember: bool) -> dict:
    channel, message = _issue_login_code(engine, settings, user, channel, remember)
    result = with_slug({
        "challengeType": "SMS_OTP_CHALLENGE" if channel == "sms" else "EMAIL_OTP_CHALLENGE",
        "message": message,
        "userId": user["id"],
        "userType": user["userType"],
    }, "tenantSlug", user["tenant"])
    result["tenantStatus"] = user["tenant"]["status"] if user["tenant"] else None
    result["requiresPaymentGate"] = False
    return result


def _find_code(conn, settings, user_id, code: str, purposes):
    # The bare code matches only rows written before codes were hashed.
    codes = [security.hash_code(settings.jwt_secret, user_id, code), code]
    return repo.find_code(conn, user_id, codes, purposes)


def _code_failure(engine, key: str, user_id, purposes) -> None:
    if _code_attempts.fail(key):
        with engine.begin() as conn:
            _retire(conn, user_id, purposes)


def verify_otp(engine, settings, user_id: str, code: str, context) -> dict:
    key = f"{user_id}:login"
    _assert_not_locked(_code_attempts, key, "Too many incorrect codes.",
                       "Please sign in again to get a new code.")
    with engine.connect() as conn:
        otp = _find_code(conn, settings, user_id, code, LOGIN_PURPOSES)
    if not otp:
        _code_failure(engine, key, user_id, LOGIN_PURPOSES)
        raise bad_request("Invalid or expired OTP")
    if now_local() > otp["expiresAt"]:
        raise bad_request("OTP has expired")
    with engine.begin() as conn:
        repo.mark_code_used(conn, otp["id"])
        user = repo.user_by_id(conn, user_id)
    _code_attempts.clear(key)
    if not user or not user["isActive"]:
        raise unauthorized("Your account is inactive.")
    _, remember = _purpose_state(otp["purpose"])
    trusted = _trust_device(engine, user, context, remember)
    return _signed_in(engine, settings, user, context, mfa=True, trusted=trusted)


def resend_otp(engine, settings, user_id: str, requested: str | None) -> dict:
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user_id)
        if not user or not user["isActive"]:
            raise bad_request("Invalid OTP session")
        previous = repo.latest_unused_code(conn, user_id, LOGIN_PURPOSES)
    # Only a sign-in that passed the password, recently, may be resent.
    if not previous or (
        now_utc().replace(tzinfo=None) - previous["createdAt"] > timedelta(minutes=30)):
        raise bad_request("Your verification session has expired. Please sign in again.")
    previous_channel, remember = _purpose_state(previous["purpose"])
    channel = requested or previous_channel
    if user["tenantId"]:
        policy = get_settings(engine, user["tenantId"])
        allowed = (policy["allow2FASMS"] if channel == "sms"
                   else policy["allow2FAEmail"] or previous_channel == "email")
        if not allowed:
            name = "SMS" if channel == "sms" else "Email"
            raise bad_request(f"{name} verification is not enabled for this tenant policy.")
    channel, message = _issue_login_code(engine, settings, user, channel, remember)
    return {"channel": channel, "message": message}


def password_policy(engine, tenant_slug: str | None) -> dict:
    slug = (tenant_slug or "").strip().lower()
    with engine.connect() as conn:
        tenant_id = repo.policy_tenant_id(conn, slug)
    if not tenant_id:
        return {**DEFAULT_POLICY, "preventPasswordReuseCount": 0}
    row = get_settings(engine, tenant_id)
    return {
        **{key: row[key] for key in DEFAULT_POLICY},
        "allowedSpecialChars": row["allowedSpecialChars"] or "",
        "preventPasswordReuseCount": row["preventPasswordReuseCount"] or 0,
    }


# Authenticator app -----------------------------------------------------------

def _assert_totp(settings, user_id, sealed: str, code: str) -> None:
    key = f"{user_id}:totp"
    _assert_not_locked(_code_attempts, key, "Too many incorrect authenticator codes.")
    if not security.verify_totp(security.decrypt_secret(settings.jwt_secret, sealed), code):
        _code_attempts.fail(key)
        raise bad_request("Invalid authenticator code.")
    _code_attempts.clear(key)


def _existing_two_factor(engine, user_id) -> dict | None:
    with engine.connect() as conn:
        return repo.find_two_factor(conn, user_id)


def start_enrollment(engine, settings, token: str) -> dict:
    payload = verify_challenge(settings.jwt_secret, token,
                               ("AUTH_APP_ENROLL", "AUTH_APP_ENROLL_VERIFY"))
    with engine.connect() as conn:
        user = repo.user_by_id(conn, payload["sub"])
    if not user:
        raise unauthorized("User not found for enrollment")
    row = _two_factor(engine, user["id"])
    secret = security.generate_totp_secret()
    _save_two_factor(
        engine, row,
        authenticatorSecret=security.encrypt_secret(settings.jwt_secret, secret),
        pendingAuthenticatorSecret=None, authenticatorEnabled=False,
    )
    return {
        "challengeToken": challenge_token(
            settings.jwt_secret, user, "AUTH_APP_ENROLL_VERIFY",
            payload.get("rememberDevice") is True),
        "secret": secret,
        "otpauthUri": security.otpauth_uri(user["email"], secret),
    }


def _finish_authenticator(engine, settings, payload: dict, context) -> dict:
    # As in NestJS, `isActive` is not re-checked here.
    with engine.connect() as conn:
        user = repo.user_by_id(conn, payload["sub"])
    if not user:
        raise unauthorized("User not found")
    trusted = _trust_device(engine, user, context, bool(payload.get("rememberDevice")))
    return _signed_in(engine, settings, user, context, mfa=True, trusted=trusted)


def verify_authenticator(engine, settings, token: str, code: str, context) -> dict:
    payload = verify_challenge(settings.jwt_secret, token, ("AUTH_APP_LOGIN",))
    row = _existing_two_factor(engine, payload["sub"])
    if not row or not row["authenticatorSecret"] or not row["authenticatorEnabled"]:
        raise bad_request("Authenticator app is not configured.")
    _assert_totp(settings, payload["sub"], row["authenticatorSecret"], code)
    return _finish_authenticator(engine, settings, payload, context)


def verify_enrollment(engine, settings, token: str, code: str, context) -> dict:
    payload = verify_challenge(settings.jwt_secret, token, ("AUTH_APP_ENROLL_VERIFY",))
    row = _existing_two_factor(engine, payload["sub"])
    if not row or not row["authenticatorSecret"]:
        raise bad_request("Authenticator enrollment is not initialized.")
    _assert_totp(settings, payload["sub"], row["authenticatorSecret"], code)
    _save_two_factor(engine, row, authenticatorEnabled=True, pendingAuthenticatorSecret=None)
    return _finish_authenticator(engine, settings, payload, context)


def authenticator_status(engine, user_id) -> dict:
    row = _existing_two_factor(engine, user_id)
    return {"enabled": bool(row and row["authenticatorEnabled"])}


def start_change(engine, settings, user_id) -> dict:
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user_id)
    if not user:
        raise bad_request("User not found")
    row = _two_factor(engine, user["id"])
    secret = security.generate_totp_secret()
    _save_two_factor(
        engine, row,
        pendingAuthenticatorSecret=security.encrypt_secret(settings.jwt_secret, secret),
    )
    return {"secret": secret, "otpauthUri": security.otpauth_uri(user["email"], secret)}


def verify_change(engine, settings, user_id, code: str) -> dict:
    row = _existing_two_factor(engine, user_id)
    if not row or not row["pendingAuthenticatorSecret"]:
        raise bad_request("Authenticator setup is not initialized.")
    _assert_totp(settings, user_id, row["pendingAuthenticatorSecret"], code)
    _save_two_factor(
        engine, row, authenticatorSecret=row["pendingAuthenticatorSecret"],
        pendingAuthenticatorSecret=None, authenticatorEnabled=True,
    )
    return {"enabled": True}


def disable_authenticator(engine, user_id) -> dict:
    row = _two_factor(engine, user_id)
    _save_two_factor(engine, row, authenticatorEnabled=False, authenticatorSecret=None,
                     pendingAuthenticatorSecret=None)
    return {"enabled": False}


# Passwords -------------------------------------------------------------------

def forgot_password(engine, settings, email: str, current_tenant, defer) -> dict:
    """The same answer whatever happens, so it cannot tell who has an account."""
    for user in _accounts(engine, email, current_tenant):
        if not user["isActive"] or user["userType"] == "PATIENT":
            continue
        if _reached_issue_limit(engine, user["id"], (RESET,)):
            logger.warning("Password reset code not sent for user %s: issue limit", user["id"])
            continue
        with engine.begin() as conn:
            _retire(conn, user["id"], (RESET,))
        code = security.generate_code()
        _insert_code(engine, user["id"],
                     security.hash_code(settings.jwt_secret, user["id"], code), 15, RESET)
        _log_dev_code(RESET, user["email"], code)
        defer(_send_reset, engine, user, code)
    return {"message": FORGOT_MESSAGE}


def _send_reset(engine, user: dict, code: str) -> None:
    try:
        mail.send_template(engine, user["email"], "auth_password_reset_otp",
                           {"otp": code, "otpExpiryMinutes": 15}, user["tenantId"])
    except Exception as error:
        logger.error("Password reset code could not be delivered to user %s: %s", user["id"],
                     type(error).__name__)


def _assert_not_reused(engine, user_id, new: str, current_hash: str, count: int | None) -> None:
    if not count or count < 1:
        return
    with engine.connect() as conn:
        history = repo.password_history(conn, user_id, count)
    for stored in (current_hash, *history):
        if verify_strict(stored, new):
            raise bad_request(f"You cannot reuse your last {count} passwords.")


def _check_new_password(engine, user: dict, new: str) -> None:
    if not user["tenantId"]:
        return
    policy = get_settings(engine, user["tenantId"])
    assert_complies(new, policy)
    _assert_not_reused(engine, user["id"], new, user["password"],
                       policy["preventPasswordReuseCount"])


def _set_password(conn, user: dict, new: str, clear_flag: bool) -> None:
    repo.insert_password_history(conn, user["id"], user["password"])
    repo.update_password(conn, user["id"], hash_password(new), now_local(), clear_flag)


def _replace_with_proof(engine, user: dict, new: str, source: str, context) -> None:
    """For a proven mailbox: retires every proof and ends every session."""
    _check_new_password(engine, user, new)
    with engine.begin() as conn:
        _retire(conn, user["id"], PASSWORD_GRANTING)
        _set_password(conn, user, new, clear_flag=True)
        _activity(conn, user, context, "PASSWORD_CHANGE", {"source": source})
        sessions.revoke_all(conn, user_id=user["id"], reason="password_reset", actor=user,
                            context=context)


def reset_password(engine, settings, email: str, code: str, new: str, current_tenant,
                   context) -> dict:
    accounts = [
        a for a in _accounts(engine, email, current_tenant)
        if a["isActive"] and a["userType"] != "PATIENT"
    ]
    if not accounts:
        raise bad_request(INVALID_RESET)
    for account in accounts:
        _assert_not_locked(_code_attempts, f"{account['id']}:{RESET}",
                           "Too many incorrect codes.", "Please request a new code.")
    user = otp = None
    with engine.connect() as conn:
        for account in accounts:
            otp = _find_code(conn, settings, account["id"], code, (RESET,))
            if otp:
                user = account
                break
    if not user:
        for account in accounts:
            _code_failure(engine, f"{account['id']}:{RESET}", account["id"], (RESET,))
        raise bad_request(INVALID_RESET)
    if now_local() > otp["expiresAt"]:
        raise bad_request("OTP has expired")
    _replace_with_proof(engine, user, new, "reset-password", context)
    _code_attempts.clear(f"{user['id']}:{RESET}")
    return {"message": "Password has been reset successfully"}


def setup_password(engine, token: str, new: str, request_slug: str | None, context) -> dict:
    with engine.connect() as conn:
        otp = repo.find_setup_code(conn, security.sha256_hex(token), SETUP)
        user = repo.user_by_id(conn, otp["userId"]) if otp else None
    tenant = user["tenant"] if user else None
    # One answer for every way a link can be wrong, so it reveals nothing.
    if (not user or not user["isActive"] or user["userType"] == "PATIENT" or not tenant
            or not request_slug or tenant["slug"] != request_slug.strip().lower()
            or now_local() > otp["expiresAt"]):
        raise bad_request(INVALID_LINK)
    _replace_with_proof(engine, user, new, "account-setup", context)
    return {"email": user["email"]}


def _assert_current_password(user: dict, password: str) -> None:
    key = f"{user['id']}:current_password"
    _assert_not_locked(_password_attempts, key, "Too many incorrect password attempts.")
    if not verify_password(user["password"], password):
        _password_attempts.fail(key)
        raise bad_request("Current password is incorrect")
    _password_attempts.clear(key)


def _change(engine, user: dict, current: str, new: str, source: str, clear_flag: bool,
            keep_session, context) -> None:
    _assert_current_password(user, current)
    if current == new:
        raise bad_request("New password must be different from current password")
    _check_new_password(engine, user, new)
    with engine.begin() as conn:
        _set_password(conn, user, new, clear_flag)
        _retire(conn, user["id"], PASSWORD_GRANTING)
        _activity(conn, user, context, "PASSWORD_CHANGE", {"source": source})
        sessions.revoke_all(conn, user_id=user["id"], reason="password_change", actor=user,
                            context=context, except_id=keep_session)


def change_password(engine, user_id, current: str, new: str, session_id, context) -> dict:
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user_id)
    if not user:
        raise bad_request("User not found")
    _change(engine, user, current, new, "change-password", False, session_id, context)
    return {"updated": True}


def complete_initial_change(engine, settings, token: str, current: str, new: str,
                            context) -> dict:
    payload = verify_challenge(settings.jwt_secret, token, ("INITIAL_PASSWORD_CHANGE",))
    with engine.connect() as conn:
        user = repo.user_by_id(conn, payload["sub"])
    if not user:
        raise unauthorized("User not found")
    if not user["mustChangePassword"]:
        raise bad_request("Initial password change is not required for this account.")
    _change(engine, user, current, new, "initial-password-change", True, None, context)
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user["id"])
    if not user:
        raise unauthorized("User not found")
    return _after_password(engine, settings, user, False, context)


def logout(engine, user_id, session_id, context) -> None:
    with engine.begin() as conn:
        user = repo.user_by_id(conn, user_id)
        if not user:
            return
        revoked = bool(session_id) and sessions.revoke_session(
            conn, session_id=session_id, owner_id=user["id"], reason="logout", actor=user,
            context=context, write_audit=False,
        ) > 0
        _activity(conn, user, context, "LOGOUT",
                  {"loggedOut": True, "sessionRevoked": revoked, "sessionId": session_id})
