"""Biomedical tickets controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.ipd_second import uuid_pipe
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.biomedical_tickets.service import biomedical_tickets_service as service
from app.modules.biomedical_tickets.dto.biomedical_tickets_dto import (
    ASSIGN, ASSIGN_CHANGES, CANCEL, CANCEL_CHANGES, CREATE, CREATE_CHANGES, LIST_CHANGES,
    LIST_QUERY, NOTE, NOTE_CHANGES, RESOLVE, RESOLVE_CHANGES)

VIEW = with_tenant(require_permission(*bme.TICKET_VIEW_PERMISSIONS))
MANAGE = with_tenant(require_permission(bme.TICKET_MANAGE))
RAISE = with_tenant(require_permission(bme.TICKET_CREATE, bme.TICKET_MANAGE))

router = APIRouter(prefix="/api/v1/biomedical/tickets", tags=["biomedical"])


async def _body(request: Request, fields: dict, changes: dict, *ids: str) -> dict:
    """The body is validated first, then the id in the path."""
    dto = check(bme.prepare(await read_json(request), changes), fields)
    uuid_pipe(*ids)
    return dto


@router.get("")
def tickets(request: Request, user: User = Depends(VIEW)):
    query = check(bme.prepare(bme.query_dict(request), LIST_CHANGES), LIST_QUERY)
    return success(service.list_tickets(request, user, query), "Tickets retrieved")


@router.get("/assignees")
def assignees(request: Request, user: User = Depends(MANAGE)):
    return success(service.assignees(request, user), "Engineers retrieved")


@router.get("/{ticket_id}")
def ticket(ticket_id: str, request: Request, user: User = Depends(VIEW)):
    uuid_pipe(ticket_id)
    return success(service.get_ticket(request, user, ticket_id), "Ticket retrieved")


@router.post("", status_code=201)
async def ticket_create(request: Request, user: User = Depends(RAISE)):
    dto = await _body(request, CREATE, CREATE_CHANGES)
    return success(await run_in_threadpool(service.create_ticket, request, user, dto),
                   "Ticket raised")


@router.post("/{ticket_id}/assign", status_code=201)
async def ticket_assign(ticket_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, ASSIGN, ASSIGN_CHANGES, ticket_id)
    return success(await run_in_threadpool(service.assign, request, user, ticket_id, dto),
                   "Ticket assigned")


@router.post("/{ticket_id}/start", status_code=201)
async def ticket_start(ticket_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, NOTE, NOTE_CHANGES, ticket_id)
    return success(await run_in_threadpool(
        service.start, request, user, ticket_id, dto.get("note")), "Work started")


@router.post("/{ticket_id}/resolve", status_code=201)
async def ticket_resolve(ticket_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, RESOLVE, RESOLVE_CHANGES, ticket_id)
    return success(await run_in_threadpool(service.resolve, request, user, ticket_id, dto),
                   "Ticket resolved")


@router.post("/{ticket_id}/close", status_code=201)
async def ticket_close(ticket_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, NOTE, NOTE_CHANGES, ticket_id)
    return success(await run_in_threadpool(
        service.close, request, user, ticket_id, dto.get("note")), "Ticket closed")


@router.post("/{ticket_id}/cancel", status_code=201)
async def ticket_cancel(ticket_id: str, request: Request, user: User = Depends(RAISE)):
    dto = await _body(request, CANCEL, CANCEL_CHANGES, ticket_id)
    return success(await run_in_threadpool(
        service.cancel, request, user, ticket_id, dto["reason"]), "Ticket cancelled")
