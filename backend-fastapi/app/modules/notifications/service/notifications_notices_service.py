"""The notices other modules raise: NotificationsService's create/notify methods.

Call them after the change that caused them has committed.
Announcement notices live with announcements; subscription ones in core.staff_notice.
"""

import logging
from urllib.parse import quote

from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice
from app.modules.notifications.repository import notifications_repository as repo
from app.modules.notifications.service import notifications_realtime_service as realtime
from app.modules.notifications.entity.notifications_entity import DISPENSE as _DISPENSE
from app.modules.notifications.entity.notifications_entity import DOCTOR_PATTERNS as _DOCTOR_PATTERNS
from app.modules.notifications.entity.notifications_entity import STOCK_EVENTS as _STOCK_EVENTS

logger = logging.getLogger(__name__)


def _payloads(tenant_id, user_ids: list[str], note: dict) -> list[dict]:
    return [{"actionLabel": None, "actionUrl": None, "type": "info", **note, "userId": user,
             "tenantId": tenant_id} for user in user_ids]


def _upsert(engine: Engine, tenant_id, user_ids: list[str], note: dict, *,
            reset_read: bool) -> None:
    with engine.begin() as conn:
        staff_notice.upsert_notifications(
            conn, _payloads(tenant_id, user_ids, note), reset_read=reset_read)
    realtime.publish(tenant_id, user_ids, "created")


def _shown(engine: Engine, tenant_id, event: str) -> bool:
    with engine.connect() as conn:
        return staff_notice.in_app_enabled(conn, tenant_id, event)


def _emails(engine: Engine, tenant_id, event: str, user_ids: list[str], title: str,
            message: str) -> None:
    for email in staff_notice.user_emails(engine, user_ids):
        staff_notice.send_for_event(engine, tenant_id, event, title, message, email)


def _holders(engine: Engine, tenant_id, slugs: list[str]) -> list[str]:
    with engine.connect() as conn:
        return staff_notice.permission_user_ids(conn, tenant_id, slugs)


def tenant_registered(engine: Engine, tenant_id: str, tenant_name: str) -> None:
    """Tells every platform admin."""
    title = "Tenant Registration Completed"
    message = (f"{tenant_name} has been registered. Complete plan selection and payment to"
               " activate access.")
    with engine.connect() as conn:
        admins = staff_notice.platform_admins(conn)
    for admin_tenant, users in admins.items():
        if _shown(engine, admin_tenant, "tenant_registered"):
            _upsert(engine, admin_tenant, users, {
                "title": title, "message": message, "type": "success",
                "entityType": "tenant_lifecycle_registered", "entityId": tenant_id,
                "actionUrl": f"/tenants/{tenant_id}"}, reset_read=False)
        _emails(engine, admin_tenant, "tenant_registered", users, title, message)


def _ticket_content(event: str, number: str, subject: str, status: str | None) -> tuple[str, str]:
    if event == "created":
        return f"New Ticket {number}", subject
    if event == "message_added":
        return f"Reply on {number}", subject
    if event == "status_changed":
        said = f"Ticket status changed to {status.replace('_', ' ', 1)}" if status else subject
        return f"Status Updated {number}", said
    return f"Ticket Updated {number}", subject


def _ticket(engine: Engine, event: str, tenant_id, ticket_id: str, users: list[str],
            title: str, message: str, reason: str) -> None:
    event_id = f"support_ticket_{event}"
    if _shown(engine, tenant_id, event_id):
        with engine.begin() as conn:
            for payload in _payloads(tenant_id, users, {
                    "title": title, "message": message, "entityType": event_id,
                    "entityId": ticket_id, "actionLabel": "Open Ticket",
                    "actionUrl": f"/support/tickets/{ticket_id}"}):
                repo.insert(conn, payload)
        realtime.publish(tenant_id, users, reason)
    _emails(engine, tenant_id, event_id, users, title, message)


def support_ticket(engine: Engine, event: str, tenant_id: str, ticket_id: str, number: str,
                   subject: str, recipient_ids: list[str], status: str | None = None) -> None:
    """`event`: created, updated, message_added or status_changed."""
    users = list(dict.fromkeys(recipient_ids))
    if not users:
        return
    title, message = _ticket_content(event, number, subject, status)
    _ticket(engine, event, tenant_id, ticket_id, users, title, message,
            "updated" if event == "updated" else "created")


def support_ticket_admins(engine: Engine, event: str, ticket_id: str, number: str, subject: str,
                          status: str | None = None) -> None:
    with engine.connect() as conn:
        admins = staff_notice.platform_admins(conn)
    title, message = _ticket_content(event, number, subject, status)
    reason = "updated" if event in ("updated", "status_changed") else "created"
    for admin_tenant, users in admins.items():
        _ticket(engine, event, admin_tenant, ticket_id, users, title, message, reason)


def _at_branch(conn: Connection, tenant_id, user_ids: list[str], branch_id: str) -> list[str]:
    """Users assigned to the branch, or to none at all."""
    return repo.users_at_branch(conn, tenant_id, user_ids, branch_id)


def _without_doctors(conn: Connection, tenant_id, user_ids: list[str]) -> list[str]:
    doctors = repo.doctor_ids(conn, tenant_id, user_ids, _DOCTOR_PATTERNS)
    return [u for u in user_ids if u not in doctors]


def notify_staff(engine: Engine, tenant_id: str, event: str, *, title: str, message: str,
                 entity_type: str, entity_id: str, user_ids: list | None = None,
                 permission_slugs: list[str] | None = None, directors: bool = False,
                 branch_id: str | None = None, actor_id: str | None = None,
                 include_actor: bool = False, broadcast_excludes_doctors: bool = False,
                 action_label: str | None = None, action_url: str | None = None,
                 kind: str = "info") -> None:
    """A failed notice never fails the request that raised it."""
    try:
        named = [u for u in user_ids or [] if isinstance(u, str) and u]
        broadcast: list[str] = []
        with engine.connect() as conn:
            if permission_slugs:
                broadcast += staff_notice.permission_user_ids(conn, tenant_id, permission_slugs)
            if directors:
                broadcast += staff_notice.director_ids(conn, tenant_id)
            if branch_id and broadcast:
                broadcast = _at_branch(conn, tenant_id, list(dict.fromkeys(broadcast)), branch_id)
            if broadcast_excludes_doctors and broadcast:
                broadcast = _without_doctors(conn, tenant_id, list(dict.fromkeys(broadcast)))
        recipients = [u for u in dict.fromkeys(named + broadcast)
                      if include_actor or u != actor_id]
        if not recipients:
            return
        if _shown(engine, tenant_id, event):
            _upsert(engine, tenant_id, recipients, {
                "title": title, "message": message, "type": kind, "entityType": entity_type,
                "entityId": entity_id, "actionLabel": action_label, "actionUrl": action_url},
                reset_read=True)
        _emails(engine, tenant_id, event, recipients, title, message)
    except Exception as error:
        logger.warning("Staff notice %s for %s %s was not delivered: %s", event, entity_type,
                       entity_id, type(error).__name__)


def notify_tenant_users(engine: Engine, tenant_id: str, user_ids: list[str], *, title: str,
                        message: str, entity_type: str, entity_id: str,
                        action_label: str | None = None, action_url: str | None = None,
                        kind: str = "info") -> None:
    """In-app only, whatever the clinic's channel settings."""
    recipients = list(dict.fromkeys(u for u in user_ids if u))
    if recipients:
        _upsert(engine, tenant_id, recipients, {
            "title": title, "message": message, "type": kind, "entityType": entity_type,
            "entityId": entity_id, "actionLabel": action_label, "actionUrl": action_url},
            reset_read=True)


def prescription_reorder(engine: Engine, tenant_id: str, patient_id: str, patient_name: str,
                         prescription_id: str, medicines: list[str]) -> None:
    recipients = _holders(engine, tenant_id, [_DISPENSE, "tenant:patient.registration:create"])
    if not recipients:
        return
    dispensers = set(_holders(engine, tenant_id, [_DISPENSE]))
    named = [m for m in medicines if m]
    message = (f"{patient_name} asked to reorder {', '.join(named)}." if named
               else f"{patient_name} asked to reorder a prescription.")
    with engine.begin() as conn:
        staff_notice.upsert_notifications(conn, [{
            "title": "Medicine reorder request", "message": message, "type": "info",
            "entityType": "prescription_reorder", "entityId": prescription_id,
            "actionLabel": "Open Rx queue" if user in dispensers else "Open patient",
            "actionUrl": "/pharmacy/rx-queue" if user in dispensers
            else f"/patients/all-patients/{patient_id}",
            "userId": user, "tenantId": tenant_id,
        } for user in recipients], reset_read=True)
    realtime.publish(tenant_id, recipients, "created")


def pharmacy_online_order(engine: Engine, tenant_id: str, reservation_id: str,
                          reservation_code: str, item_count: int, fulfilment: str) -> None:
    recipients = _holders(engine, tenant_id, [_DISPENSE])
    if not recipients:
        return
    plural = "" if item_count == 1 else "s"
    where = "home delivery" if fulfilment == "delivery" else "pickup"
    _upsert(engine, tenant_id, recipients, {
        "title": "New online order",
        "message": f"{reservation_code}: {item_count} item{plural} for {where}.",
        "entityType": "pharmacy_online_order", "entityId": reservation_id,
        "actionLabel": "Open online orders", "actionUrl": "/pharmacy/online-orders"},
        reset_read=True)


def _pharmacy_alert(engine: Engine, tenant_id: str, event: str, permission_slugs, note: dict,
                    all_channels: bool) -> dict:
    recipients = _holders(engine, tenant_id, list(permission_slugs))
    if not recipients:
        return {"recipients": 0}
    if _shown(engine, tenant_id, event):
        _upsert(engine, tenant_id, recipients, note, reset_read=True)
    if all_channels:
        _emails(engine, tenant_id, event, recipients, note["title"], note["message"])
    else:
        for email in staff_notice.user_emails(engine, recipients):
            if email:
                staff_notice.send_single_email(
                    engine, tenant_id, event, note["title"], note["message"], email,
                    note["entityType"], note["entityId"], "pharmacy")
    return {"recipients": len(recipients)}


def pharmacy_stock_alert(engine: Engine, tenant_id: str, medicine_id: str, code: str,
                         name: str, status: str, stock_qty, min_level, expiry_date: str) -> None:
    label = f"{name} ({code})"
    if status == "Out of Stock":
        title, kind = "Medicine Out of Stock", "error"
        message = f"{label} is out of stock. Reorder level is {min_level}."
    elif status == "Low Stock":
        title, kind = "Low Stock Alert", "warning"
        message = f"{label} stock is {stock_qty}, at or below reorder level {min_level}."
    elif status == "Expired":
        title, kind = "Medicine Expired", "error"
        message = f"{label} expired on {expiry_date}. Remove it from dispensing immediately."
    else:
        title, kind = "Medicine Near Expiry", "warning"
        message = f"{label} expires on {expiry_date}. Review stock before dispensing."
    search = quote(code, safe="!*'()")  # encodeURIComponent
    _pharmacy_alert(
        engine, tenant_id, _STOCK_EVENTS.get(status, "pharmacy_low_stock"),
        ["tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry"],
        {"title": title, "message": message, "type": kind, "entityType": "pharmacy_stock_alert",
         "entityId": medicine_id, "actionLabel": "Review Stock",
         "actionUrl": f"/pharmacy/inventory?view=items&search={search}"}, all_channels=True)


def pharmacy_alert(engine: Engine, tenant_id: str, event: str, *, title: str, message: str,
                   entity_type: str, entity_id: str, action_url: str | None,
                   permission_slugs, action_label: str | None = None,
                   kind: str = "warning") -> dict:
    return _pharmacy_alert(
        engine, tenant_id, event, permission_slugs,
        {"title": title, "message": message, "type": kind, "entityType": entity_type,
         "entityId": entity_id, "actionLabel": action_label, "actionUrl": action_url},
        all_channels=False)


def mark_entity_read(engine: Engine, user_id: str, entity_type: str, entity_id: str) -> int:
    with engine.begin() as conn:
        marked = repo.mark_entity_read(conn, user_id, entity_type, entity_id)
    for notification_id, tenant_id in marked:
        realtime.publish(tenant_id, [user_id], "read", notificationId=str(notification_id))
    return len(marked)
