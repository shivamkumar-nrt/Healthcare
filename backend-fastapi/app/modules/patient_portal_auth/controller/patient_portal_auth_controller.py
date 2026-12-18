"""/api/v1/patient-auth controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import unauthorized
from app.common.interceptors.response import success
from app.common.guards.route_throttle import throttled
from app.common.pipes.validation import read_json
from app.modules.patient_portal_auth.dto import patient_portal_auth_dto as dto
from app.modules.patient_portal_auth.service import patient_portal_auth_service as service
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only

router = APIRouter(prefix="/api/v1/patient-auth", tags=["patient-auth"])


def _public(path: str, limit: int, fields: dict, message: str, action, *args) -> None:
    async def endpoint(request: Request):
        body = check(await read_json(request), fields)
        data = await run_in_threadpool(action, request, body, *args)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=["POST"],
                         dependencies=[Depends(throttled(limit, 900))])


_public("/register", 10, dto.REGISTER, "Patient registration initiated", service.register)
_public("/register/verify-otp", 5, dto.VERIFY_OTP,
        "Patient registration verified successfully", service.verify_code, "register")
_public("/login", 10, dto.LOGIN, "Patient login completed", service.login)
_public("/setup-password/request", 5, dto.IDENTIFIER, "Patient password setup initiated",
        service.request_setup)
_public("/setup-password/resend", 5, dto.RESEND, "Patient password setup code resent",
        service.resend_setup)
_public("/setup-password/complete", 5, dto.FINISH,
        "Patient password setup completed successfully", service.finish_password,
        "password_setup")
_public("/forgot-password", 5, dto.IDENTIFIER, "Patient password recovery initiated",
        service.forgot)
_public("/reset-password", 5, dto.FINISH, "Patient password reset successfully",
        service.finish_password, "password_reset")
_public("/phone/verify-otp", 5, dto.PHONE_VERIFY, "Mobile number verified", service.verify_mobile)
_public("/verify-otp", 5, dto.VERIFY_OTP, "Patient OTP verified successfully",
        service.verify_code, "login")


def _patient(user: User = Depends(patient_only)) -> User:
    if not user.id:
        raise unauthorized("Authenticated patient not found")
    return user


@router.post("/logout")
async def logout(request: Request, user: User = Depends(_patient)):
    data = await run_in_threadpool(service.logout, request, user)
    return success(data, "Logged out successfully")


@router.get("/me")
async def me(request: Request, user: User = Depends(_patient)):
    data = await run_in_threadpool(service.profile, request, user)
    return success(data, "Patient profile retrieved")


@router.patch("/profile")
async def update_profile(request: Request, user: User = Depends(_patient)):
    body = check(await read_json(request), dto.PROFILE)
    data = await run_in_threadpool(service.update_profile, request, user, body)
    return success(data, "Patient profile updated successfully")
