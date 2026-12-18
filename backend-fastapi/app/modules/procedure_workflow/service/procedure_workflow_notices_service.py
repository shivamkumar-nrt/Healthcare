"""notifyStaff for procedure sittings and records: in-app row, live push, and the clinic's
e-mail and webhook channels for the event (core.staff_notify)."""

import logging

from sqlalchemy.engine import Engine

from app.core import staff_notify

logger = logging.getLogger("klinivate")


def notify_staff(engine: Engine, *, tenant_id: str, actor_id: str, event: str, title: str,
                 message: str, entity_type: str, entity_id: str, user_ids=(),
                 permission_slugs=(), branch_id: str | None = None,
                 action_label: str | None = None, action_url: str | None = None,
                 kind: str = "info") -> None:
    """Never fails the caller: a notice that cannot be delivered is only logged."""
    staff_notify.notify_staff(
        engine, tenant_id, event, title=title, message=message, entity_type=entity_type,
        entity_id=entity_id, user_ids=user_ids, permission_slugs=permission_slugs,
        branch_id=branch_id, actor_user_id=actor_id, action_label=action_label,
        action_url=action_url, kind=kind)
