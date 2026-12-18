"""settings/notifications routes: channels, event matrix, credentials, test sends, webhooks."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.notifications import TEST_FIELDS, update_fields
from app.modules.settings.service import notifications as service

router = APIRouter()
READ = base.permission("admin:setting:read", "tenant:settings.notifications:read")
UPDATE = base.permission("admin:setting:update", "tenant:settings.notifications:update")


@router.get("/notifications")
def get_notification_settings(request: Request, user: User = Depends(READ)):
    data = service.get_settings(request.app.state.engine, user)
    return success(data, "Notification settings retrieved")


@router.patch("/notifications")
async def patch_notification_settings(request: Request, user: User = Depends(UPDATE)):
    body = await read_json(request)
    dto = check(body, update_fields(body))
    data = await run_in_threadpool(service.update, request, user, dto)
    return success(data, "Notification settings updated")


@router.post("/notifications/test", status_code=201)
async def test_notification(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), TEST_FIELDS)
    await run_in_threadpool(
        service.test_notification, request.app.state.engine, user, dto["channel"],
        dto.get("recipient"))
    return success({"sent": True, "channel": dto["channel"]}, "Test notification sent")


@router.get("/notifications/webhook-deliveries")
def webhook_deliveries(request: Request, user: User = Depends(READ)):
    data = service.deliveries_for(request.app.state.engine, user)
    return success(data, "Webhook deliveries retrieved")


@router.post("/notifications/webhook-deliveries/{delivery_id}/retry", status_code=201)
def retry_webhook_delivery(delivery_id: str, request: Request, user: User = Depends(UPDATE)):
    data = service.retry_for(request.app.state.engine, user, delivery_id)
    return success(data, "Webhook delivery queued for retry")
