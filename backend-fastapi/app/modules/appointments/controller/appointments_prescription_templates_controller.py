"""Prescription-template controllers (the master list and the consultation picker)."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check, uuid_value
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.appointments.service import appointments_prescription_templates_service as templates
from app.modules.appointments.dto.appointments_prescription_template_dto import TEMPLATE

_MASTER = "tenant:medical-masters.prescription-templates:"
READ = require_permission(_MASTER + "read")
PICK = require_permission(_MASTER + "read", _MASTER + "create", _MASTER + "update")
CREATE = require_permission(_MASTER + "create")
UPDATE = require_permission(_MASTER + "update")
DELETE = require_permission(_MASTER + "delete")
EMR = require_permission("tenant:opd.consultation:emr")

router = APIRouter(tags=["tenant-appointments"])
MASTERS = "/medical-masters/prescription-templates"


def _params(**values: str) -> None:
    """The global ValidationPipe on a params DTO."""
    check(values, {key: Field(*uuid_value(key)) for key in values})


@router.get(MASTERS)
def list_masters(request: Request, user: User = Depends(READ)):
    rows, meta, links = templates.list_masters(request, user, parse_query(request))
    return paginated(rows, meta, links, "Prescription templates retrieved successfully")


@router.get(MASTERS + "/meta/doctors")
def list_doctors(request: Request, user: User = Depends(PICK)):
    return success(templates.doctors(request, user), "Doctors retrieved successfully")


@router.get(MASTERS + "/{template_id}")
def get_master(template_id: str, request: Request, user: User = Depends(READ)):
    _params(id=template_id)
    return success(templates.get_template(request, user, template_id),
                   "Prescription template retrieved successfully")


@router.post(MASTERS, status_code=201)
async def create_master(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), TEMPLATE)
    data = await run_in_threadpool(templates.create_template, request, user, dto)
    return success(data, "Prescription template created successfully")


@router.put(MASTERS + "/{template_id}")
async def update_master(template_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), TEMPLATE)
    _params(id=template_id)
    data = await run_in_threadpool(templates.update_template, request, user, template_id, dto)
    return success(data, "Prescription template updated successfully")


@router.delete(MASTERS + "/{template_id}")
def delete_master(template_id: str, request: Request, user: User = Depends(DELETE)):
    _params(id=template_id)
    return success(templates.delete_template(request, user, template_id),
                   "Prescription template deleted successfully")


@router.get("/prescription-templates/for-appointment/{appointment_id}")
def list_for_appointment(appointment_id: str, request: Request, user: User = Depends(EMR)):
    _params(appointmentId=appointment_id)
    return success(templates.list_for_appointment(request, user, appointment_id),
                   "Prescription templates retrieved")


@router.post("/prescription-templates/for-appointment/{appointment_id}/{template_id}/used",
             status_code=201)
def mark_used(appointment_id: str, template_id: str, request: Request,
              user: User = Depends(EMR)):
    # class-validator reports a DTO's own field before the inherited one.
    _params(templateId=template_id, appointmentId=appointment_id)
    return success(templates.mark_used(request, user, appointment_id, template_id),
                   "Prescription template usage recorded")
