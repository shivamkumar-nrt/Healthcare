"""NotificationsService.createBloodBankAlertNotifications: a staff alert to whoever
holds one of the permissions, in the app (one row per person and entity, raised
again as unread) and by e-mail. Aggregates only, never patient or donor data."""

from sqlalchemy.engine import Engine

from app.core import staff_notice

# notification-settings.defaults.ts
EVENT_IDS = ("blood_bank_near_expiry", "blood_bank_expired", "blood_bank_critical_stock",
             "blood_bank_disposal_pending", "blood_bank_request_pending")


def create_blood_bank_alert_notifications(
    engine: Engine, tenant_id: str, *, event_id: str, title: str, message: str,
    permission_slugs: list[str], entity_type: str, entity_id: str, action_url: str,
    action_label: str | None = None, kind: str = "warning",
) -> int:
    """Returns the number of recipients. Call after the change has committed."""
    with engine.begin() as conn:
        recipients = staff_notice.permission_user_ids(conn, tenant_id, list(permission_slugs))
        if not recipients:
            return 0
        shown = staff_notice.in_app_enabled(conn, tenant_id, event_id)
        if shown:
            staff_notice.upsert_notifications(conn, [
                {"title": title, "message": message, "type": kind, "entityType": entity_type,
                 "entityId": entity_id, "actionLabel": action_label, "actionUrl": action_url,
                 "userId": user, "tenantId": tenant_id} for user in recipients
            ], reset_read=True)
    if shown:
        staff_notice.publish(tenant_id, recipients, "created")
    for email in staff_notice.user_emails(engine, recipients):
        if email:
            staff_notice.send_single_email(engine, tenant_id, event_id, title, message, email,
                                           entity_type, entity_id, "pharmacy")
    return len(recipients)
