"""IPD AI scribe controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_ai.service import ipd_ai_service as service
from app.modules.ipd_ai.entity.ipd_ai_entity import MAX_AUDIO_BYTES

AI = require_permission("tenant:ipd.ai:use")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _audio(request: Request) -> tuple:
    """((filename, declared type, bytes) or None, whether the request was multipart)."""
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        return None, False
    form = await request.form()
    for _, part in form.multi_items():
        if isinstance(part, UploadFile):
            data = await part.read(MAX_AUDIO_BYTES + 1)
            declared = (part.content_type or "text/plain").split(";")[0]
            return (part.filename or "", declared, data), True
    return None, True


@router.post("/admissions/{admission_id}/ai/{use_case}/process", status_code=201)
async def process(admission_id: str, use_case: str, request: Request, user: User = Depends(AI)):
    ipd.uuid_pipe(admission_id)
    file, multipart = await _audio(request)
    data = await run_in_threadpool(service.process, request, user, admission_id, use_case, file,
                                   multipart)
    return success(data, "Draft prepared")


@router.get("/admissions/{admission_id}/ai/drafts")
def drafts(admission_id: str, request: Request, user: User = Depends(AI)):
    ipd.uuid_pipe(admission_id)
    return success(service.list_drafts(request, user, admission_id), "Drafts retrieved")


@router.get("/ai/drafts/{draft_id}")
def draft(draft_id: str, request: Request, user: User = Depends(AI)):
    ipd.uuid_pipe(draft_id)
    return success(service.get(request, user, draft_id), "Draft retrieved")


@router.post("/ai/drafts/{draft_id}/discard", status_code=201)
def discard(draft_id: str, request: Request, user: User = Depends(AI)):
    ipd.uuid_pipe(draft_id)
    return success(service.discard(request, user, draft_id), "Draft discarded")
