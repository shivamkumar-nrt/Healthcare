"""Document repository controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.document_repository.service import document_repository_service as service
from app.modules.document_repository.dto.document_repository_dto import (
    COPY_SHARE_FIELDS, CREATE_FIELDS, PERSONALIZE_FIELDS, SEARCH_FIELDS, SHARE_FIELDS,
    UPDATE_FIELDS)
from app.modules.settings.controller import base

_PREFIX = "tenant:clinical.document-repository:"


def _may(*actions: str):
    return base.permission(*(_PREFIX + action for action in actions))


READ, SEARCH = _may("read"), _may("search", "read")
CREATE, UPDATE, APPROVE = _may("create"), _may("update"), _may("approve")
DELETE, PERSONALIZE, SHARE = _may("delete"), _may("update", "share"), _may("share")
LOGS = _may("logs")

router = APIRouter(prefix="/api/v1/document-repository", tags=["tenant-document-repository"])


def _engine(request: Request):
    return request.app.state.engine


async def _call(request: Request, fields: dict, action, *args):
    dto = check(await read_json(request), fields)
    return await run_in_threadpool(action, _engine(request), *args, dto)


@router.get("/folders")
def folders(user: User = Depends(READ)):
    return success({"folders": service.FOLDERS},
                   "Document repository folders retrieved successfully")


@router.get("/templates")
def list_templates(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_templates(_engine(request), user, parse_query(request))
    return paginated(rows, meta, links, "Document repository templates retrieved successfully")


@router.get("/search")
def search(request: Request, user: User = Depends(SEARCH)):
    # The whole query string is validated against the search DTO, so paging
    # parameters are refused here as in NestJS.
    given = {key: request.query_params.getlist(key) for key in request.query_params}
    dto = check({k: v[0] if len(v) == 1 else v for k, v in given.items()}, SEARCH_FIELDS)
    rows, meta, links = service.search_templates(
        _engine(request), user, parse_query(request), dto.get("query"), dto.get("language"),
        dto.get("folderKey"))
    return paginated(rows, meta, links,
                     "Document repository search results retrieved successfully")


@router.post("/templates", status_code=201)
async def create_template(request: Request, user: User = Depends(CREATE)):
    data = await _call(request, CREATE_FIELDS, service.create_template, user)
    return success(data, "Document repository template created successfully")


@router.patch("/templates/{template_id}")
async def update_template(template_id: str, request: Request, user: User = Depends(UPDATE)):
    data = await _call(request, UPDATE_FIELDS, service.update_template, user, template_id)
    return success(data, "Document repository template updated successfully")


@router.post("/templates/{template_id}/approve", status_code=201)
def approve_template(template_id: str, request: Request, user: User = Depends(APPROVE)):
    data = service.approve_template(_engine(request), user, template_id)
    return success(data, "Document repository template approved successfully")


@router.delete("/templates/{template_id}")
def delete_template(template_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_template(_engine(request), user, template_id)
    return success(data, "Document repository template deleted successfully")


@router.post("/templates/{template_id}/personalize", status_code=201)
async def personalize(template_id: str, request: Request, user: User = Depends(PERSONALIZE)):
    data = await _call(request, PERSONALIZE_FIELDS, service.personalize_template, user,
                       template_id)
    return success(data, "Patient-specific document copy created successfully")


@router.post("/templates/{template_id}/share", status_code=201)
async def share_template(template_id: str, request: Request, user: User = Depends(SHARE)):
    data = await _call(request, SHARE_FIELDS, service.share_template, user, template_id)
    return success(data, "Document repository share logged successfully")


@router.get("/patient-copies")
def list_copies(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_copies(_engine(request), user, parse_query(request))
    return paginated(rows, meta, links, "Patient-specific document copies retrieved successfully")


@router.post("/patient-copies/{copy_id}/share", status_code=201)
async def share_copy(copy_id: str, request: Request, user: User = Depends(SHARE)):
    data = await _call(request, COPY_SHARE_FIELDS, service.share_copy, user, copy_id)
    return success(data, "Patient-specific document copy share logged successfully")


@router.get("/share-logs")
def share_logs(request: Request, user: User = Depends(LOGS)):
    rows, meta, links = service.list_share_logs(_engine(request), user, parse_query(request))
    return paginated(rows, meta, links, "Document repository share logs retrieved successfully")


@router.get("/shortcuts")
def get_shortcuts(request: Request, user: User = Depends(READ)):
    data = service.shortcuts(_engine(request), user)
    return success(data, "Document repository shortcuts retrieved successfully")
