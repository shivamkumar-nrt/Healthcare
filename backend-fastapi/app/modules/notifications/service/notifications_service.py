"""A user's own notifications."""

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import forbidden, not_found
from app.core.jsnum import local_iso
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.notifications.repository import notifications_repository as repo


def _response(row) -> dict:
    return {
        "id": str(row["id"]), "title": row["title"], "message": row["message"],
        "type": row["type"], "entityType": row["entityType"],
        "entityId": None if row["entityId"] is None else str(row["entityId"]),
        "actionLabel": row["actionLabel"], "actionUrl": row["actionUrl"],
        "isRead": row["readAt"] is not None, "readAt": local_iso(row["readAt"]),
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _journal(data: dict) -> dict:
    # A Date is journalled as {}.
    return {**data, "readAt": None if data["readAt"] is None else {}}


def _params(user: User) -> dict:
    return {"tenant": user.tenant_id, "user": user.id}


def _assert(conn: Connection, user: User, action: str) -> None:
    namespace = "admin" if user.type == "ADMIN" else "tenant"
    assert_permission(conn, user.id, user.type, f"{namespace}:notification:{action}",
                      user.tenant_id)
    if not user.tenant_id:
        raise forbidden("Authenticated user does not have tenant scope.")


def assert_access(engine: Engine, user: User, action: str) -> None:
    with engine.connect() as conn:
        _assert(conn, user, action)


def _find(conn: Connection, user: User, notification_id: str):
    row = repo.find_own(conn, _params(user), notification_id)
    if not row:
        raise not_found("Notification not found")
    return row


def list_notifications(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert(conn, user, "read")
        rows, meta, links = repo.paginate_own(conn, query, _params(user))
    return [_response(row) for row in rows], meta, links


def count_unread(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        _assert(conn, user, "read")
        count = repo.count_unread(conn, _params(user))
    return {"count": count}


def mark_read(request: Request, user: User, notification_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert(conn, user, "update")
        old = _response(_find(conn, user, notification_id))
        if old["isRead"]:
            return old
        row = repo.mark_read(conn, notification_id)
        saved = _response(row)
        log_activity(conn, request, user, "UPDATE", "notification", saved["id"], _journal(old),
                     _journal(saved))
    staff_notice.publish(user.tenant_id, [user.id], "read", notificationId=saved["id"])
    return saved


def mark_all_read(request: Request, user: User) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert(conn, user, "update")
        count = repo.mark_all_read(conn, _params(user))
        if count:
            log_activity(conn, request, user, "UPDATE", "notification", user.id,
                         {"unreadCount": count}, {"unreadCount": 0})
    if count:
        staff_notice.publish(user.tenant_id, [user.id], "read_all")
    return {"updatedCount": count}


def delete_notification(request: Request, user: User, notification_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert(conn, user, "delete")
        old = _response(_find(conn, user, notification_id))
        repo.soft_delete(conn, notification_id)
        log_activity(conn, request, user, "DELETE", "notification", notification_id,
                     _journal(old), None)
    staff_notice.publish(user.tenant_id, [user.id], "deleted", notificationId=notification_id)
    return {"deleted": True}
