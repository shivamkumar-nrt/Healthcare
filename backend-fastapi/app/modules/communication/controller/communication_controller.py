"""Communication controller: HTTP routes only. Logic lives in service.py."""

import math

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.core.jsnum import to_number
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.communication.service import communication_service as service
from app.modules.communication.dto.communication_dto import CHANNEL, PARAMS, PREVIEW, SAVE, TEST
from app.modules.settings.controller import base

READ = base.permission("tenant:communication.templates:read")
UPDATE = base.permission("tenant:communication.templates:update")
LOGS = base.permission("tenant:communication.logs:read")

router = APIRouter(prefix="/api/v1/communication", tags=["communication"])


def _params(**values) -> dict:
    return check(values, {name: PARAMS[name] for name in values})


def _key(event_id: str, channel: str, language: str) -> dict:
    return _params(eventId=event_id, channel=channel, language=language)


async def _body(request: Request, fields: dict, trimmed: tuple = (), blank_null: tuple = ()):
    """The DTO's @Transform steps, then its validators."""
    body = await read_json(request)
    if isinstance(body, dict):
        body = dict(body)
        for name in (*trimmed, *blank_null):
            if isinstance(body.get(name), str):
                body[name] = body[name].strip()
                if name in blank_null and not body[name]:
                    body[name] = None
    return check(body, fields)


@router.get("/templates")
def list_templates(request: Request, user: User = Depends(READ)):
    data = service.list_events(request.app.state.engine, user)
    return success(data, "Message templates retrieved successfully")


@router.get("/templates/{event_id}")
def get_template(event_id: str, request: Request, user: User = Depends(READ)):
    _params(eventId=event_id)
    data = service.get_event(request.app.state.engine, user, event_id)
    return success(data, "Message template retrieved successfully")


@router.put("/templates/{event_id}/{channel}/{language}")
async def save_template(event_id: str, channel: str, language: str, request: Request,
                        user: User = Depends(UPDATE)):
    dto = await _body(request, SAVE, ("subject",),
                      ("whatsappTemplateName", "whatsappTemplateLanguage", "smsDltTemplateId"))
    data = await run_in_threadpool(
        service.save_template, request.app.state.engine, request, user,
        _key(event_id, channel, language), dto)
    return success(data, "Message template saved successfully")


@router.delete("/templates/{event_id}/{channel}/{language}")
def reset_template(event_id: str, channel: str, language: str, request: Request,
                   user: User = Depends(UPDATE)):
    data = service.reset_template(
        request.app.state.engine, request, user, _key(event_id, channel, language))
    return success(data, "Message template reset to default")


@router.post("/templates/{event_id}/{channel}/{language}/preview", status_code=201)
async def preview_template(event_id: str, channel: str, language: str, request: Request,
                           user: User = Depends(READ)):
    dto = await _body(request, PREVIEW)
    data = service.preview(_key(event_id, channel, language), dto)
    return success(data, "Preview generated successfully")


@router.post("/templates/{event_id}/{channel}/{language}/test", status_code=201)
async def send_test(event_id: str, channel: str, language: str, request: Request,
                    user: User = Depends(UPDATE)):
    dto = await _body(request, TEST, ("recipient",))
    data = await run_in_threadpool(
        service.send_test, request.app.state.engine, user, _key(event_id, channel, language),
        dto["recipient"])
    return success(data, "Test message processed")


@router.patch("/templates/{event_id}/channels/{channel}")
async def set_event_channel(event_id: str, channel: str, request: Request,
                            user: User = Depends(UPDATE)):
    dto = await _body(request, CHANNEL)
    _params(eventId=event_id, channel=channel)
    data = await run_in_threadpool(
        service.set_channel, request.app.state.engine, request, user, event_id, channel,
        dto["enabled"])
    return success(data, "Message channel updated successfully")


@router.get("/logs")
def list_logs(request: Request, user: User = Depends(LOGS)):
    rows, meta, links = service.list_logs(request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Message log retrieved successfully")


@router.get("/logs/summary")
def log_summary(request: Request, user: User = Depends(LOGS)):
    # The global ValidationPipe makes the query a number first ("" is 0, text is NaN, which
    # takes the default); ParseIntPipe then wants a whole one.
    given = request.query_params.getlist("days")
    days = to_number(given[0]) if len(given) == 1 else None
    if days is None or (isinstance(days, float) and math.isnan(days)):
        days = 7
    elif not isinstance(days, int):
        raise bad_request("Validation failed (numeric string is expected)")
    data = service.log_summary(request.app.state.engine, user, min(max(days, 1), 90))
    return success(data, "Message log summary retrieved successfully")
