"""notifyStaff of pharmacy.scheduler.service.ts: a staff digest goes in-app + email to whoever
holds the audience's permission, then out on the webhook channel with a pharmacy_message_log
row. Neither leg may fail a job whose work is already done."""

import logging
import re

from sqlalchemy.engine import Engine

from app.core import pharmacy_outbound

logger = logging.getLogger("klinivate")

APP = "/pharmacy"

AUDIENCES = {
    "stock": (["tenant:pharmacy.inventory:stock"], "Review stock", f"{APP}/alerts?type=reorder"),
    "owner": (["tenant:pharmacy.accounting:read"], "Open digest", f"{APP}/alerts?type=business"),
}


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
    try:
        pharmacy_outbound.send_and_log(
            engine, tenant, event, "webhook", title, message,
            template_key=re.sub(r"^pharmacy_", "", event)[:40], user_id=None,
            entity_type="pharmacy_daily_digest", entity_id=entity_id, source="pharmacy", summary=title)
    except Exception as error:
        logger.warning("Pharmacy digest webhook failed for tenant %s (%s): %s", tenant, event,
                       type(error).__name__)


def js_number(value) -> str:
    """How a JavaScript number prints inside a template string."""
    number = float(value or 0)
    return str(int(number)) if number == int(number) else repr(number)
