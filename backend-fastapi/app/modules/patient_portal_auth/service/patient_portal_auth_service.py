"""Patient portal sign-in. Port of patient-auth.service.ts."""

import logging
import os
import re
import threading
import time
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Request
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from app.core import mail
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.clock import now_local
from app.common.filters.errors import ApiError, bad_request, unauthorized
from app.core.one_time_code import send_one_time_code
from app.core.passwords import hash_password, verify_password
from app.modules.auth.service import auth_security_service as security
from app.modules.patient_portal_auth.repository import patient_portal_auth_repository as repo
from app.modules.patient_portal_auth.entity.patient_portal_auth_entity import CODE_LIMIT, TOKEN_TYPE, TTL_MINUTES
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import tenant_slug, with_asset_scope
from app.modules.patients.service import patients_files_service as files
from app.modules.patients.service import patients_service as patients
from app.modules.patients.service.patients_mapper_service import day

logger = logging.getLogger("klinivate")

RECOVERY_MESSAGE = ("If that email address is in our database, we will send you an email to"
                    " recover your account.")
SETUP_MESSAGE = ("If that email address can set up a patient password, we will send you a"
                 " verification code.")
PHONE_CODE_MESSAGE = ("If this mobile number is registered with a clinic, we have sent it a"
                      " verification code.")
INVALID_IDENTIFIER = "Enter a valid 10-digit mobile number or an email address."
MOBILE_NOT_REGISTERED = ("This mobile number is not registered with the clinic. Please ask the"
                         " clinic reception to register you, then try again.")
EMAIL_NOT_REGISTERED = ("This email is not registered with the clinic. Please ask the clinic"
                        " reception to add it to your record, or use your mobile number.")
ALREADY_SET = ('A password is already set for this account. Use "Forgot password" to change'
               " it.")
ALREADY_SET_ON_FINISH = ("Password is already set for this patient account. Use forgot password"
                         " instead.")
TOO_MANY = "Too many OTP attempts. Please wait and try again."
INACTIVE_MESSAGE = "This patient account is inactive. Please contact your clinic."
SETUP_REQUIRED = {
    "challengeType": "PASSWORD_SETUP_REQUIRED",
    "message": "Password setup is required for this patient account before you can login.",
}

_attempts: dict[str, tuple[int, float]] = {}  # key -> (failures, locked until)
_attempts_lock = threading.Lock()


# -- lookups -------------------------------------------------------------------

def _one(engine: Engine, where: str, params: dict) -> dict | None:
    with engine.connect() as conn:
        found = repo.find_patients(conn, where, params)
    return found[0] if found else None


def by_id(engine: Engine, patient_id: str) -> dict | None:
    return _one(engine, "id = CAST(:id AS uuid)", {"id": patient_id})


def _by_email(engine: Engine, email: str) -> dict | None:
    return _one(engine, '"normalizedEmail" = :e', {"e": email.strip().lower()})


def _family(engine: Engine, mobile: str) -> list[dict]:
    """Everyone on the number: the account holder first, then by registration."""
    with engine.connect() as conn:
        found = repo.find_patients(conn, '"normalizedPhone" = ANY(:phones)',
                          {"phones": [mobile, f"91{mobile}", f"0{mobile}"]})
    return sorted(found, key=lambda p: (p["familyRelation"] or "Self") != "Self")


def to_mobile(value: str | None) -> str | None:
    digits = re.sub(r"[^0-9]", "", value or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if re.fullmatch(r"[6-9][0-9]{9}", digits) else None


def _masked(mobile: str) -> str:
    return f"+91 ******{mobile[-4:]}"


# -- session -------------------------------------------------------------------

def session_patient(patient: dict, tenant_id: str | None = None) -> dict:
    scope = tenant_id or next(iter(patient["tenantIds"]), None)
    return {
        "id": patient["id"],
        "patientNumber": patient["patientNumber"],
        "fullName": patient["fullName"],
        "email": patient["email"],
        "phone": patient["phone"],
        "gender": patient["gender"],
        "dateOfBirth": day(patient["dateOfBirth"]),
        "avatarUrl": with_asset_scope(patient["avatar"], scope),
    }


def _assert_active(patient: dict) -> None:
    if patient["status"] == "INACTIVE":
        raise unauthorized(INACTIVE_MESSAGE)


def _login_success(request: Request, patient: dict) -> dict:
    _assert_active(patient)
    now = int(datetime.now(UTC).timestamp())
    token = jwt.encode(
        {"sub": patient["id"], "email": patient["email"], "type": "PATIENT",
         "iat": now, "exp": now + 7 * 24 * 3600},
        request.app.state.settings.jwt_secret, algorithm="HS256")
    return {"challengeType": "LOGIN_SUCCESS", "access_token": token,
            "patient": session_patient(patient)}


def _audit(request: Request, patient_id: str, action: str, extra: dict | None = None) -> None:
    with request.app.state.engine.begin() as conn:
        log_activity(conn, request, User(patient_id, "PATIENT", None), action, "patient_auth",
                     patient_id, None, {"patientId": patient_id, **(extra or {})})


def _outcome(request, patient_id, action, purpose, outcome, reason) -> None:
    _audit(request, patient_id, action,
           {"purpose": purpose, "outcome": outcome, "reason": reason})


# -- backoff -------------------------------------------------------------------

def _assert_backoff(subject: str, purpose: str) -> None:
    state = _attempts.get(f"{subject}:{purpose}")
    if state and state[1] > time.monotonic():
        raise bad_request(TOO_MANY)


def _failed(subject: str, purpose: str) -> None:
    key = f"{subject}:{purpose}"
    with _attempts_lock:
        count = _attempts.get(key, (0, 0))[0] + 1
        wait = min(30 * 2 ** (count - 5), 300) if count >= 5 else 0
        _attempts[key] = (count, time.monotonic() + wait if wait else 0)


def _cleared(subject: str, purpose: str) -> None:
    _attempts.pop(f"{subject}:{purpose}", None)


# -- tenants -------------------------------------------------------------------

def _auto_link_tenant(engine: Engine, slug: str | None) -> str | None:
    slug = (slug or "").strip().lower()
    if not slug or slug == "admin":
        return None
    with engine.connect() as conn:
        row = repo.find_tenant_by_slug(conn, slug)
    if (not row or row["status"] != "active" or row["slug"].lower() == "admin"
            or row["type"].lower() == "admin"):
        return None
    return str(row["id"])


def ensure_link(engine: Engine, patient_id: str, tenant_id: str) -> None:
    """ensurePatientTenantLinkForTenant, the patient as actor: restores a removed link."""
    with engine.begin() as conn:
        row = repo.find_link(conn, patient_id, tenant_id)
        if not row:
            repo.insert_link(conn, patient_id, tenant_id)
        elif row["deletedAt"] or row["by"] != patient_id:
            repo.restore_link(conn, patient_id, row["id"])


def _link_from_host(request: Request, patient_id: str) -> str | None:
    engine = request.app.state.engine
    tenant_id = _auto_link_tenant(engine, tenant_slug(request))
    if tenant_id:
        ensure_link(engine, patient_id, tenant_id)
    return tenant_id


def _delivery_tenants(engine: Engine, members: list[dict], slug: str | None) -> list[str]:
    """Only clinics the patient belongs to may carry a code; the host clinic first."""
    linked = list(dict.fromkeys(t for m in members for t in m["tenantIds"]))
    host = _auto_link_tenant(engine, slug)
    if host and (not linked or host in linked):
        return [host, *(t for t in linked if t != host)]
    return linked


# -- one-time codes ------------------------------------------------------------

def _assert_within_limit(engine: Engine, patient_id: str, purpose: str) -> None:
    with engine.connect() as conn:
        issued = repo.count_recent_codes(conn, patient_id, purpose)
    if issued >= CODE_LIMIT:
        raise bad_request(TOO_MANY)


def _invalidate(conn: Connection, patient_id: str, purpose: str) -> None:
    repo.invalidate_codes(conn, patient_id, purpose)


def _insert_code(conn: Connection, secret: str, patient_id: str, code: str, purpose: str) -> str:
    return repo.insert_code(
        conn, security.hash_code(secret, patient_id, code), patient_id, purpose,
        now_local() + timedelta(minutes=TTL_MINUTES[purpose]))


def _consume(engine: Engine, otp_id) -> bool:
    with engine.begin() as conn:
        return repo.consume_code(conn, otp_id)


def _find_code(engine: Engine, pairs: list[tuple[str, str]], purpose: str) -> dict | None:
    with engine.connect() as conn:
        for patient_id, digest in pairs:
            row = repo.find_code(conn, patient_id, digest, purpose)
            if row:
                return row
    return None


def _email_code(engine: Engine, email: str, code: str, purpose: str, tenant_id) -> None:
    identifier = "auth_password_reset_otp" if purpose == "password_reset" else "auth_login_otp"
    mail.send_template(engine, email, identifier,
                       {"otp": code, "otpExpiryMinutes": 15 if purpose == "password_reset" else 10},
                       tenant_id)


def _challenge(request: Request, patient_id: str, email: str | None, purpose: str) -> dict:
    engine, secret = request.app.state.engine, request.app.state.settings.jwt_secret
    if not email:
        raise unauthorized("Patient account email is missing")
    _assert_within_limit(engine, patient_id, purpose)
    code = security.generate_code()
    with engine.begin() as conn:
        _invalidate(conn, patient_id, purpose)
        _insert_code(conn, secret, patient_id, code, purpose)
    owner = by_id(engine, patient_id)
    tenants = _delivery_tenants(engine, [owner] if owner else [], tenant_slug(request))
    try:
        _email_code(engine, email, code, purpose, next(iter(tenants), None))
    except Exception as error:
        logger.error("Patient code could not be emailed for %s: %s", patient_id,
                     type(error).__name__)
        raise ApiError(503, "We could not send the verification code right now. Please try"
                            " again in a moment.") from None
    return {"challengeType": "EMAIL_OTP_CHALLENGE", "patientId": patient_id,
            "message": "OTP sent to your email"}


def _verify(request: Request, patient_id: str, code: str, purpose: str, action: str,
            link: bool = False) -> dict:
    engine, secret = request.app.state.engine, request.app.state.settings.jwt_secret
    _assert_backoff(patient_id, purpose)
    otp = _find_code(engine, [(patient_id, security.hash_code(secret, patient_id, code))], purpose)
    if not otp or now_local() > otp["expiresAt"]:
        _failed(patient_id, purpose)
        if by_id(engine, patient_id):
            _outcome(request, patient_id, action, purpose, "failure",
                     "expired_code" if otp else "invalid_code")
        raise bad_request("OTP has expired" if otp else "Invalid or expired OTP")
    if not _consume(engine, otp["id"]):
        raise bad_request("Invalid or expired OTP")
    with engine.begin() as conn:
        _invalidate(conn, patient_id, purpose)
    _cleared(patient_id, purpose)
    patient = by_id(engine, patient_id)
    if not patient:
        raise unauthorized("Patient account not found")
    if link:
        _link_from_host(request, patient["id"])
    _outcome(request, patient["id"], action, purpose, "success", None)
    return patient


# -- mobile --------------------------------------------------------------------

def _fallback_otp() -> str | None:
    # A fixed code is a back door: it needs an explicit opt-in, not just "not production".
    if os.environ.get("ALLOW_FALLBACK_OTP") != "true":
        return None
    if (os.environ.get("NODE_ENV") == "production"
            and os.environ.get("PATIENT_MOBILE_FALLBACK_OTP_IN_PRODUCTION") != "true"):
        return None
    value = (os.environ.get("PATIENT_MOBILE_FALLBACK_OTP") or "").strip()
    return value if re.fullmatch(r"[0-9]{6}", value) else None


def _deliver(request, family, mobile, code, purpose, minutes, otp_id) -> str:
    engine = request.app.state.engine
    tenants = _delivery_tenants(engine, family, tenant_slug(request))
    message = (f"{code} is your Klinivate patient portal verification code. It expires in"
               f" {minutes} minutes. Do not share it with anyone.")
    for tenant_id in tenants:
        channel = send_one_time_code(engine, tenant_id, f"+91{mobile}", message)
        if channel:
            return channel
    fixed = _fallback_otp()
    if fixed:
        anchor = family[0]["id"]
        with engine.begin() as conn:
            repo.replace_code(
                conn, otp_id,
                security.hash_code(request.app.state.settings.jwt_secret, anchor, fixed))
        logger.warning("Patient mobile code fell back to the fixed code")
        return "default_code"
    email = next((m["email"] for m in family if m["email"]), None)
    if email:
        try:
            _email_code(engine, email, code, purpose, next(iter(tenants), None))
            return "email"
        except Exception as error:
            logger.warning("Mobile code email fallback failed: %s", type(error).__name__)
    # NestJS also prints the code to its console here; codes stay out of these logs.
    if os.environ.get("NODE_ENV") != "production" and os.environ.get("DEV_SHOW_OTP") == "true":
        return "dev_log"
    raise ApiError(503, "We could not send a code to this mobile number: your clinic has not set"
                        " up SMS yet. Please ask the clinic to add your email address, then try"
                        " again.")


def _mobile_code(request: Request, identifier: str, purpose: str) -> dict:
    engine = request.app.state.engine
    mobile = to_mobile(identifier)
    if not mobile:
        raise bad_request(INVALID_IDENTIFIER)
    family = _family(engine, mobile)
    if not family:
        if purpose == "password_setup":
            raise bad_request(MOBILE_NOT_REGISTERED)
        return {"challengeType": "PHONE_OTP_CHALLENGE", "maskedPhone": _masked(mobile),
                "message": PHONE_CODE_MESSAGE}
    anchor = family[0]["id"]
    _assert_within_limit(engine, anchor, purpose)
    code, minutes = security.generate_code(), TTL_MINUTES[purpose]
    with engine.begin() as conn:
        for member in family:
            _invalidate(conn, member["id"], purpose)
        otp_id = _insert_code(conn, request.app.state.settings.jwt_secret, anchor, code, purpose)
    via = _deliver(request, family, mobile, code, purpose, minutes, otp_id)
    message = PHONE_CODE_MESSAGE
    if via == "email":
        message = ("Your clinic has not set up SMS, so we emailed the code to the address on your"
                   " record.")
    elif via == "default_code":
        message = ("SMS is not set up for your clinic yet. Enter the default verification code to"
                   " continue.")
    return {"challengeType": "PHONE_OTP_CHALLENGE", "maskedPhone": _masked(mobile),
            "deliveredVia": via, "message": message}


def verify_mobile(request: Request, dto: dict) -> dict:
    engine, secret = request.app.state.engine, request.app.state.settings.jwt_secret
    purpose = dto["purpose"]
    mobile = to_mobile(dto["phone"])
    if not mobile:
        raise bad_request(INVALID_IDENTIFIER)
    family = _family(engine, mobile)
    key = f"mobile:{mobile}"
    _assert_backoff(key, purpose)
    if not family:
        _failed(key, purpose)
        raise bad_request("Invalid or expired OTP")
    pairs = [(m["id"], security.hash_code(secret, m["id"], dto["code"])) for m in family]
    otp = _find_code(engine, pairs, purpose)
    if not otp or now_local() > otp["expiresAt"]:
        _failed(key, purpose)
        _failed(family[0]["id"], purpose)
        _outcome(request, family[0]["id"], "PASSWORD_CHANGE", purpose, "failure",
                 "expired_code" if otp else "invalid_code")
        raise bad_request("OTP has expired" if otp else "Invalid or expired OTP")
    if not _consume(engine, otp["id"]):
        raise bad_request("Invalid or expired OTP")
    with engine.begin() as conn:
        _invalidate(conn, otp["patientId"], purpose)
    _cleared(key, purpose)
    now = int(datetime.now(UTC).timestamp())
    token = jwt.encode({"sub": mobile, "purpose": purpose, "type": TOKEN_TYPE, "iat": now,
                        "exp": now + 600}, secret, algorithm="HS256")
    return {"verificationToken": token, "profiles": [
        {"patientId": m["id"], "fullName": m["fullName"], "patientNumber": m["patientNumber"],
         "relation": m["familyRelation"], "hasPassword": bool(m["password"])} for m in family]}


def _verified_profile(request: Request, dto: dict, purpose: str) -> dict:
    """The family member a verified-number token may act for."""
    try:
        payload = jwt.decode(dto["verificationToken"], request.app.state.settings.jwt_secret,
                             algorithms=["HS256", "HS384", "HS512"],
                             options={"verify_sub": False, "verify_aud": False})
    except jwt.PyJWTError:
        raise bad_request("Your verification has expired. Please request a new code.") from None
    patient_id = dto.get("patientId")
    if (payload.get("type") != TOKEN_TYPE or payload.get("purpose") != purpose
            or not payload.get("sub") or not patient_id):
        raise bad_request("Invalid verification. Please try again.")
    family = _family(request.app.state.engine, str(payload["sub"]))
    member = next((m for m in family if m["id"] == patient_id), None)
    if not member:
        raise bad_request("This profile is not registered on the verified mobile number.")
    return member


# -- routes --------------------------------------------------------------------

def register(request: Request, dto: dict) -> dict:
    engine = request.app.state.engine
    email = dto["email"].strip().lower()
    patient = _by_email(engine, email)
    if not patient:
        local = re.sub(r"[._-]+", " ", email.split("@")[0]).strip()
        fallback = " ".join(w[:1].upper() + w[1:] for w in local.split()) or "Patient"
        name = (dto.get("fullName") or "").strip() or fallback
        try:
            with engine.begin() as conn:
                repo.insert_patient(conn, name, email)
        except IntegrityError:
            if not _by_email(engine, email):
                raise
        patient = _by_email(engine, email)
    return _challenge(request, patient["id"], patient["email"], "register")


def _identifier(dto: dict) -> str:
    value = dto.get("identifier")
    if value is None:
        value = dto.get("email")
    return (value or "").strip()


def login(request: Request, dto: dict) -> dict:
    engine = request.app.state.engine
    identifier, password = _identifier(dto), dto["password"]
    subject = f"login:{identifier.strip().lower()}"
    _assert_backoff(subject, "login")
    try:
        result = _login(request, engine, identifier, password)
    except ApiError as error:
        if error.status == 401 and error.message == "Invalid credentials":
            _failed(subject, "login")
        raise
    if result.get("challengeType") == "LOGIN_SUCCESS":
        _cleared(subject, "login")
    return result


def _login(request: Request, engine, identifier: str, password: str) -> dict:
    if "@" not in identifier:
        mobile = to_mobile(identifier)
        family = _family(engine, mobile) if mobile else []
        if not family:
            raise unauthorized("Invalid credentials")
        holders = [m for m in family if m["password"]]
        if not holders:
            return SETUP_REQUIRED
        inactive = None
        for member in holders:
            if verify_password(member["password"], password):
                # A relative on the same number may share this password.
                if member["status"] == "INACTIVE":
                    inactive = member
                    continue
                _audit(request, member["id"], "LOGIN")
                return _login_success(request, member)
        if inactive:
            _assert_active(inactive)
        raise unauthorized("Invalid credentials")
    patient = _by_email(engine, identifier)
    if not patient or not patient["email"]:
        raise unauthorized("Invalid credentials")
    if not patient["password"]:
        return SETUP_REQUIRED
    if not verify_password(patient["password"], password):
        raise unauthorized("Invalid credentials")
    _assert_active(patient)
    _audit(request, patient["id"], "LOGIN")
    return _login_success(request, patient)


def request_setup(request: Request, dto: dict) -> dict:
    identifier = _identifier(dto)
    if "@" not in identifier:
        return _mobile_code(request, identifier, "password_setup")
    patient = _by_email(request.app.state.engine, identifier)
    if not patient or not patient["email"]:
        raise bad_request(EMAIL_NOT_REGISTERED)
    if patient["password"]:
        raise bad_request(ALREADY_SET)
    return _setup_challenge(request, patient)


def _setup_challenge(request: Request, patient: dict | None) -> dict:
    """The same answer whether or not a code went out."""
    if patient and patient["email"] and not patient["password"]:
        _challenge(request, patient["id"], patient["email"], "password_setup")
    return {"challengeType": "EMAIL_OTP_CHALLENGE", "message": SETUP_MESSAGE}


def resend_setup(request: Request, dto: dict) -> dict:
    engine = request.app.state.engine
    session = by_id(engine, dto["patientId"])
    patient = _by_email(engine, session["email"]) if session and session["email"] else None
    return _setup_challenge(request, patient)


def forgot(request: Request, dto: dict) -> dict:
    identifier = _identifier(dto)
    if "@" not in identifier:
        return _mobile_code(request, identifier, "password_reset")
    patient = _by_email(request.app.state.engine, identifier)
    if patient and patient["email"]:
        _challenge(request, patient["id"], patient["email"], "password_reset")
    return {"challengeType": "EMAIL_OTP_CHALLENGE", "message": RECOVERY_MESSAGE}


def _store_password(engine: Engine, patient_id: str, password: str) -> None:
    with engine.begin() as conn:
        repo.store_password(conn, patient_id, hash_password(password), now_local())


def finish_password(request: Request, dto: dict, purpose: str) -> dict:
    """setup-password/complete and reset-password."""
    engine = request.app.state.engine
    setup = purpose == "password_setup"
    if dto.get("verificationToken"):
        member = _verified_profile(request, dto, purpose)
        if setup and member["password"]:
            raise bad_request(ALREADY_SET_ON_FINISH)
        _store_password(engine, member["id"], dto["newPassword"])
        patient = by_id(engine, member["id"])
        if not patient:
            raise unauthorized("Patient account not found")
        _audit(request, patient["id"], "PASSWORD_CHANGE", {"channel": "mobile"})
        return _login_success(request, patient)
    if not dto.get("email") or not dto.get("code"):
        raise bad_request("Invalid or expired OTP")
    patient = _by_email(engine, dto["email"])
    if not patient:
        raise bad_request("Invalid or expired OTP")
    # The code first: "already set" before it would reveal whether a password exists.
    _verify(request, patient["id"], dto["code"], purpose, "PASSWORD_CHANGE")
    if setup and patient["password"]:
        raise bad_request(ALREADY_SET_ON_FINISH)
    _store_password(engine, patient["id"], dto["newPassword"])
    updated = _by_email(engine, dto["email"])
    if not updated:
        raise unauthorized("Patient account not found")
    return _login_success(request, updated)


def verify_code(request: Request, dto: dict, purpose: str) -> dict:
    """register/verify-otp and verify-otp."""
    patient = _verify(request, dto["patientId"], dto["code"], purpose, "LOGIN", link=True)
    return _login_success(request, patient)


def logout(request: Request, user: User) -> dict:
    if by_id(request.app.state.engine, user.id):
        _audit(request, user.id, "LOGOUT")
    return {"loggedOut": True}


def profile(request: Request, user: User) -> dict:
    patient = by_id(request.app.state.engine, user.id)
    if not patient:
        raise bad_request("Patient not found")
    return {"patient": session_patient(patient)}


def update_profile(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    patient = by_id(engine, user.id)
    if not patient:
        raise bad_request("Patient not found")
    tenant_id = _link_from_host(request, user.id) or next(iter(patient["tenantIds"]), None)
    if not tenant_id:
        raise bad_request("Patient is not linked to a tenant")
    avatar = dto.get("avatar")
    if "avatar" in dto and avatar is None:
        raise ApiError(500, "Internal server error")  # NestJS calls null.trim()
    if avatar is not None:
        avatar = avatar.strip()
        current = patient["avatar"] or ""
        if (not avatar or avatar.startswith("data:image/")) and current.startswith("/public/"):
            files.delete_by_url(current.split("?")[0], tenant_id)
        if avatar.startswith("data:image/"):
            try:
                avatar = files.save_base64_image(avatar, tenant_id)
            except Exception as error:
                logger.warning("Failed to save patient avatar: %s", type(error).__name__)
                raise bad_request("Unable to save patient avatar") from None
    changes = {k: v for k, v in dto.items() if k not in ("avatar", "registerAsFamilyMember")}
    patients.update_patient(request, User(user.id, "PATIENT", tenant_id), user.id, changes)
    if avatar is not None:
        with engine.begin() as conn:
            repo.set_avatar(conn, user.id, avatar or None)
    return {"patient": session_patient(by_id(engine, user.id) or patient, tenant_id)}
