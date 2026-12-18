"""Knowledge base controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.knowledge_base.service import knowledge_base_service as service
from app.modules.knowledge_base.dto.knowledge_base_dto import FEEDBACK, FIELDS

READ = with_tenant(require_permission(
    "admin:knowledge_base:read", "tenant:knowledge_base:read"))

router = APIRouter(prefix="/api/v1/knowledge-base", tags=["knowledge-base"])

@router.get("")
def list_articles(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_articles(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Knowledge base articles retrieved successfully")

@router.get("/{article_id}")
def get_article(article_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_article(request.app.state.engine, user, article_id)
    return success(data, "Knowledge base article retrieved successfully")

@router.post("/{article_id}/feedback", status_code=201)
async def submit_feedback(article_id: str, request: Request, user: User = Depends(READ)):
    dto = check(await read_json(request), FEEDBACK)
    data = await run_in_threadpool(
        service.submit_feedback, request.app.state.engine, user, article_id, dto["helpful"])
    return success(data, "Knowledge base feedback recorded successfully")

@router.post("", status_code=201)
async def create_article(
    request: Request, user: User = Depends(with_tenant(require_permission("admin:knowledge_base:create"))),
):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create_article, request, user, dto)
    return success(data, "Knowledge base article created successfully")

@router.put("/{article_id}")
async def update_article(
    article_id: str, request: Request,
    user: User = Depends(with_tenant(require_permission("admin:knowledge_base:update"))),
):
    dto = check(await read_json(request), FIELDS, partial=True)
    data = await run_in_threadpool(service.update_article, request, user, article_id, dto)
    return success(data, "Knowledge base article updated successfully")

@router.delete("/{article_id}")
def delete_article(
    article_id: str, request: Request,
    user: User = Depends(with_tenant(require_permission("admin:knowledge_base:delete"))),
):
    data = service.delete_article(request, user, article_id)
    return success(data, "Knowledge base article deleted successfully")
