from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, authenticate
from app.common.filters.errors import ApiError
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.common.guards.throttle import enforce_throttle
from app.modules.assets.service import assets_service as service

UPLOAD = with_tenant(require_permission("admin:asset:create", "tenant:asset:create"))

router = APIRouter(prefix="/api/v1/assets", tags=["assets"])


@router.get("/health")
def health(_=Depends(enforce_throttle)):
    return success({"status": "assets-ok"}, "Assets health retrieved successfully")


@router.post("/upload", status_code=201)
async def upload(request: Request, user: User = Depends(UPLOAD)):
    await run_in_threadpool(service.assert_may_upload, request.app.state.engine, user)
    filename, mime_type, content = await service.read_file(request)
    data = await run_in_threadpool(
        service.upload, request, user, filename, mime_type, content)
    return success(data, "File uploaded successfully")


def _optional_user(request: Request) -> User | None:
    """OptionalJwtAuthGuard: a missing or refused token means anonymous."""
    enforce_throttle(request)
    try:
        return authenticate(request)
    except ApiError:
        return None


@router.get("/{folder}/{filename:path}")
def serve(folder: str, filename: str, request: Request,
          user: User | None = Depends(_optional_user)):
    path, media_type = service.locate(request, user, folder, filename)
    # Uploaded files are untrusted: never sniffed, and an SVG may not run script of its own.
    headers = {"Cache-Control": "public, max-age=31536000, immutable",
               "X-Content-Type-Options": "nosniff"}
    if media_type == "image/svg+xml":
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    return FileResponse(path, media_type=media_type, headers=headers)
