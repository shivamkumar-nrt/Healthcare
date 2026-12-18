"""Port of patient-notifications.service.ts, limited to the patient's own notices."""

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import sse
from app.core.activity import log_activity
from app.common.guards.auth import User, is_uuid
from app.core.clock import now_local
from app.common.filters.errors import ApiError, not_found
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.modules.patient_portal_notifications.repository import patient_portal_notifications_repository as repo
from app.modules.patient_portal_notifications.entity.patient_portal_notifications_entity import CHANGED

hub = sse.Hub()

def require_patient(conn: Connection, patient_id: str) -> None:
    if not repo.patient_exists(conn, patient_id):
        raise not_found("Patient not found")


def check_patient(engine: Engine, patient_id: str) -> None:
    with engine.connect() as conn:
        require_patient(conn, patient_id)


def _tenants(conn: Connection, patient_id: str) -> list[str]:
    """Only clinics the patient is still registered with."""
    require_patient(conn, patient_id)
    return [str(t) for t in repo.linked_tenants(conn, patient_id)]


def _response(row) -> dict:
    return {
        **{key: row[key] for key in ("id", "title", "message", "type", "clinicName",
                                     "entityType", "entityId", "actionLabel", "actionUrl")},
        "isRead": row["readAt"] is not None, "readAt": local_iso(row["readAt"]),
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def list_notifications(request: Request, user: User, query: dict):
    with request.app.state.engine.connect() as conn:
        params = {"p": user.id, "tenants": _tenants(conn, user.id)}
        rows, meta, links = repo.paginate_mine(conn, query, params)
    return [_response(row) for row in rows], meta, links


def _find(conn: Connection, notification_id: str, user: User, tenants: list[str]):
    row = None
    if tenants:
        if not is_uuid(notification_id):
            raise ApiError(500, "Internal server error")  # NestJS lets the database refuse it
        row = repo.find_mine(conn, user.id, tenants, notification_id)
    if not row:
        raise not_found("Patient notification not found")
    return row


def _journal(request, conn, user, tenant_id, action, entity_id, old, new) -> None:
    log_activity(conn, request, User(user.id, "PATIENT", tenant_id), action,
                 "patient_notification", entity_id, old, new)


def _publish(patient_id: str, reason: str, tenant_id, notification_id: str | None = None) -> None:
    event = {"type": CHANGED, "reason": reason, "patientId": patient_id, "tenantId": tenant_id}
    if notification_id:
        event["notificationId"] = notification_id
    hub.publish(patient_id, CHANGED, {**event, "timestamp": sse.now()})


def mark_read(request: Request, user: User, notification_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        tenants = _tenants(conn, user.id)
        row = _find(conn, notification_id, user, tenants)
        if row["readAt"] is not None:
            return _response(row)
        repo.mark_read(conn, row["id"], now_local())
        saved = _find(conn, notification_id, user, tenants)
        mapped = _response(saved)
        # NestJS masks the Date it has just set into {}.
        _journal(request, conn, user, row["tenantId"], "UPDATE", row["id"], _response(row),
                 {**mapped, "readAt": {}})
    _publish(user.id, "read", row["tenantId"], row["id"])
    return mapped


def mark_all_read(request: Request, user: User) -> dict:
    with request.app.state.engine.begin() as conn:
        tenants = _tenants(conn, user.id)
        count = repo.mark_all_read(conn, user.id, tenants, now_local()) if tenants else 0
        if count:
            _journal(request, conn, user, None, "UPDATE", user.id,
                     {"unreadCount": count}, {"unreadCount": 0})
    if count:
        _publish(user.id, "read_all", None)
    return {"updatedCount": count}


def delete(request: Request, user: User, notification_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        row = _find(conn, notification_id, user, _tenants(conn, user.id))
        repo.soft_delete(conn, row["id"])
        _journal(request, conn, user, row["tenantId"], "DELETE", row["id"], _response(row), None)
    _publish(user.id, "deleted", row["tenantId"], row["id"])
    return {"deleted": True}
