"""A member asking for a different role, and a Director answering.
Port of role-change-requests.service.ts."""

import datetime as dt

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import staff_detail
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import TENANT_ADMIN_ROLES
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.core.staff_notify import notify_staff
from app.modules.role_change_requests.repository import role_change_requests_repository as repo
from app.modules.role_change_requests.entity.role_change_requests_entity import REVIEW_PAGE_URL


def _full_name(first, last, email) -> str:
    return " ".join(x for x in (first, last) if x).strip() or email or "A staff member"


def _response(row) -> dict:
    return {
        "id": str(row["id"]),
        "userId": str(row["userId"]),
        "userName": _full_name(row["firstName"], row["lastName"], row["email"]),
        "userEmail": row["email"] or "",
        "currentRoleName": row["currentName"],
        "requestedRoleId": str(row["requestedRoleId"]),
        "requestedRoleName": row["requestedName"] or "",
        "reason": row["reason"],
        "status": row["status"],
        "createdAt": iso_utc(row["createdAt"]),
        "reviewedByName": _full_name(row["reviewerFirst"], row["reviewerLast"],
                                     row["reviewerEmail"]) if row["reviewerId"] else None,
        # Written by the application in local time.
        "reviewedAt": staff_detail.plain(row["reviewedAt"]),
        "reviewNote": row["reviewNote"],
    }


def _member(conn: Connection, user: User):
    if user.type != "TENANT":
        raise forbidden("Role change requests are for clinic staff.")
    row = repo.find_member(conn, user.id, user.tenant_id)
    if not row:
        raise not_found("Your account was not found.")
    return row


def _assert_director(conn: Connection, user: User) -> None:
    refused = forbidden("Only a Director reviews role changes.")
    if user.type != "TENANT":
        raise refused
    role = repo.role_name_of_user(conn, user.id, user.tenant_id)
    if (role or "").strip().lower() not in TENANT_ADMIN_ROLES:
        raise refused


def _find(conn: Connection, tenant_id: str, request_id: str):
    row = repo.find_request(conn, tenant_id, request_id)
    if not row:
        raise not_found("Role change request not found.")
    return row


def _role(conn: Connection, tenant_id: str, role_id: str):
    return repo.find_role(conn, tenant_id, role_id)


def requestable_roles(engine: Engine, user: User) -> list:
    with engine.connect() as conn:
        member = _member(conn, user)
        rows = repo.list_roles(conn, user.tenant_id)
    return [{"id": str(r["id"]), "name": r["name"]} for r in rows
            if r["id"] != member["roleId"] and r["scope"] != "pharmacy"]


def get_mine(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        member = _member(conn, user)
        latest = repo.latest_for_user(conn, user.tenant_id, user.id)
    return {"canRequest": not member["isTenantOwner"],
            "latest": _response(latest) if latest else None}


def create(engine: Engine, user: User, body: dict) -> dict:
    with engine.begin() as conn:
        member = _member(conn, user)
        if member["isTenantOwner"]:
            raise bad_request("The clinic owner's role cannot be changed.")
        role = _role(conn, user.tenant_id, body["requestedRoleId"])
        if not role or role["scope"] == "pharmacy":
            raise bad_request("Choose one of the clinic roles.")
        if role["id"] == member["roleId"]:
            raise bad_request("You already have this role.")
        if repo.has_pending(conn, user.tenant_id, user.id):
            raise bad_request("You already have a role change request waiting for a Director.")
        request_id = repo.insert_request(conn, user.tenant_id, user.id, member["roleId"],
                                         str(role["id"]), body["reason"])
    name = _full_name(member["firstName"], member["lastName"], member["email"])
    notify_staff(
        engine, user.tenant_id, "staff_role_change", directors=True, actor_user_id=user.id,
        title="Role change request", message=f"{name} asked to become {role['name']}.",
        entity_type="role_change_request", entity_id=request_id, action_label="Review request",
        action_url=REVIEW_PAGE_URL, kind="warning",
    )
    with engine.connect() as conn:
        return _response(_find(conn, user.tenant_id, request_id))


def list_for_review(engine: Engine, user: User, status: str | None) -> list:
    with engine.connect() as conn:
        _assert_director(conn, user)
        rows = repo.list_requests(conn, user.tenant_id, status)
    return [_response(row) for row in rows]


def _reviewable(conn: Connection, user: User, request_id: str):
    _assert_director(conn, user)
    row = _find(conn, user.tenant_id, request_id)
    if row["status"] != "Pending":
        raise bad_request("This request has already been answered.")
    if str(row["userId"]) == user.id:
        raise forbidden("Another Director has to review your own role change request.")
    return row


def _answer(conn: Connection, user: User, request_id: str, status: str, note) -> None:
    repo.answer_request(conn, user.tenant_id, request_id, status, user.id, dt.datetime.now(),
                        note)


def _sync_branches(conn: Connection, tenant_id: str, member: dict) -> None:
    """syncUserAssignments with the member's current branches."""
    user_id = str(member["id"])
    ids = list(dict.fromkeys(str(a["branchId"]) for a in member["assignments"] if a["branchId"]))
    primary = (member["profile"] or {}).get("branchId")
    primary = str(primary) if primary else None
    if not ids:
        repo.drop_branch_assignments(conn, tenant_id, user_id)
        repo.point_profile_at_branch(conn, user_id, None)
        return
    if primary and primary not in ids:
        raise bad_request("Primary branch must be one of the assigned branches.")
    primary = primary or ids[0]
    if repo.count_available_branches(conn, tenant_id, ids) != len(ids):
        raise forbidden("One or more branches are not available")
    repo.drop_branch_assignments(conn, tenant_id, user_id)
    for branch_id in ids:
        repo.insert_branch_assignment(conn, tenant_id, user_id, branch_id, branch_id == primary)
    repo.point_profile_at_branch(conn, user_id, primary)


def _change_role(request: Request, actor: User, member_id: str, role_id: str) -> None:
    """applyUserUpdate({roleId}) without the doctor-profile rules: same guards, journal,
    ended sessions and notice as a Director's direct change."""
    engine, tenant_id = request.app.state.engine, actor.tenant_id
    with engine.begin() as conn:
        member = staff_detail.find_user(conn, tenant_id, member_id)
        before = staff_detail.to_detail(conn, tenant_id, member)
        if member["isTenantOwner"]:
            raise forbidden("The platform owner's role cannot be changed."
                            if member["userType"] == "ADMIN"
                            else "The clinic owner's role cannot be changed.")
        if not _role(conn, tenant_id, role_id):
            raise bad_request("Invalid role selected.")
        repo.set_user_role(conn, tenant_id, member_id, role_id)
        if not member["profile"]:
            repo.insert_blank_profile(conn, member_id)
        _sync_branches(conn, tenant_id, member)
        after = staff_detail.load_detail(conn, tenant_id, member_id)
        log_activity(conn, request, actor, "UPDATE", "user", member_id,
                     staff_detail.journal_form(before), staff_detail.journal_form(after))
        revoked = repo.revoke_user_sessions(conn, actor.id, member_id)
        if revoked:
            log_activity(conn, request, actor, "STATUS_CHANGE", "user_session", member_id, None, {
                "revoked": True, "scope": "all", "targetUserId": member_id,
                "reason": "role_changed", "revokedCount": revoked, "keptSessionId": None})
    _notify_account_change(engine, actor, before, after)


def _branch_key(detail: dict) -> tuple:
    return sorted(detail["branchIds"]), detail["primaryBranchId"]


def _notify_account_change(engine: Engine, actor: User, before: dict, after: dict) -> None:
    changes = []
    if _branch_key(before) != _branch_key(after):
        names = [f"{b['name']} (primary)" if b["isPrimary"] else b["name"]
                 for b in after["branches"]]
        changes.append(f"your branches are now {', '.join(names)}" if names
                       else "you were removed from all branches")
    if before["roleId"] != after["roleId"]:
        role = after["roleName"] if after["roleName"] is not None else "unassigned"
        changes.append(f"your role is now {role}")
    if not changes or actor.id == after["id"]:
        return
    sentence = "; ".join(changes)
    notify_staff(
        engine, actor.tenant_id, "staff_account_changed", user_ids=[after["id"]],
        actor_user_id=actor.id, title="Your account was changed",
        message=f"{sentence[0].upper()}{sentence[1:]}.", entity_type="staff_account",
        entity_id=after["id"], action_label="Open my profile", action_url="/account/profile",
        kind="info" if after["isActive"] else "warning",
    )


def approve(request: Request, user: User, request_id: str, note: str | None) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        row = _reviewable(conn, user, request_id)
        member = repo.member_role_id(conn, str(row["userId"]), user.tenant_id)
    if not member:
        raise not_found("This member no longer exists.")
    if member[0] != row["requestedRoleId"]:
        _change_role(request, user, str(row["userId"]), str(row["requestedRoleId"]))
    with engine.begin() as conn:
        _answer(conn, user, str(row["id"]), "Approved", (note or "").strip() or None)
    notify_staff(
        engine, user.tenant_id, "staff_role_change", user_ids=[str(row["userId"])],
        actor_user_id=user.id, title="Role change approved",
        message=(f"Your role is now {row['requestedName'] or 'updated'}."
                 " Sign in again to use it."),
        entity_type="role_change_request", entity_id=str(row["id"]), action_label="Open profile",
        action_url="/account/profile", kind="success",
    )
    with engine.connect() as conn:
        return _response(_find(conn, user.tenant_id, request_id))


def reject(engine: Engine, user: User, request_id: str, note: str) -> dict:
    with engine.begin() as conn:
        row = _reviewable(conn, user, request_id)
        _answer(conn, user, str(row["id"]), "Rejected", note)
    notify_staff(
        engine, user.tenant_id, "staff_role_change", user_ids=[str(row["userId"])],
        actor_user_id=user.id, title="Role change not approved",
        message=(f"Your request to become {row['requestedName'] or 'another role'}"
                 f" was not approved: {note}"),
        entity_type="role_change_request", entity_id=str(row["id"]), action_label="Open profile",
        action_url="/account/profile", kind="warning",
    )
    with engine.connect() as conn:
        return _response(_find(conn, user.tenant_id, request_id))
