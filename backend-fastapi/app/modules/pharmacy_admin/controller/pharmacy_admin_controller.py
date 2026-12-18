"""/pharmacy/admin: the pharmacy's own roles and staff. The same records and rules as /roles
and /users, narrowed to the pharmacy realm. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import throttled
from app.common.pipes.validation import read_json
from app.modules.pharmacy_admin.service import pharmacy_admin_service as service
from app.modules.pharmacy_admin.dto.pharmacy_admin_dto import (CREATE_ROLE, CREATE_USER, PHARMACY_IDS, UPDATE_ROLE,
                                            UPDATE_STATUS, UPDATE_USER, check_ids as _params)
from app.modules.pharmacy_admin.entity.pharmacy_admin_entity import REALM
from app.modules.pharmacy_admin.service.pharmacy_admin_service import actor_of as _actor
from app.modules.pharmacy_admin.service.pharmacy_admin_service import tenant_of as _tenant
from app.modules.roles.service import roles_service as roles
from app.modules.users.service import users_service as users


def _role_guard(action: str):
    return require_permission(f"tenant:pharmacy.roles:{action}")


def _staff_guard(action: str):
    return require_permission(f"tenant:pharmacy.staff:{action}")


_SESSIONS_GUARD = _staff_guard("update")
_SESSIONS_LIMIT = throttled(20, 900)


def _sessions_update(request: Request) -> User:
    """This route's own limit instead of the global one, then the usual guards."""
    _SESSIONS_LIMIT(request)
    return _SESSIONS_GUARD(request, None)


router = APIRouter(prefix="/api/v1/pharmacy/admin", tags=["pharmacy-admin"])


# --- roles ----------------------------------------------------------------------

@router.get("/roles/permissions")
def list_permissions(request: Request, user: User = Depends(_role_guard("read"))):
    data = roles.list_permissions(request, _tenant(user), REALM)
    return success(data, "Permissions retrieved successfully")


@router.get("/roles")
def list_roles(request: Request, user: User = Depends(_role_guard("read"))):
    rows, meta, links = roles.list_roles(request, _tenant(user), parse_query(request), REALM)
    return paginated(rows, meta, links, "Roles retrieved successfully")


@router.get("/roles/{role_id}")
def get_role(role_id: str, request: Request, user: User = Depends(_role_guard("read"))):
    _params(id=role_id)
    data = roles.get_role(request, _tenant(user), role_id, REALM)
    return success(data, "Role retrieved successfully")


@router.post("/roles", status_code=201)
async def create_role(request: Request, user: User = Depends(_role_guard("create"))):
    body = dto.check(await read_json(request), CREATE_ROLE)
    data = await run_in_threadpool(roles.create_role, request, _tenant(user), body, REALM)
    return success(data, "Role created successfully")


@router.put("/roles/{role_id}")
async def update_role(role_id: str, request: Request,
                      user: User = Depends(_role_guard("update"))):
    body = dto.check(await read_json(request), UPDATE_ROLE)
    _params(id=role_id)
    data = await run_in_threadpool(
        roles.update_role, request, _tenant(user), role_id, body, REALM)
    return success(data, "Role updated successfully")


@router.delete("/roles/{role_id}")
def delete_role(role_id: str, request: Request, user: User = Depends(_role_guard("delete"))):
    _params(id=role_id)
    data = roles.delete_role(request, _tenant(user), role_id, REALM)
    return success(data, "Role deleted successfully")


# --- staff ----------------------------------------------------------------------

@router.get("/users/meta/roles")
def meta_roles(request: Request, user: User = Depends(_staff_guard("read"))):
    data = users.assignable_roles(request.app.state.engine, _actor(user))
    return success(data, "Assignable roles retrieved successfully")


@router.get("/users/meta/departments")
def meta_departments(request: Request, user: User = Depends(_staff_guard("read"))):
    data = users.assignable_departments(request.app.state.engine, _actor(user))
    return success(data, "Assignable departments retrieved successfully")


@router.get("/users/meta/branches")
def meta_branches(request: Request, user: User = Depends(_staff_guard("read"))):
    data = users.assignable_branches(request.app.state.engine, _actor(user))
    return success(data, "Assignable branches retrieved successfully")


@router.get("/users")
def list_users(request: Request, user: User = Depends(_staff_guard("read"))):
    rows, meta, links = users.list_users(
        request.app.state.engine, _actor(user), parse_query(request))
    return paginated(rows, meta, links, "Users retrieved successfully")


@router.get("/users/{user_id}")
def get_user(user_id: str, request: Request, user: User = Depends(_staff_guard("read"))):
    _params(id=user_id)
    data = users.get_user(request.app.state.engine, _actor(user), user_id)
    return success(data, "User retrieved successfully")


@router.get("/users/{user_id}/locations")
def get_locations(user_id: str, request: Request, user: User = Depends(_staff_guard("read"))):
    _params(id=user_id)
    data = service.get_locations(request.app.state.engine, _actor(user), user_id)
    return success(data, "Postings retrieved successfully")


@router.put("/users/{user_id}/locations")
async def set_locations(user_id: str, request: Request,
                        user: User = Depends(_staff_guard("update"))):
    body = dto.check(await read_json(request), PHARMACY_IDS)
    _params(id=user_id)
    data = await run_in_threadpool(
        service.set_locations, request.app.state.engine, _actor(user), user_id,
        body["pharmacyIds"])
    return success(data, "Postings updated successfully")


@router.get("/users/{user_id}/sessions")
def list_sessions(user_id: str, request: Request, user: User = Depends(_staff_guard("read"))):
    _params(id=user_id)
    rows, meta, links = users.list_sessions(
        request.app.state.engine, _actor(user), user_id, parse_query(request))
    return paginated(rows, meta, links, "Sessions retrieved successfully")


@router.delete("/users/{user_id}/sessions")
def revoke_sessions(user_id: str, request: Request, user: User = Depends(_sessions_update)):
    _params(id=user_id)
    data = users.revoke_sessions(request.app.state.engine, _actor(user), request, user_id)
    return success(data, "Sessions signed out")


@router.delete("/users/{user_id}/sessions/{session_id}")
def revoke_session(user_id: str, session_id: str, request: Request,
                   user: User = Depends(_sessions_update)):
    _params(sessionId=session_id, id=user_id)
    data = users.revoke_session(
        request.app.state.engine, _actor(user), request, user_id, session_id)
    return success(data, "Session signed out")


@router.post("/users", status_code=201)
async def create_user(request: Request, user: User = Depends(_staff_guard("create"))):
    body = dto.check(await read_json(request), CREATE_USER)
    data = await run_in_threadpool(
        users.create_user, request.app.state.engine, _actor(user), request, body)
    return success(data, "User created successfully")


@router.put("/users/{user_id}")
async def update_user(user_id: str, request: Request,
                      user: User = Depends(_staff_guard("update"))):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), UPDATE_USER)
    _params(id=user_id)
    data = await run_in_threadpool(
        users.update_user, request.app.state.engine, _actor(user), request, user_id, body)
    return success(data, "User updated successfully")


@router.patch("/users/{user_id}/status")
async def update_status(user_id: str, request: Request,
                        user: User = Depends(_staff_guard("update"))):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), UPDATE_STATUS)
    _params(id=user_id)
    data = await run_in_threadpool(
        users.update_status, request.app.state.engine, _actor(user), request, user_id,
        body["isActive"])
    return success(data, "User status updated successfully")


@router.delete("/users/{user_id}")
def delete_user(user_id: str, request: Request, user: User = Depends(_staff_guard("delete"))):
    _params(id=user_id)
    data = users.delete_user(request.app.state.engine, _actor(user), request, user_id)
    return success(data, "User deleted successfully")
