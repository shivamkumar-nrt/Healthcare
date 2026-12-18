"""The UsersService methods behind invites: create an invited member, apply an
update to a record, answer a submitted onboarding. The users module's other
routes are not part of this package."""

import datetime as dt
import secrets
from dataclasses import dataclass

from fastapi import Request
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from app.core import audit, sessions, staff_detail, staff_notify
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.passwords import hash_password
from app.common.guards.permissions import assert_permission
from app.core.setup_guide_live import publish_for_tenant
from app.core.user_email import is_user_email_taken
from app.modules.staff_invites.repository import staff_invites_members_repository as repo
from app.modules.staff_invites.service import staff_invites_onboarding_service as onboarding
from app.modules.staff_invites.service import staff_invites_timings_service as timings
from app.modules.staff_invites.entity.staff_invites_entity import DIRECTORS, DUPLICATE_EMAIL


@dataclass(frozen=True)
class Actor:
    """Who is acting: a signed-in user, or a member through their own link."""

    id: str
    tenant_id: str
    type: str
    audit: audit.AuditContext

    @classmethod
    def of(cls, request: Request, user: User) -> "Actor":
        return cls(user.id, user.tenant_id, user.type, audit.AuditContext(
            request_id=request.headers.get("x-request-id"),
            ip=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent")))

    @classmethod
    def member(cls, user_id: str, tenant_id: str) -> "Actor":
        return cls(user_id, tenant_id, "TENANT", audit.AuditContext())


def require(conn: Connection, actor: Actor, admin: tuple, tenant: tuple) -> None:
    for key in admin if actor.type == "ADMIN" else tenant:
        try:
            assert_permission(conn, actor.id, actor.type, key, actor.tenant_id)
            return
        except Exception:
            continue
    raise forbidden("Permission denied")


def assert_can_invite(conn: Connection, actor: Actor) -> None:
    require(conn, actor, ("admin:user:create",), ("tenant:staff:create",))


def _require_update(conn: Connection, actor: Actor) -> None:
    require(conn, actor, ("admin:user:update", "admin:user:edit"), ("tenant:staff:update",))


def _journal(conn: Connection, actor: Actor, action: str, entity_id: str, old, new) -> None:
    audit.record(conn, actor.audit, tenant_id=actor.tenant_id, actor_id=actor.id,
                 actor_type=actor.type, action=action, entity_type="user", entity_id=entity_id,
                 old=None if old is None else staff_detail.journal_form(old),
                 new=staff_detail.journal_form(new))


def _split_name(full_name: str) -> tuple[str, str]:
    first, _, rest = " ".join(full_name.split()).partition(" ")
    return first, rest


def _assert_email_free(conn: Connection, actor: Actor, email: str, user_type: str,
                       exclude=None) -> None:
    if is_user_email_taken(conn, email=email, user_type=user_type, tenant_id=actor.tenant_id,
                           exclude_user_id=exclude):
        raise bad_request(
            "This email is already used by another staff member at this clinic. Please use a"
            " different email address." if user_type == "TENANT" else DUPLICATE_EMAIL)


def _department(conn: Connection, tenant_id: str, department_id, current=None) -> dict | None:
    if not department_id:
        return None
    found = repo.find_department(conn, tenant_id, department_id)
    if not found:
        raise bad_request("Invalid department selected.")
    # A closed department may be kept, not newly chosen.
    if not found["isActive"] and department_id != current:
        raise bad_request("That department is no longer active. Choose another one.")
    return {"id": str(found["id"]), "name": found["name"]}


def _actor_role(conn: Connection, actor: Actor) -> tuple[str, str | None]:
    row = repo.find_actor_role(conn, actor.id, actor.tenant_id)
    return ((row.name or "").strip().lower(), str(row.id)) if row else ("", None)


def _assignable_role(conn: Connection, actor: Actor, role_id: str) -> dict:
    role = repo.find_role(conn, actor.tenant_id, role_id)
    if not role:
        raise bad_request("Invalid role selected.")
    if actor.type != "ADMIN":
        actor_name, actor_role_id = _actor_role(conn, actor)
        director = actor_name in DIRECTORS
        name = (role["name"] or "").strip().lower()
        allowed = True
        if name in DIRECTORS:
            allowed = director
        elif role["isPrimary"] == 1 and name == "pharmacy admin":
            allowed = director or bool(
                repo.role_has_operators_permission(conn, actor_role_id))
        if not allowed:
            raise forbidden("You cannot assign this role.")
    return dict(role)


def _sync_branches(conn: Connection, tenant_id: str, user_id: str, branch_ids: list,
                   primary) -> None:
    ids = list(dict.fromkeys(i for i in branch_ids if i))
    if not ids:
        repo.clear_branch_assignments(conn, tenant_id, user_id)
        repo.set_primary_branch(conn, user_id, None)
        return
    if primary and primary not in ids:
        raise bad_request("Primary branch must be one of the assigned branches.")
    primary = primary or ids[0]
    count = repo.count_active_branches(conn, tenant_id, ids)
    if count != len(ids):
        raise forbidden("One or more branches are not available")
    repo.clear_branch_assignments(conn, tenant_id, user_id)
    for branch_id in ids:
        repo.insert_branch_assignment(conn, tenant_id, user_id, branch_id, branch_id == primary)
    repo.set_primary_branch(conn, user_id, primary)


def _write_profile(conn: Connection, user_id: str, profile: dict | None, fields: dict) -> None:
    """Saves only what differs, so updatedAt moves only when something changed."""
    if profile is None:
        fields = {"userId": user_id, "firstName": "", "lastName": "", **fields}
        repo.insert_profile(conn, fields)
        return
    changed = {key: value for key, value in fields.items()
               if staff_detail.plain(profile.get(key)) != staff_detail.plain(value)
               and not (profile.get(key) is not None and str(profile[key]) == str(value))}
    if not changed:
        return
    repo.update_profile(conn, profile["id"], changed)


def create_invited(engine: Engine, actor: Actor, body: dict) -> dict:
    with engine.connect() as conn:
        assert_can_invite(conn, actor)
        user_type = "ADMIN" if actor.type == "ADMIN" else "TENANT"
        _assert_email_free(conn, actor, body["email"], user_type)
        _assignable_role(conn, actor, body["roleId"])
    # A random password nobody knows; the member sets their own on submit.
    password = hash_password(secrets.token_urlsafe(32))
    first, last = _split_name(body["fullName"])
    designation = (body.get("designation") or "").strip() or None
    try:
        with engine.begin() as conn:
            department = _department(conn, actor.tenant_id, body.get("departmentId"))
            user_id = str(repo.insert_user(
                conn, body["email"].strip().lower(), password, body["roleId"],
                actor.tenant_id, user_type))
            fields = onboarding.profile_fields(
                conn, actor.tenant_id, {"onboardingStatus": "invited"}, allocate_code=True)
            _write_profile(conn, user_id, None, {
                **fields, "firstName": first, "lastName": last, "designation": designation,
                "jobRole": designation, "branchId": body["primaryBranchId"],
                "departmentId": department["id"] if department else None})
            _sync_branches(conn, actor.tenant_id, user_id, [body["primaryBranchId"]],
                           body["primaryBranchId"])
            created = staff_detail.load_detail(conn, actor.tenant_id, user_id)
            _journal(conn, actor, "CREATE", user_id, None, created)
    except IntegrityError as error:
        if "email" in str(error.orig).lower():
            raise bad_request(DUPLICATE_EMAIL) from None
        raise
    publish_for_tenant(actor.tenant_id)
    return created


def _clean(value):
    return (value or "").strip() or None


def _doctor_rules(user: dict, role_name: str, branch_ids: list, body: dict,
                  profile: dict) -> None:
    if user["userType"] == "ADMIN":
        return
    if not branch_ids:
        raise bad_request("At least one branch is required for staff members.")
    name = (role_name or "").strip().lower()
    if "doctor" not in name and name != "clinician":
        return

    def pick(key):
        if key in body:
            return body[key]
        value = profile.get(key)
        return None if value is None else str(value)

    stored = {key: profile.get(key) for key in ("licenseNo", "qualification", "experience")}
    values = {key: pick(key) for key in (
        "departmentId", "designation", "specialization", "licenseNo", "qualification",
        "experience")}
    extra = body.get("staffOnboarding")
    category = (extra or {}).get("staffCategory") or profile.get("staffCategory")
    values |= onboarding.derived_doctor_fields(extra, stored)
    shown = onboarding.collects(category)
    checks = (("departmentId", "department", True), ("designation", "designation", True),
              ("qualification", "qualification", shown["qualification"]),
              ("experience", "experience", shown["experience"]),
              ("licenseNo", "license / registration number", shown["licence"]),
              ("specialization", "specialization", True))
    missing = [label for key, label, asked in checks
               if asked and not (values.get(key) or "").strip()]
    if missing:
        raise bad_request(f"Doctor staff members require {', '.join(missing)}.")


def apply_update(engine: Engine, actor: Actor, user_id: str, body: dict,
                 enforce_doctor: bool = True) -> dict:
    """applyUserUpdate for the fields an invite or self-onboarding can send."""
    try:
        with engine.begin() as conn:
            mapped, before, password_set = _apply(conn, actor, user_id, body, enforce_doctor)
    except IntegrityError as error:
        if "email" in str(error.orig).lower():
            raise bad_request(DUPLICATE_EMAIL) from None
        raise
    publish_for_tenant(actor.tenant_id)
    _notify_changes(engine, actor, before, mapped, password_set)
    return mapped


def _apply(conn: Connection, actor: Actor, user_id: str, body: dict, enforce_doctor: bool):
    user = staff_detail.find_user(conn, actor.tenant_id, user_id)
    profile = user["profile"] or {}
    old = staff_detail.to_detail(conn, actor.tenant_id, user)
    current_department = str(profile["departmentId"]) if profile.get("departmentId") else None
    department = (_department(conn, actor.tenant_id, body["departmentId"], current_department)
                  if "departmentId" in body else None)
    changes: dict = {}
    email = body.get("email")
    if email and email.strip().lower() != user["email"].lower():
        _assert_email_free(conn, actor, email, user["userType"], exclude=user_id)
        changes["email"] = email.strip().lower()

    old_role = str(user["roleId"]) if user["roleId"] else None
    role_changed = bool(body.get("roleId")) and body["roleId"] != old_role
    password = body.get("password")
    role_name = user["roleName"]
    if role_changed:
        if user["isTenantOwner"]:
            owner = "platform" if user["userType"] == "ADMIN" else "clinic"
            raise forbidden(f"The {owner} owner's role cannot be changed.")
        if actor.type != "ADMIN":
            if user_id == actor.id:
                raise forbidden("You cannot change your own role. Send a role change request from"
                                " My Profile and a Director will review it.")
            if _actor_role(conn, actor)[0] not in DIRECTORS:
                raise forbidden("Only a Director can change a staff member's role.")
        role_name = _assignable_role(conn, actor, body["roleId"])["name"]
        changes["roleId"] = body["roleId"]

    has_branches = "branchIds" in body or "primaryBranchId" in body
    if has_branches:
        branch_ids = list(dict.fromkeys(body.get("branchIds") or [body["primaryBranchId"]]))
        wanted = body.get("primaryBranchId")
        primary = wanted if wanted in branch_ids else branch_ids[0]
    else:
        primary = str(profile["branchId"]) if profile.get("branchId") else None
        branch_ids = [str(a["branchId"]) for a in user["assignments"]]
    if enforce_doctor:
        _doctor_rules(user, role_name, branch_ids, body, profile)

    if password:
        changes["password"] = hash_password(password)
        changes["passwordChangedAt"] = dt.datetime.now()
    if changes:
        repo.update_user(conn, user_id, changes)

    fields: dict = {}
    if "fullName" in body:
        fields["firstName"], fields["lastName"] = _split_name(body["fullName"])
    if "phoneNumber" in body:
        fields["phoneNumber"] = _clean(body["phoneNumber"])
    if "departmentId" in body:
        fields["departmentId"] = department["id"] if department else None
        fields["department"] = department["name"] if department else None
    if "designation" in body:
        fields["designation"] = _clean(body["designation"])
        fields["jobRole"] = fields["designation"] or profile.get("jobRole")
    for key in ("specialization", "emergencyContactName", "emergencyContactPhone",
                "emergencyContactRelation"):
        if key in body:
            fields[key] = _clean(body[key])
    extra = body.get("staffOnboarding")
    if extra:
        stored = {key: fields.get(key, profile.get(key))
                  for key in ("licenseNo", "qualification", "experience")}
        fields |= onboarding.derived_doctor_fields(extra, stored)
        fields |= onboarding.profile_fields(conn, actor.tenant_id, extra)
    _write_profile(conn, user_id, user["profile"], fields)
    if extra:
        onboarding.persist_collections(conn, actor.tenant_id, user_id, actor.id, extra)
    if has_branches or "roleId" in body:
        _sync_branches(conn, actor.tenant_id, user_id, branch_ids, primary)
    if extra and extra.get("schedule"):
        department_id = fields.get("departmentId", current_department)
        timings.sync(conn, actor.tenant_id, user_id, extra["schedule"], department_id,
                     branch_ids, primary, require_department=enforce_doctor)

    mapped = staff_detail.load_detail(conn, actor.tenant_id, user_id)
    _journal(conn, actor, "UPDATE", user_id, old, mapped)
    reason = "role_changed" if role_changed else "password_set_by_admin" if password else None
    if reason:
        sessions.revoke_all(
            conn, user_id=user_id, reason=reason, context=actor.audit,
            actor={"id": actor.id, "tenantId": actor.tenant_id, "userType": actor.type})
    return mapped, old, bool(password)


def _notify_changes(engine: Engine, actor: Actor, before: dict, after: dict,
                    password_set: bool) -> None:
    """One notice to the member listing what somebody else changed."""
    if actor.type != "TENANT" or actor.id == after["id"]:
        return
    changes = []
    if password_set:
        changes.append("your password was set by an administrator; use the new password to"
                       " sign in")

    def branch_key(detail):
        return ",".join(sorted(detail["branchIds"])) + "|" + (detail["primaryBranchId"] or "")

    if branch_key(before) != branch_key(after):
        names = [f"{b['name']} (primary)" if b["isPrimary"] else b["name"]
                 for b in after["branches"]]
        changes.append(f"your branches are now {', '.join(names)}" if names
                       else "you were removed from all branches")
    if before["roleId"] != after["roleId"]:
        changes.append(f"your role is now {after['roleName'] or 'unassigned'}")
    if not changes:
        return
    sentence = "; ".join(changes)
    staff_notify.notify_staff(
        engine, actor.tenant_id, "staff_account_changed", user_ids=[after["id"]],
        actor_user_id=actor.id, title="Your account was changed",
        message=f"{sentence[0].upper()}{sentence[1:]}.", entity_type="staff_account",
        entity_id=after["id"], action_label="Open my profile", action_url="/account/profile",
        kind="warning" if password_set or not after["isActive"] else "info")


def update_invited(engine: Engine, actor: Actor, user_id: str, body: dict) -> tuple[dict, bool]:
    with engine.connect() as conn:
        _require_update(conn, actor)
        existing = staff_detail.find_user(conn, actor.tenant_id, user_id)
    if (existing["profile"] or {}).get("onboardingStatus") != "invited":
        raise bad_request("This staff member has already submitted their onboarding. Edit them"
                          " with the full form.")
    email_changed = body["email"].strip().lower() != existing["email"].lower()
    update = {
        "fullName": body["fullName"], "email": body["email"], "roleId": body["roleId"],
        "designation": body.get("designation") or "",
        "primaryBranchId": body["primaryBranchId"], "branchIds": [body["primaryBranchId"]],
    }
    if "departmentId" in body:
        update["departmentId"] = body["departmentId"] or ""
    return apply_update(engine, actor, user_id, update, enforce_doctor=False), email_changed


def review(engine: Engine, actor: Actor, user_id: str, outcome: str, note: str | None) -> dict:
    with engine.begin() as conn:
        _require_update(conn, actor)
        user = staff_detail.find_user(conn, actor.tenant_id, user_id)
        if (user["profile"] or {}).get("onboardingStatus") != "submitted":
            raise bad_request(
                "Only an onboarding the staff member has submitted can be approved."
                if outcome == "approved" else
                "Only an onboarding the staff member has submitted can be sent back or rejected.")
        trimmed = (note or "").strip() or None
        if outcome != "approved" and (not trimmed or len(trimmed) < 3):
            raise bad_request("Say what the staff member needs to correct."
                              if outcome == "correction"
                              else "Give a reason for rejecting this onboarding.")
        old = staff_detail.to_detail(conn, actor.tenant_id, user)
        reviewer = repo.find_reviewer(conn, actor.id)
        reviewer_name = " ".join(p for p in (reviewer or ()) if p).strip() or None
        if outcome == "approved":
            repo.activate_user(conn, user_id, actor.tenant_id)
        status = {"approved": "verified", "correction": "invited", "rejected": "rejected"}
        repo.record_review(conn, user_id, status[outcome], outcome, trimmed, reviewer_name)
        mapped = staff_detail.load_detail(conn, actor.tenant_id, user_id)
        _journal(conn, actor, "UPDATE", user_id, old, mapped)
    if outcome == "approved" and actor.type == "TENANT":
        by = f" by {reviewer_name}" if reviewer_name else ""
        staff_notify.notify_staff(
            engine, actor.tenant_id, "staff_onboarding_decision", user_ids=[user_id],
            actor_user_id=actor.id, title="Onboarding approved",
            message=f"Your onboarding was approved{by}. You can now sign in with your email and"
                    " the password you set.",
            entity_type="staff_onboarding", entity_id=user_id, action_label="Open my profile",
            action_url="/account/profile", kind="success")
    return mapped


def not_found_user():
    return not_found("User not found")
