"""AI search controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ai_search.service import ai_search_service as service
from app.modules.ai_search.dto.ai_search_dto import FIELDS

# Signed in is enough: every lookup applies the asker's own branch and doctor scope.
SIGNED_IN = require_permission()

router = APIRouter(prefix="/api/v1/ai-search", tags=["tenant-ai-search"])


@router.post("", status_code=201)
async def search(request: Request, user: User = Depends(SIGNED_IN)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.search, request, user, dto["query"])
    return success(data, "AI search completed successfully")
