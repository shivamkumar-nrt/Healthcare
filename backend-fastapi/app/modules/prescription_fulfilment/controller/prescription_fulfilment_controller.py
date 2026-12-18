"""Prescription fulfilment controller: HTTP routes only."""

import math

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.jsnum import to_number
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import success
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as service
from app.modules.settings.controller import base

# Prescribers and the counter alike.
READ = base.permission("tenant:opd.consultation:emr", "tenant:opd.consultation:view",
                       "tenant:pharmacy.dispensing:issue")

router = APIRouter(prefix="/api/v1", tags=["prescription-fulfilment"])


@router.get("/appointments/{appointment_id}/prescription/fulfilment")
def consultation_fulfilment(appointment_id: str, request: Request, user: User = Depends(READ)):
    data = service.consultation_fulfilment(
        request.app.state.engine, user.tenant_id, parse_uuid_pipe(appointment_id))
    return success(data, "Prescription fulfilment retrieved")


@router.get("/patients/{patient_id}/dispensed-medications")
def dispensed_medications(patient_id: str, request: Request, user: User = Depends(READ)):
    patient = parse_uuid_pipe(patient_id)
    given = request.query_params.getlist("limit")
    limit = to_number(given[0]) if len(given) == 1 else math.nan
    if not (math.isfinite(limit) and limit > 0):
        limit = 100
    data = service.dispensed_medications(request.app.state.engine, user.tenant_id, patient, limit)
    return success(data, "Dispensed medications retrieved")
