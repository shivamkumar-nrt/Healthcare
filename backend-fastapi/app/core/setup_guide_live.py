"""Wakes open setup-guide streams. Port of TenantSetupGuideRealtimeService.publishForTenant:
write paths call `publish_for_tenant`, and each open stream of that tenant looks again at
once instead of waiting for its next poll. Safe to call from any thread; never raises."""

import asyncio
import threading

_lock = threading.Lock()
_waiters: dict[str, set] = {}


def subscribe(tenant_id) -> tuple:
    entry = (asyncio.get_running_loop(), asyncio.Event())
    with _lock:
        _waiters.setdefault(str(tenant_id), set()).add(entry)
    return entry


def unsubscribe(tenant_id, entry) -> None:
    with _lock:
        bucket = _waiters.get(str(tenant_id), set())
        bucket.discard(entry)
        if not bucket:
            _waiters.pop(str(tenant_id), None)


def publish_for_tenant(tenant_id) -> None:
    if not tenant_id:
        return
    with _lock:
        entries = list(_waiters.get(str(tenant_id), ()))
    for loop, event in entries:
        try:
            loop.call_soon_threadsafe(event.set)
        except RuntimeError:  # that stream's loop is gone
            pass
