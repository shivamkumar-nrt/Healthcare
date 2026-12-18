"""An in-process publisher for the live streams (AppointmentsRealtimeService and
PharmacyQueueRealtimeService): one hub per stream, subscribers keyed by tenant.

A write publishes after it commits, from any thread; each subscriber is an asyncio queue on the
event loop of its own stream, so a listener never runs on the writer's thread. State lives in
this process only: with several workers, a stream hears the writes made by its own worker.
"""

import asyncio
import logging
import threading

from app.core.setup_guide_live import publish_for_tenant

logger = logging.getLogger("klinivate")


class Subscription:
    def __init__(self, loop: asyncio.AbstractEventLoop):
        self.loop = loop
        self.queue: asyncio.Queue = asyncio.Queue()


class Hub:
    def __init__(self):
        self._lock = threading.Lock()
        self._subscribers: dict[str, set[Subscription]] = {}

    def subscribe(self, tenant_id: str) -> Subscription:
        """Call from the event loop that will read the queue."""
        subscription = Subscription(asyncio.get_running_loop())
        with self._lock:
            self._subscribers.setdefault(tenant_id, set()).add(subscription)
        return subscription

    def unsubscribe(self, tenant_id: str, subscription: Subscription) -> None:
        with self._lock:
            bucket = self._subscribers.get(tenant_id)
            if bucket:
                bucket.discard(subscription)
                if not bucket:
                    del self._subscribers[tenant_id]

    def listening(self, tenant_id: str) -> bool:
        with self._lock:
            return bool(self._subscribers.get(tenant_id))

    def publish(self, tenant_id: str, event: dict) -> None:
        with self._lock:
            bucket = list(self._subscribers.get(tenant_id, ()))
        for subscription in bucket:
            try:
                subscription.loop.call_soon_threadsafe(subscription.queue.put_nowait, event)
            except RuntimeError:  # the stream's loop has closed
                logger.debug("realtime subscriber gone")


appointments = Hub()
pharmacy_queue = Hub()


def appointment_changed(engine, tenant_id: str, appointment_id: str, *days) -> None:
    """publishAppointmentRealtimeUpdate for the day the appointment is on now and any it left.
    Never raises: a missed push must not fail the write."""
    publish_for_tenant(tenant_id)
    if not appointments.listening(tenant_id):
        return
    try:
        from sqlalchemy import text
        with engine.connect() as conn:
            current = conn.execute(text(
                'SELECT "appointmentDate"::text FROM appointments WHERE id = :id'),
                {"id": appointment_id}).scalar()
        for day in dict.fromkeys(d[:10] for d in (current, *days) if d):
            appointments.publish(tenant_id, {"appointmentDate": day})
    except Exception as error:
        logger.warning("Appointment push failed: %s", type(error).__name__)
