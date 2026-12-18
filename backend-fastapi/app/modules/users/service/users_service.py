"""Staff accounts. Port of users.service.ts for the staff administration door."""

from fastapi import Request
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from app.core import sessions
from app.core.activity import log_activity
from app.core.audit import audit_context
from app.common.guards.auth import User
from app.core.branches import TENANT_ADMIN_ROLES, resolve_scope
from app.core.clock import now_local
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.passwords import hash_password
from app.common.guards.permissions import DENIED, assert_permission
from app.core.setup_guide_live import publish_for_tenant
from app.core.user_email import is_user_email_taken
from app.modules.users.repository import users_repository as repo
from app.modules.users.repository import users_profile_repository as profile_repo
from app.modules.users.service import users_profile_service as profiles
from app.modules.users.service import users_records_service as records
from app.modules.users.service import users_schedule_service as schedule
from app.modules.users.entity.users_entity import (
    BRANCH_KEYS as _BRANCH_KEYS,
    CLINICIAN_ROLES as _CLINICIAN_ROLES,
    CREATE as _CREATE,
    DELETE as _DELETE,
    EMAIL_TAKEN as _EMAIL_TAKEN,
    READ as _READ,
    SEEDED_ADMIN_EMAIL,
    UPDATE as _UPDATE,
)
from app.modules.users.service.users_notices_service import notify_changes, notify_member


def _holds(conn: Connection, actor: User, key: str) -> bool:
    try:
        assert_permission(conn, actor.id, actor.type, key, actor.tenant_id)
        return True
    except (ApiError, KeyError):
        return False


def _pharmacy(actor: User) -> bool:
    """Through /pharmacy/admin/users, which sets `realm` on the actor it passes in."""
    return getattr(actor, "realm", None) == "pharmacy" and actor.type != "ADMIN"


def _require(conn: Connection, actor: User, keys: tuple) -> None:
    admin_keys, tenant_key = keys
    if _pharmacy(actor):
        tenant_key = tenant_key.replace(":staff:", ":pharmacy.staff:")
    wanted = admin_keys if actor.type == "ADMIN" else (tenant_key,)
    if not any(_holds(conn, actor, key) for key in wanted):
        raise forbidden(DENIED)


def _actor_role(conn: Connection, actor: User) -> str:
    name = repo.actor_role_name(conn, actor.id, actor.tenant_id)
    return (name or "").strip().lower()


def _may_assign(conn: Connection, actor: User, name: str, primary, scope) -> bool:
    """Only a Director appoints a Director; only the pharmacy's own, its admin."""
    if actor.type == "ADMIN":
        return True
    if _pharmacy(actor) and scope != "pharmacy":
        return False
    director = _actor_role(conn, actor) in TENANT_ADMIN_ROLES
    name = (name or "").strip().lower()
    if name in TENANT_ADMIN_ROLES:
        return director
    if primary == 1 and name == "pharmacy admin":
        return director or repo.holds_pharmacy_admin_grant(conn, actor.id)
    return True


def _assignable_role(conn: Connection, actor: User, role_id: str) -> str:
    role = repo.find_role(conn, role_id, actor.tenant_id)
    if not role or (_pharmacy(actor) and role.scope != "pharmacy"):
        raise bad_request("Invalid role selected.")
    if not _may_assign(conn, actor, role.name, role.isPrimary, role.scope):
        raise forbidden("You cannot assign this role.")
    return role.name


def _managed(conn: Connection, actor: User, user_id: str, for_change: bool = False) -> dict:
    user = records.find_user(conn, user_id, actor.tenant_id)
    if _pharmacy(actor) and user["roleScope"] != "pharmacy":
        raise not_found("User not found")
    if for_change and user["roleRef"] and str(user["id"]) != actor.id:
        if not _may_assign(conn, actor, user["roleName"], user["rolePrimary"], user["roleScope"]):
            raise forbidden("You cannot manage this account.")
    return user


def _not_owner(user: dict, verb: str) -> None:
    if user["userType"] == "ADMIN" and user["isTenantOwner"]:
        raise forbidden(f"The platform owner account cannot be {verb}.")


def _department(conn: Connection, tenant_id: str, department_id, current=None) -> dict | None:
    if not department_id:
        return None
    row = repo.find_department(conn, department_id, tenant_id)
    if not row:
        raise bad_request("Invalid department selected.")
    if not row["isActive"] and str(row["id"]) != str(current or ""):
        raise bad_request("That department is no longer active. Choose another one.")
    return dict(row)


def _branch_input(dto: dict) -> tuple[list[str], str | None]:
    ids = dto.get("branchIds") or (
        [dto["branchId"]] if dto.get("branchId")
        else [dto["primaryBranchId"]] if dto.get("primaryBranchId") else [])
    ids = list(dict.fromkeys(i for i in ids if i))
    primary = dto.get("primaryBranchId")
    return ids, primary if primary in ids else (ids[0] if ids else None)


def _require_doctor_fields(user_type: str, role_name: str | None, branch_ids: list,
                           fields: dict) -> None:
    if user_type == "ADMIN":
        return
    if not branch_ids:
        raise bad_request("At least one branch is required for staff members.")
    role = (role_name or "").strip().lower()
    if "doctor" not in role and role not in _CLINICIAN_ROLES:
        return
    category = fields.get("staffCategory")
    clinician = category in ("dermatologist", "aesthetic_physician")

    def blank(key):
        return not str(fields.get(key) or "").strip()

    missing = [label for key, label, collected in (
        ("departmentId", "department", True),
        ("designation", "designation", True),
        ("qualification", "qualification", category != "therapist"),
        ("experience", "experience", clinician or category == "therapist"),
        ("licenseNo", "license / registration number", clinician or category == "pharmacist"),
        ("specialization", "specialization", True),
    ) if collected and blank(key)]
    if missing:
        raise bad_request(f"Doctor staff members require {', '.join(missing)}.")


def _derived(onboarding: dict | None, explicit: dict) -> dict:
    """The licence, qualification and experience the wizard sends under other names."""
    if not onboarding:
        return {}

    def blank(key):
        return not str(explicit.get(key) or "").strip()

    derived = {}
    if blank("licenseNo"):
        number = next((r["registrationNumber"].strip()
                       for r in onboarding.get("councilRegistrations") or []
                       if r["registrationNumber"].strip()), None)
        if number:
            derived["licenseNo"] = number
    if blank("qualification"):
        for kind in ("undergraduate", "highest", "postgraduate"):
            title = next((q["title"].strip() for q in onboarding.get("qualifications") or []
                          if q["kind"] == kind and q["title"].strip()), None)
            if title:
                derived["qualification"] = title
                break
    years = onboarding.get("yearsInPractice")
    if blank("experience") and years is not None:
        derived["experience"] = f"{int(years)} {'year' if years == 1 else 'years'}"
    return derived


def _split_name(full_name: str) -> tuple[str, str]:
    first, _, last = " ".join(full_name.split()).partition(" ")
    return first, last


def _trim(value) -> str | None:
    return (value or "").strip() or None


def _sync_branches(conn: Connection, tenant_id: str, user_id: str, branch_ids: list,
                   primary: str | None) -> None:
    if not branch_ids:
        repo.delete_assignments(conn, tenant_id, user_id)
        repo.mirror_primary_branch(conn, tenant_id, user_id, None)
        return
    if primary not in branch_ids:
        raise bad_request("Primary branch must be one of the assigned branches.")
    active = repo.count_active_branches(conn, tenant_id, [i.lower() for i in branch_ids])
    if active != len(branch_ids):
        raise forbidden("One or more branches are not available")
    repo.delete_assignments(conn, tenant_id, user_id)
    for branch_id in branch_ids:
        repo.insert_assignment(conn, tenant_id, user_id, branch_id, branch_id == primary)
    repo.mirror_primary_branch(conn, tenant_id, user_id, primary)


def _write_error(error: IntegrityError):
    original = error.orig
    detail = f"{original.diag.constraint_name} {original.diag.message_detail}"
    if original.pgcode == "23505" and "email" in detail:
        return bad_request(_EMAIL_TAKEN)
    return error


def _actor_row(actor: User) -> dict:
    return {"id": actor.id, "tenantId": actor.tenant_id, "userType": actor.type}


# Lookups for the staff form

def assignable_roles(engine: Engine, actor: User) -> list:
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        roles = repo.list_roles(conn, actor.tenant_id)
        return [{
            "id": str(r["id"]), "name": r["name"], "description": r["description"],
            "isPrimary": r["isPrimary"],
            "scope": "pharmacy" if r["scope"] == "pharmacy" else "emr",
        } for r in roles if _may_assign(conn, actor, r["name"], r["isPrimary"], r["scope"])]


def assignable_departments(engine: Engine, actor: User) -> list:
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        rows = repo.list_departments(conn, actor.tenant_id)
        return [{**row, "id": str(row["id"])} for row in rows]


def assignable_branches(engine: Engine, actor: User) -> list:
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        scope = resolve_scope(conn, actor)
        rows = repo.list_branches(conn, actor.tenant_id, scope.branch_ids, scope.tenant_wide)
        return [{**row, "id": str(row["id"])} for row in rows]


# Accounts

def list_users(engine: Engine, actor: User, query: dict) -> tuple[list, dict, dict]:
    where = ['u."tenantId" = :t', 'u."deletedAt" IS NULL', "LOWER(u.email) <> :seeded"]
    params = {"t": actor.tenant_id, "seeded": SEEDED_ADMIN_EMAIL}
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        if _pharmacy(actor):
            where.append("r.scope = 'pharmacy'")
        if actor.type != "ADMIN":
            scope = resolve_scope(conn, actor)
            if not scope.tenant_wide and not scope.branch_ids:
                where.append("1 = 0")
            elif not scope.tenant_wide:
                params["scope"] = scope.branch_ids
                where.append(
                    '(CAST(p."branchId" AS text) = ANY(:scope) OR EXISTS (SELECT 1 FROM'
                    ' user_branch_assignments a WHERE a."userId" = u.id AND a."tenantId" = :t'
                    ' AND a."deletedAt" IS NULL AND CAST(a."branchId" AS text) = ANY(:scope)))')
        rows, meta, links = repo.paginate_users(conn, query, where, params)
        return [records.list_item(row) for row in rows], meta, links


def get_user(engine: Engine, actor: User, user_id: str) -> dict:
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        return records.detail(conn, _managed(conn, actor, user_id), actor.tenant_id)


def manageable_user(engine: Engine, actor: User, user_id: str) -> dict:
    """The update rule on its own, for changes kept outside the staff record."""
    with engine.connect() as conn:
        _require(conn, actor, _UPDATE)
        user = _managed(conn, actor, user_id, for_change=True)
        return records.detail(conn, user, actor.tenant_id, onboarding=False)


def create_user(engine: Engine, actor: User, request: Request, dto: dict) -> dict:
    tenant_id = actor.tenant_id
    user_type = "ADMIN" if actor.type == "ADMIN" else "TENANT"
    onboarding = dto.get("staffOnboarding")
    with engine.connect() as conn:
        _require(conn, actor, _CREATE)
        if is_user_email_taken(conn, email=dto["email"], user_type=user_type,
                               tenant_id=tenant_id):
            raise bad_request(
                "This email is already used by another staff member at this clinic. Please use a"
                " different email address." if user_type == "TENANT" else _EMAIL_TAKEN)
        role_name = _assignable_role(conn, actor, dto["roleId"])
        department = _department(conn, tenant_id, dto.get("departmentId"))
    branch_ids, primary = _branch_input(dto)
    derived = _derived(onboarding, dto)
    _require_doctor_fields(user_type, role_name, branch_ids, {
        **dto, **derived, "staffCategory": (onboarding or {}).get("staffCategory")})
    password = hash_password(dto["password"])
    first, last = _split_name(dto["fullName"])
    try:
        with engine.begin() as conn:
            user_id = str(repo.insert_user(conn, {
                "email": dto["email"].strip().lower(), "password": password,
                "role": dto["roleId"], "t": tenant_id, "type": user_type,
                "active": True if dto.get("isActive") is None else dto["isActive"]}))
            values = profiles.profile_fields(conn, tenant_id, onboarding, None, True)
            values.update({
                "userId": user_id, "firstName": first, "lastName": last,
                "department": department["name"] if department else None,
                "departmentId": str(department["id"]) if department else None,
                "jobRole": _trim(dto.get("designation")) or _trim(dto.get("username")),
                "branchId": primary,
                "consultationFee": _trim(dto.get("consultationFee")),
            })
            for key in ("phoneNumber", "bio", "designation", "specialization", "workingDays",
                        "workingHours", "emergencyContactName", "emergencyContactPhone",
                        "emergencyContactRelation"):
                values[key] = _trim(dto.get(key))
            for key in ("licenseNo", "qualification", "experience"):
                values[key] = _trim(dto.get(key)) or derived.get(key)
            profile_repo.insert_row(conn, "user_profiles", values)
            if onboarding:
                profiles.persist_collections(conn, tenant_id, user_id, onboarding, actor.id)
            _sync_branches(conn, tenant_id, user_id, branch_ids, primary)
            if onboarding and onboarding.get("schedule"):
                schedule.sync(
                    conn, tenant_id=tenant_id, user_id=user_id, dto=onboarding["schedule"],
                    department_id=values["departmentId"], branch_ids=branch_ids,
                    primary_branch_id=primary, require_department=True)
            mapped = records.detail(conn, records.find_user(conn, user_id, tenant_id), tenant_id)
            log_activity(conn, request, actor, "CREATE", "user", user_id, None,
                         records.journal(mapped))
    except IntegrityError as error:
        raise _write_error(error) from None
    publish_for_tenant(tenant_id)
    return mapped


def update_user(engine: Engine, actor: User, request: Request, user_id: str, dto: dict) -> dict:
    tenant_id = actor.tenant_id
    onboarding = dto.get("staffOnboarding")
    with engine.connect() as conn:
        _require(conn, actor, _UPDATE)
        _managed(conn, actor, user_id, for_change=True)
    try:
        with engine.begin() as conn:
            user = records.find_user(conn, user_id, tenant_id)
            user_id = str(user["id"])
            if dto.get("isActive") is False and user["isActive"]:
                _not_owner(user, "deactivated")
            before = records.detail(conn, user, tenant_id)
            current = user["profile"] or {}
            department = None
            if "departmentId" in dto:
                department = _department(
                    conn, tenant_id, dto["departmentId"], current.get("departmentId"))
            changes = {}
            email = dto.get("email")
            if email and email.strip().lower() != user["email"].lower():
                if is_user_email_taken(conn, email=email, user_type=user["userType"],
                                       tenant_id=tenant_id, exclude_user_id=user_id):
                    raise bad_request(
                        "This email is already used by another staff member at this clinic."
                        " Please use a different email address."
                        if user["userType"] == "TENANT" else _EMAIL_TAKEN)
                changes["email"] = email.strip().lower()
            role_changed = bool(dto.get("roleId")) and dto["roleId"] != before["roleId"]
            was_active = user["isActive"]
            reason = ("user_deactivated" if dto.get("isActive") is False and was_active
                      else "role_changed" if role_changed
                      else "password_set_by_admin" if dto.get("password") else None)
            role_name = user["roleName"]
            if role_changed:
                _assert_role_change(conn, actor, user)
                role_name = _assignable_role(conn, actor, dto["roleId"])
                changes["roleId"] = dto["roleId"]

            moved = any(key in dto for key in _BRANCH_KEYS)
            if moved:
                branch_ids, primary = _branch_input(dto)
            else:
                primary = before["branchId"]
                branch_ids = [a["branchId"] for a in user["assignments"]] or (
                    [primary] if primary else [])

            def merged(key):
                return dto[key] if key in dto else current.get(key)

            held = {key: merged(key) for key in (
                "departmentId", "designation", "specialization", "licenseNo", "qualification",
                "experience")}
            _require_doctor_fields(user["userType"], role_name, branch_ids, {
                **held,
                "staffCategory": (onboarding or {}).get("staffCategory")
                or current.get("staffCategory"),
                **_derived(onboarding, held),
            })
            if dto.get("password"):
                changes["password"] = hash_password(dto["password"])
                changes["passwordChangedAt"] = now_local()
            if isinstance(dto.get("isActive"), bool):
                if user_id == actor.id and dto["isActive"] is False:
                    raise bad_request("You cannot deactivate your own account.")
                changes["isActive"] = dto["isActive"]
            profiles.save_changes(conn, "users", user, changes)

            row = user["profile"]
            if not row:
                row = repo.insert_blank_profile(conn, user_id)
            values = _profile_changes(dto, row, department, onboarding)
            values.update(profiles.profile_fields(conn, tenant_id, onboarding, row, False))
            profiles.save_changes(conn, "user_profiles", row, values)
            if onboarding:
                profiles.persist_collections(conn, tenant_id, user_id, onboarding, actor.id)
            if moved or "roleId" in dto:
                _sync_branches(conn, tenant_id, user_id, branch_ids, primary)
            if onboarding and onboarding.get("schedule"):
                schedule.sync(
                    conn, tenant_id=tenant_id, user_id=user_id, dto=onboarding["schedule"],
                    department_id=row.get("departmentId"), branch_ids=branch_ids,
                    primary_branch_id=primary, require_department=True)
            mapped = records.detail(conn, records.find_user(conn, user_id, tenant_id), tenant_id)
            log_activity(conn, request, actor, "UPDATE", "user", user_id,
                         records.journal(before), records.journal(mapped))
            if reason:
                sessions.revoke_all(conn, user_id=user_id, reason=reason, actor=_actor_row(actor),
                                    context=audit_context(request))
    except IntegrityError as error:
        raise _write_error(error) from None
    publish_for_tenant(tenant_id)
    notify_changes(engine, actor, before, mapped, password_set=bool(dto.get("password")),
                   was_active=was_active)
    return mapped


def _assert_role_change(conn: Connection, actor: User, user: dict) -> None:
    if user["isTenantOwner"]:
        who = "platform" if user["userType"] == "ADMIN" else "clinic"
        raise forbidden(f"The {who} owner's role cannot be changed.")
    if actor.type == "ADMIN":
        return
    if str(user["id"]) == actor.id:
        raise forbidden(
            "You cannot change your own role. Send a role change request from My Profile and a"
            " Director will review it.")
    if _pharmacy(actor):
        return
    if _actor_role(conn, actor) not in TENANT_ADMIN_ROLES:
        raise forbidden("Only a Director can change a staff member's role.")


def _profile_changes(dto: dict, row: dict, department: dict | None, onboarding) -> dict:
    values = {}
    if "fullName" in dto:
        values["firstName"], values["lastName"] = _split_name(dto["fullName"])
    for key in ("phoneNumber", "bio", "specialization", "licenseNo", "qualification",
                "experience", "consultationFee", "workingDays", "workingHours",
                "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation"):
        if key in dto:
            values[key] = _trim(dto[key])
    if "departmentId" in dto:
        values["departmentId"] = str(department["id"]) if department else None
        values["department"] = department["name"] if department else None
    if "username" in dto:
        values["jobRole"] = _trim(dto["username"])
    if "designation" in dto:
        values["designation"] = _trim(dto["designation"])
        values["jobRole"] = (values["designation"] or values.get("jobRole", row.get("jobRole"))
                             or _trim(dto.get("username")))
    if onboarding:
        def held(key):
            return dto[key] if dto.get(key) is not None else values.get(key, row.get(key))

        values.update(_derived(
            onboarding, {k: held(k) for k in ("licenseNo", "qualification", "experience")}))
    return values


def update_status(engine: Engine, actor: User, request: Request, user_id: str,
                  active: bool) -> dict:
    tenant_id = actor.tenant_id
    with engine.connect() as conn:
        _require(conn, actor, _UPDATE)
        _managed(conn, actor, user_id, for_change=True)
    with engine.begin() as conn:
        user = records.find_user(conn, user_id, tenant_id)
        user_id = str(user["id"])
        if not active and user["isActive"]:
            _not_owner(user, "deactivated")
        if user_id == actor.id and not active:
            raise bad_request("You cannot deactivate your own account.")
        was_active = user["isActive"]
        profiles.save_changes(conn, "users", user, {"isActive": active})
        fresh = records.find_user(conn, user_id, tenant_id)
        mapped = records.detail(conn, fresh, tenant_id, onboarding=False, assignments=False)
        log_activity(conn, request, actor, "STATUS_CHANGE", "user", user_id,
                     {"isActive": was_active}, {"isActive": active})
        if not active:
            sessions.revoke_all(conn, user_id=user_id, reason="user_deactivated",
                                actor=_actor_row(actor), context=audit_context(request))
    publish_for_tenant(tenant_id)
    if was_active != active:
        if active:
            notify_member(engine, actor, user_id, "Account reactivated",
                          "An administrator reactivated your account. You can sign in again.",
                          "success")
        else:
            notify_member(
                engine, actor, user_id, "Account deactivated",
                "An administrator deactivated your account. You can no longer sign in; contact"
                " your clinic administrator if this is unexpected.", "warning")
    return mapped


def delete_user(engine: Engine, actor: User, request: Request, user_id: str) -> dict:
    tenant_id = actor.tenant_id
    with engine.connect() as conn:
        _require(conn, actor, _DELETE)
        user = _managed(conn, actor, user_id, for_change=True)
        user_id = str(user["id"])
        _not_owner(user, "deleted")
        if user["email"].lower() == SEEDED_ADMIN_EMAIL:
            raise bad_request("The seeded admin account cannot be deleted.")
        if user_id == actor.id:
            raise bad_request("You cannot delete your own account.")
        snapshot = records.detail(conn, user, tenant_id, onboarding=False)
    notify_member(
        engine, actor, user_id, "Account removed",
        "An administrator removed your staff account. You can no longer sign in; contact your"
        " clinic administrator if this is unexpected.", "warning")
    with engine.begin() as conn:
        repo.soft_delete_user(conn, user_id, tenant_id)
        sessions.revoke_all(conn, user_id=user_id, reason="user_deleted",
                            actor=_actor_row(actor), context=audit_context(request))
        log_activity(conn, request, actor, "DELETE", "user", user_id,
                     records.journal(snapshot), None)
    publish_for_tenant(tenant_id)
    return {"deleted": True}


# Sessions

def _session_target(conn: Connection, actor: User, user_id: str) -> str:
    target = _managed(conn, actor, user_id, for_change=True)
    if (str(target["tenantId"]) != actor.tenant_id or target["userType"] == "ADMIN"
            or target["email"].lower() == SEEDED_ADMIN_EMAIL):
        raise forbidden("You cannot manage this account's sessions.")
    return str(target["id"])


def list_sessions(engine: Engine, actor: User, user_id: str, query: dict):
    with engine.connect() as conn:
        _require(conn, actor, _READ)
        target = _session_target(conn, actor, user_id)
    return sessions.list_active(engine, query, target, None, tenant_id=actor.tenant_id)


def revoke_sessions(engine: Engine, actor: User, request: Request, user_id: str) -> dict:
    with engine.begin() as conn:
        _require(conn, actor, _UPDATE)
        target = _session_target(conn, actor, user_id)
        count = sessions.revoke_all(conn, user_id=target, reason="admin_revoked",
                                    actor=_actor_row(actor), context=audit_context(request))
    return {"revokedCount": count}


def revoke_session(engine: Engine, actor: User, request: Request, user_id: str,
                   session_id: str) -> dict:
    with engine.begin() as conn:
        _require(conn, actor, _UPDATE)
        target = _session_target(conn, actor, user_id)
        count = sessions.revoke_session(
            conn, session_id=session_id, owner_id=target, reason="admin_revoked",
            actor=_actor_row(actor), context=audit_context(request))
    if not count:
        raise not_found("Session not found or already ended.")
    return {"revokedCount": count}
