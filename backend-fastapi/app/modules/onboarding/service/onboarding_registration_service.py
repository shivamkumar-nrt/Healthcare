"""Self-signup up to the verified clinic. Port of the first half of OnboardingService."""

import hashlib
import hmac
import logging
import math
import re
import secrets
import uuid
from datetime import datetime

from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from app.core import (
    lifecycle_notifications,
    mail,
    passwords,
    predefined_roles,
    tenant_bootstrap,
)
from app.core.clock import iso
from app.common.filters.errors import ApiError, bad_request
from app.core.user_email import is_user_email_taken
from app.modules.onboarding.repository import onboarding_repository as repo
from app.modules.onboarding.service import onboarding_token_service as tokens
from app.modules.onboarding.entity.onboarding_entity import (
    CODE_TTL,
    MAX_ATTEMPTS,
    NO_SELECTION,
    REGISTRATIONS,
    RESEND_COOLDOWN,
    SLUG_TAKEN,
)

logger = logging.getLogger("klinivate")

def _digest(secret: str, verification_token: str, code: str) -> str:
    """Keyed, so someone who can only read the database cannot try all six-digit codes."""
    return hmac.new(secret.encode(), f"{verification_token}:{code}".encode(),
                    hashlib.sha256).hexdigest()


def _decode_stored(stored: str | None) -> tuple[int, str] | None:
    parts = (stored or "").split(":")
    if (len(parts) != 3 or parts[0] != "sha256" or not parts[1].isdigit()
            or not re.fullmatch("[0-9a-f]{64}", parts[2])):
        return None
    return int(parts[1]), parts[2]


def resend_available_at(expires_at: datetime) -> datetime:
    return expires_at - CODE_TTL + RESEND_COOLDOWN


def _new_code(secret: str, verification_token: str) -> tuple[str, str, datetime]:
    """The code, its stored form and its expiry."""
    code = str(secrets.randbelow(900_000) + 100_000)
    stored = f"sha256:0:{_digest(secret, verification_token, code)}"
    return code, stored, tokens.now_ms() + CODE_TTL


def _deliver_code(engine: Engine, email: str, code: str) -> None:
    try:
        mail.send_template(engine, email, "onboarding_email_verification",
                           {"otp": code, "otpExpiryMinutes": 10})
    except Exception as error:  # the person cannot continue without it, so they are told
        logger.error("Signup code could not be delivered: %s", type(error).__name__)
        raise ApiError(503, "We could not send the verification code right now."
                            " Please try again in a moment.") from None


def _assert_slug_available(conn, slug: str) -> None:
    row = repo.one(conn, "tenants", deleted_too=True, slug=slug)
    if row and row["deletedAt"]:
        raise bad_request(
            "This subdomain belongs to a deleted clinic and cannot be reused. Please choose"
            " another subdomain or contact Klinivate support."
        )
    if row:
        raise bad_request(SLUG_TAKEN)


def _assert_email_available(conn, email: str) -> None:
    if is_user_email_taken(conn, email=email, user_type="TENANT", tenant_id=None):
        raise bad_request("Email already exists.")


def _by_token(conn, verification_token: str) -> dict:
    row = repo.one(conn, REGISTRATIONS, verificationToken=verification_token)
    if not row:
        raise bad_request("Invalid verification session.")
    return row


def initiate(engine: Engine, settings, dto: dict) -> dict:
    email = dto["email"].strip().lower()
    slug = dto["slug"].strip().lower()
    if slug in ("admin", "www"):
        raise bad_request("This slug is reserved and cannot be used.")
    violation = passwords.policy_violation(dto["password"], passwords.DEFAULT_POLICY)
    if violation:
        raise bad_request(violation)

    with engine.connect() as conn:
        _assert_slug_available(conn, slug)
        _assert_email_available(conn, email)

    password_hash = passwords.hash_password(dto["password"])
    verification_token = str(uuid.uuid4())
    code, stored, expires_at = _new_code(settings.jwt_secret, verification_token)

    with engine.connect() as conn:
        existing = (repo.one(conn, REGISTRATIONS, email=email)
                    or repo.one(conn, REGISTRATIONS, slug=slug))
        if existing and existing["tenantId"]:
            tenant = repo.one(conn, "tenants", deleted_too=True, id=existing["tenantId"])
            if tenant and tenant["deletedAt"]:
                raise bad_request(
                    "This email was used to register a clinic that has since been deleted."
                    " Please contact Klinivate support, or sign up with a different email."
                )
            raise bad_request("Onboarding already completed for this registration.")

    values = {
        "verificationToken": verification_token,
        "facilityName": dto["facilityName"].strip(),
        "slug": slug,
        "firstName": dto["firstName"].strip(),
        "lastName": dto["lastName"].strip(),
        "email": email,
        "phone": dto["phone"].strip(),
        "passwordHash": password_hash,
        "verificationCode": stored,
        "verificationCodeExpiresAt": expires_at,
        "emailVerifiedAt": None,
        "tenantId": None,
        "userId": None,
        "paymentStatus": "not_started",
        "paymentProviderPaymentId": None,
        "paymentVerifiedAt": None,
        "paymentFailureReason": None,
        "paymentRecoveryStatus": "not_needed",
    }
    try:
        with engine.begin() as conn:
            if existing:  # a re-attempt replaces the pending row
                repo.save(conn, REGISTRATIONS, existing,
                           {**values, **NO_SELECTION})
            else:
                repo.insert(conn, REGISTRATIONS, values)
    except IntegrityError as error:
        if not repo.is_unique_violation(error):
            raise
        raise bad_request(
            "This subdomain or email is already being used by another signup in progress."
        ) from None

    _deliver_code(engine, email, code)
    return {"verificationToken": verification_token, "email": email,
            "expiresAt": iso(expires_at),
            "resendAvailableAt": iso(resend_available_at(expires_at))}


def resend_code(engine: Engine, settings, dto: dict) -> dict:
    with engine.connect() as conn:
        registration = _by_token(conn, dto["verificationToken"])
    if registration["emailVerifiedAt"] or registration["tenantId"]:
        raise bad_request("This email address is already verified.")
    wait = (resend_available_at(registration["verificationCodeExpiresAt"])
            - datetime.now()).total_seconds()
    if wait > 0:
        raise ApiError(429, f"Please wait {math.ceil(wait)} seconds before requesting a new code.")

    code, stored, expires_at = _new_code(settings.jwt_secret, registration["verificationToken"])
    with engine.begin() as conn:
        repo.save(conn, REGISTRATIONS, registration,
                   {"verificationCode": stored, "verificationCodeExpiresAt": expires_at})
    _deliver_code(engine, registration["email"], code)
    return {"email": registration["email"], "expiresAt": iso(expires_at),
            "resendAvailableAt": iso(resend_available_at(expires_at))}


def _assert_code_matches(engine: Engine, secret: str, registration: dict, code: str) -> None:
    if datetime.now() > registration["verificationCodeExpiresAt"]:
        raise bad_request("Verification code has expired. Request a new code.")
    decoded = _decode_stored(registration["verificationCode"])
    if not decoded:
        raise bad_request("This code is no longer valid. Request a new code.")
    attempts, digest = decoded
    if attempts >= MAX_ATTEMPTS:
        raise bad_request("Too many incorrect attempts. Request a new code.")
    if hmac.compare_digest(digest, _digest(secret, registration["verificationToken"], code)):
        return

    attempts += 1
    # Matched on the old value: a resend in the meantime must not be charged.
    with engine.begin() as conn:
        repo.update_where(
            conn, REGISTRATIONS,
            {"verificationCode": f"sha256:{attempts}:{digest}"},
            {"id": registration["id"], "verificationCode": registration["verificationCode"]},
        )
    remaining = MAX_ATTEMPTS - attempts
    if remaining <= 0:
        raise bad_request("Too many incorrect attempts. Request a new code.")
    noun = "attempt" if remaining == 1 else "attempts"
    raise bad_request(f"Invalid verification code. {remaining} {noun} left.")


def _verified(settings, user_id, tenant_id, slug: str) -> dict:
    return {"onboardingToken": tokens.create_token(settings.jwt_secret, user_id, tenant_id),
            "tenantSlug": slug}


def _create_clinic(engine: Engine, conn, registration: dict) -> tuple:
    name = registration["facilityName"]
    tenant_id = repo.insert(conn, "tenants", {
        "name": name, "slug": registration["slug"], "type": "medical", "planId": None,
        "status": "pending_plan_selection",
    })
    repo.insert(conn, "tenant_profiles", {
        "tenantId": tenant_id, "industry": "Healthcare", "country": "India",
        "billingEmail": registration["email"], "notes": None,
    })
    tenant_bootstrap.create_tenant_hq_branch(
        conn, tenant_id, name=name, email=registration["email"], phone=registration["phone"],
        manager_name=f"{registration['firstName']} {registration['lastName']}".strip(),
        country="India",
    )
    tenant_bootstrap.insert_default_payment_gateway_settings(conn, tenant_id)
    tenant_bootstrap.ensure_system_medical_masters_seeded(conn)

    roles = predefined_roles.create_tenant_predefined_roles(conn, tenant_id)
    role = predefined_roles.find_tenant_admin_role(roles)
    if not role:
        raise bad_request("Tenant admin role bootstrap failed.")
    user_id = repo.insert(conn, "users", {
        "email": registration["email"], "password": registration["passwordHash"],
        "userType": "TENANT", "isActive": True, "mustChangePassword": False,
        "isTenantOwner": True, "tenantId": tenant_id, "roleId": role["id"],
    })
    repo.insert(conn, "user_profiles", {
        "userId": user_id, "firstName": registration["firstName"],
        "lastName": registration["lastName"], "phoneNumber": registration["phone"],
    })
    repo.save(conn, REGISTRATIONS, registration, {
        "emailVerifiedAt": tokens.now_ms(), "tenantId": tenant_id, "userId": user_id,
    })
    emails = lifecycle_notifications.tenant_registered(engine, conn, tenant_id, name)
    return user_id, tenant_id, emails


def verify_email(engine: Engine, settings, dto: dict) -> dict:
    with engine.connect() as conn:
        registration = _by_token(conn, dto["verificationToken"])
    if registration["tenantId"] and registration["userId"]:
        return _verified(settings, registration["userId"], registration["tenantId"],
                         registration["slug"])

    _assert_code_matches(engine, settings.jwt_secret, registration, dto["code"])
    with engine.connect() as conn:
        _assert_slug_available(conn, registration["slug"])
        _assert_email_available(conn, registration["email"])

    try:
        with engine.begin() as conn:
            user_id, tenant_id, emails = _create_clinic(engine, conn, registration)
    except IntegrityError as error:
        if not repo.is_unique_violation(error):
            raise
        # A second submit of the same code, or another signup taking the slug first.
        if repo.is_unique_violation(error, "tenants"):
            with engine.connect() as conn:
                current = repo.one(conn, REGISTRATIONS,
                                    verificationToken=registration["verificationToken"])
            if current and current["tenantId"] and current["userId"]:
                return _verified(settings, current["userId"], current["tenantId"],
                                 current["slug"])
            raise bad_request(SLUG_TAKEN) from None
        raise bad_request(
            "This subdomain or email has just been taken. Please start the signup again."
        ) from None
    lifecycle_notifications.send_emails(engine, emails)
    return _verified(settings, user_id, tenant_id, registration["slug"])


def details(registration: dict) -> dict:
    keys = ("facilityName", "slug", "firstName", "lastName", "email", "phone")
    return {key: registration[key] for key in keys}


def session(engine: Engine, settings, dto: dict) -> dict:
    with engine.connect() as conn:
        registration = _by_token(conn, dto["verificationToken"])
    token = None
    if registration["tenantId"] and registration["userId"]:
        token = tokens.create_token(settings.jwt_secret, registration["userId"],
                                   registration["tenantId"])
    expires_at = registration["verificationCodeExpiresAt"]
    return {
        "verificationToken": registration["verificationToken"],
        "tenantSlug": registration["slug"],
        "expiresAt": iso(expires_at),
        "resendAvailableAt": iso(resend_available_at(expires_at)),
        "emailVerified": bool(registration["emailVerifiedAt"]),
        "onboardingToken": token,
        "registration": details(registration),
    }
