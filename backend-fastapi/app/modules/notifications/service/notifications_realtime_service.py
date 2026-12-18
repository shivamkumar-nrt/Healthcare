"""Live `notification.changed` events for each signed-in user."""

from app.core import sse, staff_notice

hub = sse.Hub()


def key(tenant_id, user_id) -> str:
    return f"{tenant_id}:{user_id}"


def publish(tenant_id, user_ids: list[str], reason: str, **ids) -> None:
    for user_id in dict.fromkeys(user_ids):
        hub.publish(key(tenant_id, user_id), "notification.changed", {
            "type": "notification.changed", "reason": reason, "tenantId": str(tenant_id),
            "userId": str(user_id), **ids, "timestamp": sse.now(),
        })


staff_notice.listeners.append(publish)
