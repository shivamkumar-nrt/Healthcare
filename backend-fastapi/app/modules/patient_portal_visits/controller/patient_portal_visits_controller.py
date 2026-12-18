"""Patient portal visits controller: HTTP routes only (/api/v1/patient-portal/appointments and /invoices)."""

from urllib.parse import quote

from fastapi import APIRouter, Depends, Request, Response

from app.common.filters.errors import bad_request
from app.common.guards.auth import User, is_uuid
from app.common.interceptors.response import success
from app.modules.billing.service import billing_invoice_pdf_service as invoice_pdf
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_visits.service import patient_portal_visits_service as service

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-visits"])


def require_uuid(value: str) -> str:
    """The ParamsDto check."""
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def pdf(request: Request, filename: str, content: bytes) -> Response:
    disposition = ("attachment" if request.query_params.get("disposition") == "attachment"
                   else "inline")
    safe = filename if filename.isascii() else quote(filename)
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'{disposition}; filename="{safe}"'})


def _read(request: Request, user: User, build):
    linked = clinic_ids(request.app.state.engine, user.id)
    with request.app.state.engine.connect() as conn:
        return build(conn, user.id, linked)


@router.get("/appointments")
def appointments(request: Request, user: User = Depends(patient_only)):
    data = _read(request, user, service.appointments)
    return success(data, "Patient appointments retrieved successfully")


@router.get("/appointments/{appointment_id}")
def appointment(appointment_id: str, request: Request, user: User = Depends(patient_only)):
    data = service.one_of_mine(_read(request, user, service.appointments), appointment_id,
                               "Appointment")
    return success(data, "Patient appointment retrieved successfully")


@router.get("/invoices")
def invoices(request: Request, user: User = Depends(patient_only)):
    data = _read(request, user, service.invoices)
    return success(data, "Patient invoices retrieved successfully")


@router.get("/invoices/{invoice_id}")
def invoice(invoice_id: str, request: Request, user: User = Depends(patient_only)):
    data = service.one_of_mine(_read(request, user, service.invoices), invoice_id, "Invoice")
    return success(data, "Patient invoice retrieved successfully")


@router.get("/invoices/{invoice_id}/pdf")
def invoice_document(invoice_id: str, request: Request, user: User = Depends(patient_only)):
    require_uuid(invoice_id)
    engine = request.app.state.engine
    with engine.connect() as conn:
        tenant_id = service.invoice_clinic(conn, user.id, invoice_id)
    filename, content = invoice_pdf.build(engine, tenant_id, invoice_id)
    return pdf(request, filename, content)
