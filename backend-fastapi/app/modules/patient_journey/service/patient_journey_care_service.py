"""Billing ledger, consent, diagnosis readings and the communication register."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.modules.patient_journey.repository import patient_journey_care_repository as repo
from app.modules.patient_journey.dto.patient_journey_dto import parse_date
from app.modules.patient_journey.entity.patient_journey_entity import COMPLICATIONS, TEMPLATES
from app.modules.patient_journey.repository.patient_journey_common_repository import insert
from app.modules.patient_journey.service.patient_journey_common_service import (
    fixed,
    instant,
    iso,
    local,
    num,
    patient_or_404,
    profile_name,
    utc,
)
from app.modules.patient_journey.service.patient_journey_journey_service import can_view_billing

def ledger(conn: Connection, patient_id: str, user: User, section: str | None) -> dict:
    if not can_view_billing(conn, user):
        raise forbidden("You do not have permission to view billing amounts.")
    params = {"patient": patient_id, "tenant": user.tenant_id}
    # A pharmacy bill's mirror invoice is left out: its sale is listed below.
    invoices = [
        i for i in repo.invoices(conn, **params)
        if "[source:pharmacy_pos:" not in (i["notes"] or "")]
    ids = [str(i["id"]) for i in invoices]
    lines: dict = {}
    payments = []
    if ids:
        for line in repo.invoice_items(conn, ids):
            lines.setdefault(line["invoiceId"], []).append(line)
        payments = repo.payments(conn, user.tenant_id, ids)
    sales = repo.pos_sales(conn, **params)

    by_id = {i["id"]: i for i in invoices}
    consultations, procedures = [], []
    for payment in payments:
        invoice = by_id[payment["invoiceId"]]
        items = lines.get(invoice["id"], [])
        consult = any(i["serviceType"] == "consultation_fee" for i in items)
        name = (items[0]["description"] if items else None) or (
            f"{'Consultation' if consult else 'Procedure'} — {invoice['invoiceNumber']}")
        (consultations if consult else procedures).append({
            "id": str(payment["id"]), "date": iso(payment["paidAt"])[:10], "item": name,
            "mode": payment["method"] or "Unknown", "amount": num(payment["amount"])})
    pharmacy = [
        {"id": str(s["id"]), "date": iso(utc(s["createdAt"]))[:10],
         "item": f"Pharmacy — {s['code']}", "mode": s["paymentMethod"],
         "amount": num(s["paidAmount"])} for s in sales]

    def part(name: str, found: list) -> dict:
        return {"payments": found if section == name else found[:3], "totalCount": len(found)}

    pending = sum(float(i["amountDue"] or 0) for i in invoices)
    pending += sum(float(s["dueAmount"] or 0) for s in sales)
    return {
        "consultations": part("consultations", consultations),
        "proceduresAndPackages": part("proceduresAndPackages", procedures),
        "pharmacy": part("pharmacy", pharmacy),
        "pendingAmount": num(fixed(pending)),
        "currency": invoices[0]["currency"] if invoices else "INR",
    }


def update_consent(conn: Connection, patient_id: str, user: User, dto: dict) -> dict:
    patient_or_404(conn, patient_id, user.tenant_id)
    now = datetime.now(UTC)
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    repo.update_consent(conn, {**dto, "now": local(now), "id": patient_id})
    return {"whatsapp": dto["whatsappConsent"], "promotional": dto["promotionalConsent"],
            "capturedAt": iso_utc(now)}


def _entity(row: dict, moments: tuple = ()) -> dict:
    """A stored row as NestJS serialises the entity it saved."""
    result = {}
    for key, value in row.items():
        if key in ("createdAt", "updatedAt", "deletedAt"):
            value = iso(utc(value))
        elif key in moments:
            value = iso(instant(value))
        elif hasattr(value, "hex"):
            value = str(value)
        result[key] = value
    return result


def record_assessment(conn: Connection, patient_id: str, user: User, dto: dict) -> dict:
    patient_or_404(conn, patient_id, user.tenant_id)
    values = {
        "tenantId": user.tenant_id, "patientId": patient_id,
        "appointmentId": dto.get("appointmentId"), "diagnosisName": dto["diagnosisName"],
        "diagnosisCode": dto.get("diagnosisCode"), "severityTier": dto["severityTier"],
        "grade": None if dto.get("grade") is None else fixed(dto["grade"]),
        "gradeScale": dto.get("gradeScale"), "notes": dto.get("notes"),
        "assessedAt": (dto.get("assessedAt") or iso_utc(datetime.now(UTC)))[:10],
    }
    if dto.get("status"):
        values["status"] = dto["status"]
    row = insert(conn, "patient_diagnosis_assessments", values)
    return {**_entity(row), "grade": values["grade"], "assessedAt": values["assessedAt"]}


def templates(conn: Connection, patient_id: str, tenant_id: str) -> list[dict]:
    # NestJS reads any clinic's patient here; the clinic check is deliberate.
    patient = patient_or_404(conn, patient_id, tenant_id)
    return [t for t in TEMPLATES
            if t["purpose"] == "CLINICAL" or patient["promotionalConsent"]]


def log_communication(conn: Connection, patient_id: str, user: User, dto: dict) -> dict:
    patient = patient_or_404(conn, patient_id, user.tenant_id)
    purpose = dto.get("purpose") or "CLINICAL"
    if dto["direction"] == "OUTBOUND":
        if purpose == "PROMOTIONAL" and not patient["promotionalConsent"]:
            raise bad_request("This patient has not consented to promotional messages.")
        if dto["channel"] == "WHATSAPP" and not patient["whatsappConsent"]:
            raise bad_request("This patient has not consented to WhatsApp messages.")
    words = (dto["title"] if dto.get("body") is None else dto["body"]).lower()
    keywords = [k for k in COMPLICATIONS if k in words]
    staff = profile_name(conn, user.id)
    occurred = local(parse_date(dto["occurredAt"]) if dto.get("occurredAt") else datetime.now(UTC))
    row = insert(conn, "patient_communications", {
        "tenantId": user.tenant_id, "patientId": patient_id, "channel": dto["channel"],
        "direction": dto["direction"], "purpose": purpose, "title": dto["title"],
        **{k: dto.get(k) for k in ("body", "templateKey", "conversionTag",
                                   "conversionAppointmentId", "callLogId")},
        "complicationFlagged": bool(keywords), "complicationKeywords": keywords,
        "staffUserId": user.id, "staffName": staff, "occurredAt": occurred})
    if keywords:
        insert(conn, "patient_communication_escalations", {
            "tenantId": user.tenant_id, "communicationId": row["id"], "step": 1, "stage": "AGENT",
            "actorUserId": user.id, "actorName": staff,
            "note": f"Complication keywords detected: {', '.join(keywords)}",
            "occurredAt": occurred})
    return _entity(row, ("occurredAt",))


def add_escalation(conn: Connection, patient_id: str, communication_id: str, user: User,
                   dto: dict) -> dict:
    found = repo.communication_ids(conn, id=communication_id, patient=patient_id,
                                   tenant=user.tenant_id)
    if not found:
        raise not_found("Communication not found")
    step = repo.last_step(conn, communication_id) + 1
    occurred = parse_date(dto["occurredAt"]) if dto.get("occurredAt") else datetime.now(UTC)
    row = insert(conn, "patient_communication_escalations", {
        "tenantId": user.tenant_id, "communicationId": communication_id, "step": step,
        "stage": dto["stage"], "actorUserId": user.id, "actorName": profile_name(conn, user.id),
        "note": dto.get("note"), "occurredAt": local(occurred)})
    return _entity(row, ("occurredAt",))

