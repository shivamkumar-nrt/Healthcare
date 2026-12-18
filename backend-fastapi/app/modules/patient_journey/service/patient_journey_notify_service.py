"""Staff notices (NotificationsService.notifyStaff): in-app row, live push, e-mail and webhook."""

from sqlalchemy.engine import Engine

from app.core import staff_notify


def notify_staff(engine: Engine, tenant_id: str, actor: str, event: str, *, title: str,
                 message: str, entity_type: str, entity_id: str, label: str, url: str,
                 kind: str, users: tuple = (), slugs: tuple = (), directors: bool = False) -> None:
    """A notice never fails the action it reports."""
    staff_notify.notify_staff(
        engine, tenant_id, event, title=title, message=message, entity_type=entity_type,
        entity_id=entity_id, user_ids=users, permission_slugs=slugs, directors=directors,
        actor_user_id=actor, action_label=label, action_url=url, kind=kind)
