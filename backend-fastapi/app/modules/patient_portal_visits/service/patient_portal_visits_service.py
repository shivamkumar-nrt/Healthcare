"""Appointments and invoices. Every query carries the patient id and their linked clinics."""

from datetime import UTC

from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.modules.patient_portal_public.service.patient_portal_public_service import initials
from app.modules.patient_portal_public.service.patient_portal_public_browse_service import number
from app.modules.patient_portal_visits.repository import patient_portal_visits_repository as repo
from app.modules.patient_portal_visits.entity.patient_portal_visits_entity import AMENDABLE, CLINIC_ZONE  # noqa: F401


def doctor_name(row) -> str:
    name = " ".join(filter(None, (row["firstName"], row["lastName"]))).strip()
    if name:
        return name
    return row["email"] if row["email"] is not None else "Assigned Doctor"


def _utc_day(value) -> str:
    """toISOString() of a `timestamp` column the app wrote in local time."""
    return value.astimezone(UTC).date().isoformat()


def _type(reason, notes) -> str:
    value = f"{reason or ''} {notes or ''}".lower()
    if "follow-up" in value or "follow up" in value:
        return "Follow-up"
    return "New Visit" if "new" in value else "Consultation"


def appointments(conn: Connection, patient_id: str, tenant_ids: list[str],
                 only: str | None = None) -> list[dict]:
    if not tenant_ids:
        return []
    params = {"p": patient_id, "tenants": tenant_ids}
    invoiced = {row[0]: row[1] for row in repo.invoiced_rows(conn, params) if row[0]}
    where = 'a."patientId" = :p AND a."tenantId" = ANY(CAST(:tenants AS uuid[]))'
    if only:
        where += " AND a.id = :id"
        params["id"] = only
    rows = repo.appointment_rows(conn, where, params)
    result = []
    for row in rows:
        doctor = doctor_name(row)
        clinic = row["clinic"] if row["clinic"] is not None else "Linked Clinic"
        kind = (row["visitType"] or "").lower()
        status = row["status"]
        result.append({
            "id": row["id"], "clinicName": clinic, "clinicLogo": initials(clinic),
            "doctorName": doctor, "doctorAvatar": initials(doctor),
            "department": next((v for v in (row["department"], row["specialization"])
                                if v is not None), "General Medicine"),
            "date": row["day"], "time": row["startTime"] or "00:00",
            "type": "Video" if "tele" in kind or "video" in kind else "In-Person",
            "status": {"completed": "Completed", "cancelled": "Cancelled",
                       "no_show": "Cancelled"}.get(status, "Upcoming"),
            "clinicStatus": status or "scheduled",
            "consultationFee": number(row["consultationFee"]),
            "appointmentType": _type(row["reason"], row["notes"]),
            "notes": row["notes"] or "",
            "prescriptionId": row["prescription"],
            "invoiceId": invoiced.get(row["id"]),
            "canReschedule": status in AMENDABLE,
            "meeting": {"provider": row["provider"], "status": row["meetingStatus"],
                        "joinUrl": row["joinUrl"]} if row["meeting"] else None,
        })
    return result


def _children(conn: Connection, table: str, columns: str, ids: list, order: str) -> dict:
    found: dict = {}
    for row in repo.child_rows(conn, table, columns, ids, order):
        found.setdefault(row["invoice"], []).append(row)
    return found


def invoices(conn: Connection, patient_id: str, tenant_ids: list[str]) -> list[dict]:
    if not tenant_ids:
        return []
    rows = repo.invoice_rows(conn, patient_id, tenant_ids)
    links = dict(repo.invoice_links(conn, patient_id, tenant_ids))
    ids = [row["id"] for row in rows]
    items = _children(conn, "patient_invoice_items", "description, amount", ids, '"sortOrder"')
    paid = _children(conn, "patient_payments", 'status::text AS status, method::text AS method,'
                     ' "paidAt"', ids, '"paidAt" DESC')
    refunds = _children(conn, "patient_refunds", 'amount, "createdAt", "processedAt"', ids,
                        '"createdAt" DESC')
    result = []
    for row in rows:
        payment = next((p for p in paid.get(row["id"], []) if p["status"] == "success"), None)
        refund = next(iter(refunds.get(row["id"], [])), None)
        day = _utc_day(row["invoiceDate"])
        moment = row["paidAt"] or (payment["paidAt"] if payment else None)
        moment = moment.astimezone(CLINIC_ZONE) if moment else None
        method = row["method"]
        result.append({
            "id": row["id"], "invoiceNo": row["invoiceNumber"],
            "clinicName": row["clinic"] if row["clinic"] is not None else "Linked Clinic",
            "doctorName": doctor_name(row), "date": day,
            "dueDate": row["due"] if row["due"] is not None else day,
            "status": {"refunded_pending": "Refund Pending", "refunded": "Refunded",
                       "paid": "Paid", "cancelled": "Cancelled"}.get(row["status"], "Pending"),
            "items": [{"description": i["description"], "amount": number(i["amount"])}
                      for i in items.get(row["id"], [])],
            "discount": number(row["discount"]), "total": number(row["total"]),
            "amountPaid": number(row["amountPaid"]), "amountDue": number(row["amountDue"]),
            "currency": row["currency"] if row["currency"] is not None else "INR",
            "paymentMethod": method if method is not None
            else payment["method"] if payment else None,
            "paidDate": moment.date().isoformat() if moment else None,
            "paidTime": f"{moment:%H:%M}" if moment else None,
            "refundStatus": {"pending": "Pending", "processed": "Processed",
                             "rejected": "Rejected"}.get(row["refund"]),
            "refundAmount": number(refund["amount"]) if refund else None,
            "refundRequestedDate": refund["createdAt"].date().isoformat() if refund else None,
            "refundProcessedDate": _utc_day(refund["processedAt"])
            if refund and refund["processedAt"] else None,
            "appointmentId": links.get(row["id"]),
        })
    return result


def one_of_mine(rows: list[dict], wanted: str, kind: str) -> dict:
    """Looked up only among the patient's own rows: anything else is not found."""
    found = next((row for row in rows if row["id"] == wanted), None)
    if not found:
        raise not_found(f"{kind} {wanted} not found")
    return found


def invoice_clinic(conn: Connection, patient_id: str, invoice_id: str) -> str:
    """findInvoiceForPatientOrThrow: any clinic, but only the patient's own invoice."""
    if not repo.patient_exists(conn, patient_id):
        raise not_found("Patient not found")
    tenant_id = repo.invoice_tenant(conn, invoice_id, patient_id)
    if not tenant_id:
        raise not_found(f"Invoice {invoice_id} not found")
    return tenant_id
