"""Auth controller: HTTP routes only. Logic lives in the service files."""

import json

import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.audit import audit_context
from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import signed_in, throttled
from app.common.guards.tenancy import resolve_subdomain
from app.common.pipes.validation import read_json
from app.modules.auth.service import auth_service as service
from app.modules.auth.service import auth_account_service as account
from app.modules.auth.service import auth_security_service as security
from app.modules.auth.dto.auth_dto import (
    AUTHENTICATOR, CHALLENGE, CHANGE, CODE, FORGOT, INITIAL_CHANGE, LOGIN, PROFILE, RESEND, RESET,
    SETUP, VERIFY_OTP)
from app.modules.auth.entity.auth_entity import QUARTER_HOUR

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

SIGNED_IN = signed_in()


def _limit(count: int, window: int = QUARTER_HOUR):
    return [Depends(throttled(count, window))]


def _normalised(body, fields: dict) -> dict:
    """The DTO check, after @Transform has trimmed and lower-cased the email."""
    if isinstance(body, dict) and isinstance(body.get("email"), str):
        body = {**body, "email": body["email"].strip().lower()}
    return check(body, fields)


def _slug(request: Request) -> str | None:
    return resolve_subdomain(request, request.app.state.settings.root_domains)


def _session_id(request: Request, user: User) -> str | None:
    """The token's `jti`. The guard has verified the token, so it is only read here."""
    if user.type == "PATIENT":
        return None
    token = request.headers["authorization"].split()[1]
    return jwt.decode(token, options={"verify_signature": False}).get("jti") or None


def _state(request: Request):
    return request.app.state.engine, request.app.state.settings


def _login_payload(body) -> dict:
    """The login fields arrive RSA-encrypted inside `data`."""
    encrypted = body.get("data") if isinstance(body, dict) else None
    invalid = bad_request("Invalid login request.")
    if not isinstance(encrypted, str) or not 0 < len(encrypted) <= 1024:
        raise invalid
    try:
        parsed = json.loads(security.rsa_decrypt(encrypted))
    except (RuntimeError, ImportError):
        raise  # a server fault, not a bad request
    except Exception:
        raise invalid from None
    if not isinstance(parsed, dict):
        raise invalid
    return _normalised(parsed, LOGIN)


@router.post("/login", dependencies=_limit(30))
async def login(request: Request):
    dto = await run_in_threadpool(_login_payload, await read_json(request))
    data = await run_in_threadpool(
        service.login, *_state(request), dto, _slug(request), audit_context(request))
    return success(data, "Login initiated")


@router.post("/verify-otp", dependencies=_limit(5))
async def verify_otp(request: Request):
    dto = check(await read_json(request), VERIFY_OTP)
    data = await run_in_threadpool(
        service.verify_otp, *_state(request), dto["userId"], dto["code"], audit_context(request))
    return success(data, "OTP verified successfully")


@router.post("/resend-otp", dependencies=_limit(5))
async def resend_otp(request: Request):
    dto = check(await read_json(request), RESEND)
    data = await run_in_threadpool(
        service.resend_otp, *_state(request), dto["userId"], dto.get("channel"))
    return success(data, "OTP resent successfully")


@router.get("/password-policy", dependencies=_limit(60))
def password_policy(request: Request):
    # NestJS reads `req.tenant`, which is never set on the Fastify request, so
    # every address is answered with the platform admin's policy.
    data = service.password_policy(request.app.state.engine, None)
    return success(data, "Password policy retrieved")


@router.post("/verify-authenticator", dependencies=_limit(5))
async def verify_authenticator(request: Request):
    dto = check(await read_json(request), AUTHENTICATOR)
    data = await run_in_threadpool(
        service.verify_authenticator, *_state(request), dto["challengeToken"], dto["code"],
        audit_context(request))
    return success(data, "Authenticator code verified")


@router.post("/authenticator-enrollment/start", dependencies=_limit(5))
async def start_enrollment(request: Request):
    dto = check(await read_json(request), CHALLENGE)
    data = await run_in_threadpool(
        service.start_enrollment, *_state(request), dto["challengeToken"])
    return success(data, "Authenticator enrollment started")


@router.post("/authenticator-enrollment/verify", dependencies=_limit(5))
async def verify_enrollment(request: Request):
    dto = check(await read_json(request), AUTHENTICATOR)
    data = await run_in_threadpool(
        service.verify_enrollment, *_state(request), dto["challengeToken"], dto["code"],
        audit_context(request))
    return success(data, "Authenticator enrollment verified successfully")


@router.get("/authenticator/status")
def authenticator_status(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.authenticator_status(request.app.state.engine, user.id)
    return success(data, "Authenticator status retrieved")


@router.post("/authenticator/change/start")
def start_change(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.start_change(*_state(request), user.id)
    return success(data, "Authenticator change started")


@router.post("/authenticator/change/verify")
async def verify_change(request: Request, user: User = Depends(SIGNED_IN)):
    dto = check(await read_json(request), CODE)
    data = await run_in_threadpool(
        service.verify_change, *_state(request), user.id, dto["code"])
    return success(data, "Authenticator updated successfully")


@router.post("/authenticator/disable")
def disable_authenticator(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.disable_authenticator(request.app.state.engine, user.id)
    return success(data, "Authenticator disabled successfully")


@router.post("/forgot-password", dependencies=_limit(5))
async def forgot_password(request: Request, tasks: BackgroundTasks):
    dto = _normalised(await read_json(request), FORGOT)
    data = await run_in_threadpool(
        service.forgot_password, *_state(request), dto["email"], _slug(request), tasks.add_task)
    return success(data, "Forgot password initiated")


@router.post("/reset-password", dependencies=_limit(5))
async def reset_password(request: Request):
    dto = _normalised(await read_json(request), RESET)
    data = await run_in_threadpool(
        service.reset_password, *_state(request), dto["email"], dto["code"], dto["newPassword"],
        _slug(request), audit_context(request))
    return success(data, "Password successfully reset")


@router.post("/setup-password", dependencies=_limit(5))
async def setup_password(request: Request):
    dto = check(await read_json(request), SETUP)
    data = await run_in_threadpool(
        service.setup_password, request.app.state.engine, dto["token"], dto["newPassword"],
        _slug(request), audit_context(request))
    return success(data, "Password set successfully")


@router.post("/logout")
def logout(request: Request, user: User = Depends(SIGNED_IN)):
    service.logout(request.app.state.engine, user.id, _session_id(request, user),
                   audit_context(request))
    return success({"loggedOut": True}, "Logged out successfully")


@router.post("/change-password")
async def change_password(request: Request, user: User = Depends(SIGNED_IN)):
    dto = check(await read_json(request), CHANGE)
    data = await run_in_threadpool(
        service.change_password, request.app.state.engine, user.id, dto["currentPassword"],
        dto["newPassword"], _session_id(request, user), audit_context(request))
    return success(data, "Password updated successfully")


@router.get("/sessions")
def list_sessions(request: Request, user: User = Depends(SIGNED_IN)):
    rows, meta, links = account.list_sessions(
        request.app.state.engine, user.id, parse_query(request), _session_id(request, user))
    return paginated(rows, meta, links, "Sessions retrieved successfully")


@router.post("/sessions/revoke-others")
def revoke_others(request: Request, user: User = Depends(signed_in(20, QUARTER_HOUR))):
    data = account.revoke_others(request.app.state.engine, user.id,
                                 _session_id(request, user), audit_context(request))
    return success(data, "Other sessions signed out")


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: str, request: Request,
                   user: User = Depends(signed_in(20, QUARTER_HOUR))):
    if not is_uuid(session_id):
        raise bad_request("Validation failed (uuid is expected)")
    data = account.revoke_session(request.app.state.engine, user.id, session_id,
                                  _session_id(request, user), audit_context(request))
    return success(data, "Session signed out")


@router.post("/complete-initial-password-change", dependencies=_limit(5))
async def complete_initial_change(request: Request):
    dto = check(await read_json(request), INITIAL_CHANGE)
    data = await run_in_threadpool(
        service.complete_initial_change, *_state(request), dto["challengeToken"],
        dto["currentPassword"], dto["newPassword"], audit_context(request))
    return success(data, "Initial password change completed successfully")


@router.get("/me")
def me(request: Request, user: User = Depends(signed_in(1200, 60))):
    data = account.profile(request.app.state.engine, user.id)
    return success(data, "User profile retrieved")


@router.post("/profile")
async def update_profile(request: Request, user: User = Depends(SIGNED_IN)):
    dto = check(await read_json(request), PROFILE)
    data = await run_in_threadpool(
        account.update_profile, request.app.state.engine, user.id, dto)
    return success(data, "User profile updated successfully")


