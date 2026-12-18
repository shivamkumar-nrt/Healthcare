"""Shared by the staff digests: pharmacy.staff-audiences.ts and the notifyStaff of
pharmacy.scheduler.service.ts (in-app + email by permission, then the webhook leg)."""

import logging

from sqlalchemy.engine import Engine

from app.core import pharmacy_notices

logger = logging.getLogger("klinivate")

APP = "/pharmacy"
AUDIENCES = {
    "dues": (["tenant:pharmacy.accounting:read", "tenant:pharmacy.billing:payment"],
             "Review dues", f"{APP}/alerts?type=outstanding"),
    "transit": (["tenant:pharmacy.inventory:stock", "tenant:pharmacy:multi-location"],
                "Review transfers", f"{APP}/alerts?type=transfer"),
}


def webhook_leg(engine: Engine, tenant: str, event: str, title: str, message: str,
                entity_id: str) -> None:
    """The digest through the webhook channel, logged like every pharmacy message. Never raises:
    a clinic with the webhook off is skipped and recorded, not failed."""
    try:
        pharmacy_notices.deliver(
            engine, tenant, event, "webhook", "", title, message,
            template_key=event.removeprefix("pharmacy_")[:40], log_type="pharmacy_daily_digest",
            log_id=entity_id, entity_type="pharmacy_daily_digest", entity_id=entity_id,
            source="pharmacy", summary=title)
    except Exception as error:
        logger.warning("Pharmacy digest webhook failed for tenant %s (%s): %s", tenant, event,
                       type(error).__name__)


def notify_staff(engine: Engine, tenant: str, event: str, title: str, message: str,
                 entity_id: str, audience: str) -> None:
    from app.modules.notifications.service import notifications_notices_service as notices
    slugs, label, url = AUDIENCES[audience]
    try:
        result = notices.pharmacy_alert(
            engine, tenant, event, title=title, message=message,
            entity_type="pharmacy_daily_digest", entity_id=f"{entity_id}:{audience}",
            action_url=url, action_label=label, permission_slugs=slugs)
        if result["recipients"] == 0:
            logger.warning("Pharmacy %s for tenant %s: no active staff hold %s.", event, tenant,
                           " / ".join(slugs))
    except Exception as error:
        logger.warning("Pharmacy staff notification failed for tenant %s (%s): %s", tenant,
                       event, type(error).__name__)
    webhook_leg(engine, tenant, event, title, message, entity_id)
