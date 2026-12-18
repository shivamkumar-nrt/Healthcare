"""Payment order, check and verification, only ever on the patient's own invoice."""

from fastapi import Request

from app.common.filters.errors import bad_request
from app.modules.billing.service import billing_service as billing
from app.modules.patient_portal_auth.service.patient_portal_auth_service import ensure_link
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_payments.repository import patient_portal_payments_repository as repo
from app.modules.patient_portal_payments.service import patient_portal_payments_recovery_service as recovery
from app.modules.patient_portal_payments.entity.patient_portal_payments_entity import PROCEDURE_MARKER
from app.modules.patient_portal_visits.service import patient_portal_visits_service as visits


def _own(engine, patient_id: str, invoice_id: str, booking: bool) -> str:
    """The invoice's clinic; anyone else's invoice is not found."""
    with engine.connect() as conn:
        tenant = visits.invoice_clinic(conn, patient_id, invoice_id)
        if booking:
            row = repo.invoice_booking_info(conn, invoice_id, patient_id)
            if not row[0] and not PROCEDURE_MARKER.search(row[1] or ""):
                raise bad_request("Invoice is not available for booking payment.")
    return tenant


def create_order(request: Request, patient_id: str, invoice_id: str, booking: bool) -> dict:
    engine = request.app.state.engine
    tenant = _own(engine, patient_id, invoice_id, booking)
    return billing.create_order(engine, billing._System(tenant), invoice_id)


def check(request: Request, patient_id: str, invoice_id: str) -> dict:
    engine = request.app.state.engine
    tenant = _own(engine, patient_id, invoice_id, False)
    return recovery.reconcile(engine, tenant, invoice_id)


def verify(request: Request, patient_id: str, invoice_id: str, dto: dict, booking: bool) -> dict:
    engine = request.app.state.engine
    tenant = _own(engine, patient_id, invoice_id, booking)
    billing.verify(engine, billing._System(tenant), None, invoice_id, dto)
    if booking:
        ensure_link(engine, patient_id, tenant)
    linked = clinic_ids(engine, patient_id)
    with engine.connect() as conn:
        rows = visits.invoices(conn, patient_id, linked)
    return visits.one_of_mine(rows, invoice_id, "Invoice")
