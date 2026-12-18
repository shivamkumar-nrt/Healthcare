"""Features controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.features.service import features_service as service
from app.modules.features.dto.features_dto import FIELDS

READ = require_permission("admin:feature:read")
UPDATE = require_permission("admin:feature:update")
router = APIRouter(prefix="/api/v1/features", tags=["features"])


@router.get("/categories")
def list_categories(request: Request, user: User = Depends(READ)):
    data = service.list_categories(request.app.state.engine)
    return success(data, "Feature categories retrieved successfully")


@router.get("")
def list_features(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_features(request.app.state.engine, parse_query(request))
    return paginated(rows, meta, links, "Features retrieved successfully")


@router.put("/{feature_id}")
async def update_feature(feature_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.update_feature, request, user, feature_id, dto)
    return success(data, "Feature updated successfully")
