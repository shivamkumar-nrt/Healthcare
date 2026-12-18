"""Notifications controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.core import sse
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tenant_context import with_tenant
from app.modules.notifications.service import notifications_service as service
from app.modules.notifications.service import notifications_realtime_service as realtime


def _permission(action: str):
    return with_tenant(require_permission(
        f"admin:notification:{action}", f"tenant:notification:{action}"))


router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


@router.get("")
def list_notifications(request: Request, user: User = Depends(_permission("read"))):
    rows, meta, links = service.list_notifications(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Notifications retrieved successfully")


@router.get("/unread-count")
def unread_count(request: Request, user: User = Depends(_permission("read"))):
    return success(service.count_unread(request.app.state.engine, user),
                   "Unread count retrieved")


@router.get("/stream")
def stream(request: Request, user: User = Depends(_permission("read"))):
    service.assert_access(request.app.state.engine, user, "read")
    return sse.stream(request, realtime.hub, realtime.key(user.tenant_id, user.id),
                      "notification.connected")


@router.patch("/read-all")
def mark_all_read(request: Request, user: User = Depends(_permission("update"))):
    return success(service.mark_all_read(request, user), "Notifications marked as read")


@router.patch("/{notification_id}/read")
def mark_read(notification_id: str, request: Request,
              user: User = Depends(_permission("update"))):
    return success(service.mark_read(request, user, notification_id),
                   "Notification marked as read")


@router.delete("/{notification_id}")
def delete_notification(notification_id: str, request: Request,
                        user: User = Depends(_permission("delete"))):
    return success(service.delete_notification(request, user, notification_id),
                   "Notification deleted successfully")
