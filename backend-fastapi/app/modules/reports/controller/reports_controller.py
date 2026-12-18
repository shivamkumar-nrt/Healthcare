"""Reports controller: HTTP routes only. Logic lives in service.py and service_ai.py."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.reports.service import reports_service as service
from app.modules.reports.service import reports_ai_service as ai
from app.modules.reports.dto.reports_dto import (ANALYTICS_FIELDS, DETAILS_FIELDS, EXPORT_FIELDS,
                                     MESSAGE_FIELDS, THREAD_FIELDS)
from app.modules.settings.controller import base

_REPORTS = "tenant:analytics.reports:"
_VIEW = (_REPORTS + "revenue", _REPORTS + "patients", _REPORTS + "operations",
         "tenant:dashboard:read")
VIEW = base.permission(*_VIEW)
# Downloading the dataset is a separate decision from reading it on screen.
EXPORT = base.permission(_REPORTS + "export")
# The order decides which plan refusal is named.
_AI = (_REPORTS + "operations", _REPORTS + "patients", _REPORTS + "revenue",
       "tenant:dashboard:read")
AI_READ = base.permission("tenant:ai_reporting:read", *_AI)
AI_WRITE = base.permission("tenant:ai_reporting:update", *_AI)

router = APIRouter(prefix="/api/v1/reports", tags=["reports"])


def _query(request: Request, fields: dict) -> dict:
    """The query DTO: a repeated key is a list, and page and limit become numbers."""
    query: dict = {}
    for key in request.query_params:
        values = request.query_params.getlist(key)
        query[key] = values[0] if len(values) == 1 else values
    for key in ("page", "limit"):
        if key in query and key in fields:
            query[key] = to_number(query[key])
    if isinstance(query.get("sortOrder"), str) and "sortOrder" in fields:
        query["sortOrder"] = query["sortOrder"].upper()
    return check(query, fields)


def _engine(request: Request):
    return request.app.state.engine


@router.get("/catalog")
def catalog(request: Request, user: User = Depends(VIEW)):
    return success(service.catalog(_engine(request), user.tenant_id),
                   "Tenant reports catalog retrieved successfully")


@router.get("/analytics")
def analytics(request: Request, user: User = Depends(VIEW)):
    query = _query(request, ANALYTICS_FIELDS)
    return success(service.analytics(_engine(request), user.tenant_id, query),
                   "Tenant reports analytics retrieved successfully")


@router.get("/details")
def details(request: Request, user: User = Depends(VIEW)):
    query = _query(request, DETAILS_FIELDS)
    return success(service.details(_engine(request), user.tenant_id, query),
                   "Tenant report details retrieved successfully")


@router.get("/export")
@router.get("/analytics/export")
def export(request: Request, user: User = Depends(EXPORT)):
    query = _query(request, EXPORT_FIELDS)
    name, content, content_type = service.export(_engine(request), user.tenant_id, query)
    return Response(content, headers={"Content-Type": content_type,
                                      "Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/ai/threads")
def list_threads(request: Request, user: User = Depends(AI_READ)):
    return success(ai.list_threads(_engine(request), user), "AI report threads retrieved")


@router.post("/ai/threads", status_code=201)
async def create_thread(request: Request, user: User = Depends(AI_WRITE)):
    dto = check(await read_json(request), THREAD_FIELDS)
    data = await run_in_threadpool(ai.create_thread, _engine(request), user, dto)
    return success(data, "AI report thread created")


@router.get("/ai/threads/{thread_id}")
def get_thread(thread_id: str, request: Request, user: User = Depends(AI_READ)):
    return success(ai.get_thread(_engine(request), user, thread_id), "AI report thread retrieved")


@router.post("/ai/threads/{thread_id}/messages", status_code=201)
async def send_message(thread_id: str, request: Request, user: User = Depends(AI_WRITE)):
    dto = check(await read_json(request), MESSAGE_FIELDS)
    data = await run_in_threadpool(ai.send_message, _engine(request), user,
                                   request.headers.get("x-request-id"), thread_id, dto)
    return success(data, "AI report response generated")


@router.delete("/ai/threads/{thread_id}")
def delete_thread(thread_id: str, request: Request, user: User = Depends(AI_WRITE)):
    return success(ai.delete_thread(_engine(request), user, thread_id),
                   "AI report thread deleted")
