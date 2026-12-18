"""Telling a staff member what an administrator changed on their account."""

import logging

from sqlalchemy.engine import Engine

from app.core import lifecycle_notifications as notifications
from app.common.guards.auth import User
from app.modules.users.repository import users_repository as repo

logger = logging.getLogger("klinivate")

_EVENT = "staff_account_changed"
_ENTITY = "staff_account"


def notify_member(engine: Engine, actor: User, member_id: str, title: str, message: str,
                  kind: str = "info") -> None:
    """notifyStaff for one member. Never fails the change that raised it."""
    if actor.type != "TENANT" or not actor.tenant_id or actor.id == member_id:
        return
    content = {
        "title": title, "message": message, "kind": kind, "entityType": _ENTITY,
        "actionLabel": "Open my profile", "actionUrl": "/account/profile",
    }
    try:
        with engine.begin() as conn:
            if notifications._in_app_enabled(engine, actor.tenant_id, _EVENT):
                notifications._upsert(conn, actor.tenant_id, [member_id], content, member_id)
                repo.mark_notice_unread(conn, actor.tenant_id, _ENTITY, member_id)  # raised again
            emails = notifications._emails_for(conn, actor.tenant_id, [member_id], _EVENT, content)
        notifications.send_emails(engine, emails)
    except Exception:
        logger.warning("Staff notice %s for %s was not delivered", _EVENT, member_id)


def notify_changes(engine: Engine, actor: User, before: dict, after: dict, *,
                   password_set: bool, was_active: bool) -> None:
    """One notice listing everything an update changed."""
    changes = []
    if password_set:
        changes.append(
            "your password was set by an administrator; use the new password to sign in")
    if was_active != after["isActive"]:
        changes.append("your account was reactivated" if after["isActive"]
                       else "your account was deactivated")

    def branch_key(record):
        return f"{','.join(sorted(record['branchIds']))}|{record['primaryBranchId'] or ''}"

    if branch_key(before) != branch_key(after):
        names = [f"{b['name']} (primary)" if b["isPrimary"] else b["name"]
                 for b in after["branches"]]
        changes.append(f"your branches are now {', '.join(names)}" if names
                       else "you were removed from all branches")
    if before["roleId"] != after["roleId"]:
        role = after["roleName"] if after["roleName"] is not None else "unassigned"
        changes.append(f"your role is now {role}")
    if not changes:
        return
    sentence = "; ".join(changes)
    notify_member(
        engine, actor, after["id"], "Your account was changed",
        f"{sentence[0].upper()}{sentence[1:]}.",
        "warning" if password_set or not after["isActive"] else "info",
    )
