"""The patient's prescriptions, the reorder ask and the portal dashboard."""

import logging
import math
from datetime import UTC, datetime

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.modules.appointments.service.appointments_journey_service import parse_notes
from app.modules.notifications.service import notifications_notices_service as notices
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import with_asset_scope
from app.modules.patient_portal_browse.service import patient_portal_browse_service as browse
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_prescriptions.repository import patient_portal_prescriptions_repository as repo
from app.modules.patient_portal_prescriptions.service import patient_portal_prescriptions_fulfilment_service as fulfilment
from app.modules.patient_portal_public.service.patient_portal_public_service import initials
from app.modules.patient_portal_records.service import patient_portal_records_emr_service as emr
from app.modules.patient_portal_records.service import patient_portal_records_service as records
from app.modules.patient_portal_visits.service import patient_portal_visits_service as visits
from app.modules.patients.service import patients_mapper_service as mapper

logger = logging.getLogger("klinivate")

def _dto(conn: Connection, row, items: list) -> dict:
    notes = parse_notes(row["additionalNotes"])
    doctor = emr.doctor_of(row)
    clinic = f"Clinic {row['tenant'][:6]}" if row["clinic"] is None else row["clinic"]
    department = next((v for v in (row["department"], row["specialization"]) if v is not None),
                      "General Medicine")
    diagnosis = ", ".join(row["diagnosis"] or [])
    clinical, symptoms, allergies, follow_notes, examination = notes
    return {
        "id": row["id"], "doctorName": doctor, "doctorAvatar": initials(doctor),
        "department": department, "clinicName": clinic, "date": emr.prescribed_on(row),
        "time": row["startTime"] if row["startTime"] is not None else "00:00",
        "tenantId": row["tenant"], "tenantSlug": row["slug"] or "",
        "doctorId": row["visitDoctorId"] or row["doctorId"],
        "branchId": row["branchId"] or "",
        "branchName": row["branch"] if row["branch"] is not None else clinic,
        "departmentId": row["departmentId"] or "", "departmentName": department,
        "diagnosis": diagnosis or "Clinical diagnosis",
        "medicines": [{
            "name": item["medication"], "type": item["type"],
            "dosage": "As directed" if item["dosage"] is None else item["dosage"],
            "frequency": item["frequency"], "route": item["route"],
            "duration": "As advised" if item["duration"] is None else item["duration"],
            "instructions": "Take as directed by your doctor" if item["instructions"] is None
            else item["instructions"],
            "quantity": item["quantity"], "refills": item["refills"]} for item in items],
        "advice": (row["advice"] or "").strip(),
        "clinicalNotes": clinical, "examination": examination,
        "generalInstructions": (row["generalInstructions"] or "").strip(),
        "symptoms": symptoms, "allergies": allergies, "followUpNotes": follow_notes,
        "followUp": row["followUp"], "appointmentId": row["appointment"],
    }


def _delivery_clinics(conn: Connection, tenants: list[str]) -> set:
    """Clinics that let a patient ask for a refill to be sent home; failure reads as none."""
    if not tenants:
        return set()
    try:
        return repo.delivery_clinic_ids(conn, tenants)
    except Exception:
        logger.warning("Refill home-delivery setting unavailable")
        return set()


def _latest_refills(conn: Connection, ids: list[str]) -> dict:
    """Each prescription's latest refill request and, for a delivery, its parcel."""
    result: dict = {}
    if not ids:
        return result
    try:
        requests = repo.refill_requests(conn, ids)
        stale = datetime.now().timestamp() - 30 * 24 * 60 * 60
        latest: dict = {}
        for request in requests:
            key = str(request["prescriptionId"])
            if key in latest:
                continue
            closed = request["handledAt"].timestamp() if request["handledAt"] else None
            if request["status"] != "Pending" and closed is not None and closed < stale:
                continue
            latest[key] = request
        wanted = [str(r["id"]) for r in latest.values() if r["fulfilmentMode"] == "delivery"]
        parcels: dict = {}
        if wanted:
            for parcel in repo.refill_parcels(conn, wanted):
                parcels.setdefault(str(parcel["reorderRequestId"]), parcel)
        for key, request in latest.items():
            parcel = parcels.get(str(request["id"]))
            result[key] = {
                "status": request["status"], "fulfilmentMode": request["fulfilmentMode"] or "pickup",
                "deliveryAddress": request["deliveryAddress"],
                "requestedAt": local_iso(request["requestedAt"]) or "",
                "handledAt": local_iso(request["handledAt"]),
                "delivery": {
                    "code": parcel["code"], "status": parcel["status"],
                    "dispatchedAt": local_iso(parcel["dispatchedAt"]),
                    "deliveredAt": local_iso(parcel["deliveredAt"]),
                    "failureReason": parcel["failureReason"]} if parcel else None}
    except Exception:
        logger.warning("Refill tracking unavailable")
    return result


def prescriptions(engine: Engine, patient_id: str, tenant_ids: list[str]) -> list[dict]:
    if not tenant_ids:
        return []
    with engine.connect() as conn:
        rows = repo.signed_prescriptions(conn, patient_id, tenant_ids)
        items: dict = {}
        for item in repo.prescription_items(conn, [r["id"] for r in rows]):
            items.setdefault(item["prescription"], []).append(item)
        deliveries = _delivery_clinics(conn, [r["tenant"] for r in rows])
        refills = _latest_refills(conn, [r["id"] for r in rows])
        built = [_dto(conn, row, items.get(row["id"], [])) for row in rows]
    keyed = [{"id": r["id"], "tenant": r["tenant"]} for r in rows]
    try:
        statuses = fulfilment.status_by_prescription(engine, keyed)
    except Exception:
        logger.warning("Prescription dispense status unavailable")
        statuses = {}
    try:
        eligibility = fulfilment.reorder_eligibility(engine, keyed)
    except Exception:
        logger.warning("Prescription reorder eligibility unavailable")
        eligibility = {}
    for dto, row in zip(built, rows):
        known = statuses.get(row["id"])
        dto["dispenseStatus"] = known["status"] if known else None
        dto["refillRequestedAt"] = known["refillRequestedAt"] if known else None
        dto["canReorder"] = eligibility.get(row["id"], True)
        dto["homeDeliveryAvailable"] = row["tenant"] in deliveries
        dto["latestRefill"] = refills.get(row["id"])
    return built


def signed_prescription(conn: Connection, patient_id: str, prescription_id: str) -> dict:
    """findPrescriptionForPatientOrThrow."""
    row = repo.find_signed(conn, patient_id, prescription_id)
    if not row:
        raise not_found(f"Prescription {prescription_id} not found")
    return row


def _asked_at(now: datetime) -> str:
    return iso_utc(now.astimezone(UTC).replace(tzinfo=None))


def reorder(engine: Engine, patient_id: str, prescription_id: str, dto: dict) -> dict:
    """requestPrescriptionReorder."""
    with engine.connect() as conn:
        prescription = signed_prescription(conn, patient_id, prescription_id)
        mode = dto.get("fulfilmentMode") or "pickup"
        address = (dto.get("deliveryAddress") or "").strip() or None
        delivery = mode == "delivery"
        if delivery:
            if prescription["tenant"] not in _delivery_clinics(conn, [prescription["tenant"]]):
                raise bad_request(
                    "This clinic does not deliver refills. Please collect it from the pharmacy.")
            if not address:
                raise bad_request("Enter the delivery address.")
        fields = {
            "fulfilmentMode": "delivery" if delivery else "pickup",
            "deliveryAddress": address if delivery else None,
            "deliveryPhone": ((dto.get("deliveryPhone") or "").strip() or None) if delivery
            else None}
        medicines = [
            " · ".join(filter(None, (item[0], item[1]))).strip()
            for item in repo.item_names(conn, prescription["id"])]
        medicines = [m for m in medicines if m]
        patient_name = repo.patient_full_name(conn, patient_id)
        existing = repo.pending_reorder(conn, prescription["id"])
    note = (dto.get("note") or "").strip()
    now = datetime.now()
    if not existing:
        if fulfilment.reorder_eligibility(engine, [prescription]).get(prescription["id"]) is False:
            raise bad_request(
                "This prescription has no repeats left to dispense. Please book a review with your"
                " doctor for a new prescription.")
        with engine.begin() as conn:
            repo.insert_reorder_request(conn, {
                "tenantId": prescription["tenant"], "patientId": patient_id,
                "prescriptionId": prescription["id"], "appointmentId": prescription["appointment"],
                "status": "Pending", "note": note or None, "requestedAt": now, **fields})
    if existing:
        if any((existing[k] if existing[k] is not None else default) != fields[k]
               for k, default in (("fulfilmentMode", "pickup"), ("deliveryAddress", None),
                                  ("deliveryPhone", None))):
            with engine.begin() as conn:
                repo.update_reorder_request(conn, existing["id"], fields)
        return {"requested": True, "requestedAt": local_iso(existing["requestedAt"])}
    body = "\n".join(filter(None, (
        f"Requested again: {', '.join(medicines)}" if medicines
        else "Requested the prescription again.",
        f"Home delivery to: {fields['deliveryAddress']}" if delivery else None,
        f"Patient note: {note}" if note else None)))
    with engine.begin() as conn:
        repo.insert_communication(conn, {
            "tenantId": prescription["tenant"], "patientId": patient_id, "channel": "IN_APP",
            "direction": "INBOUND", "purpose": "CLINICAL", "deliveryStatus": "DELIVERED",
            "title": "Medicine reorder request", "body": body,
            "templateKey": "patient.prescription.reorder", "deliveredAt": now, "occurredAt": now})
    try:
        notices.prescription_reorder(engine, prescription["tenant"], patient_id, patient_name,
                                     prescription["id"], medicines)
    except Exception:
        logger.warning("Prescription reorder notification failed for %s", prescription_id)
    return {"requested": True, "requestedAt": _asked_at(now.astimezone())}


# ------------------------------------------------------------------ dashboard

def _relative(value: datetime) -> str:
    days = math.floor((datetime.now(UTC) - value).total_seconds() / 86400)
    if days <= 0:
        return "Today"
    if days == 1:
        return "1 day ago"
    if days < 30:
        return f"{days} days ago"
    months = days // 30
    return "1 month ago" if months == 1 else f"{months} months ago"


def _moment(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def _day_moment(day: str) -> datetime:
    return datetime.fromisoformat(day).replace(tzinfo=UTC)


def _activity(patient: dict, links: list, appointments, invoices, prescriptions_, found) -> list:
    created, updated = mapper.iso_utc(patient["createdAt"]), mapper.iso_utc(patient["updatedAt"])
    items = [
        {"id": f"patient-updated-{patient['id']}", "type": "record",
         "text": "Your shared patient profile was updated.", "date": updated[:10],
         "time": _relative(_moment(updated))},
        {"id": f"patient-created-{patient['id']}", "type": "record",
         "text": "Your patient account is active in the shared network.", "date": created[:10],
         "time": _relative(_moment(created))}]
    for link in links:
        if not link["name"]:
            continue
        stamp = local_iso(link["createdAt"])
        items.append({"id": f"patient-link-{link['id']}", "type": "record",
                      "text": f"Linked with {link['name']}.", "date": stamp[:10],
                      "time": _relative(_moment(stamp))})
    for visit in appointments[:3]:
        items.append({"id": f"appointment-{visit['id']}", "type": "appointment",
                      "text": f"Appointment {visit['status'].lower()} with {visit['doctorName']}.",
                      "date": visit["date"], "time": _relative(_day_moment(visit["date"]))})
    for bill in invoices[:2]:
        items.append({"id": f"invoice-{bill['id']}", "type": "invoice",
                      "text": f"Invoice {bill['invoiceNo']} is {bill['status'].lower()}.",
                      "date": bill["date"], "time": _relative(_day_moment(bill["date"]))})
    for rx in prescriptions_[:2]:
        items.append({"id": f"prescription-{rx['id']}", "type": "prescription",
                      "text": f"Prescription from {rx['doctorName']} is available.",
                      "date": rx["date"], "time": _relative(_day_moment(rx["date"]))})
    for record in found[:1]:
        items.append({"id": f"record-{record['id']}", "type": "record",
                      "text": f"{record['title']} was added to your records.",
                      "date": record["date"], "time": _relative(_day_moment(record["date"]))})
    items.sort(key=lambda entry: entry["date"], reverse=True)
    return items[:6]


def dashboard(engine: Engine, patient_id: str) -> dict:
    tenant_ids = clinic_ids(engine, patient_id)
    with engine.connect() as conn:
        row = repo.patient_row(conn, patient_id)
        clinics = repo.clinics_of(conn, patient_id)
        links = repo.links_of(conn, patient_id)
        appointments = visits.appointments(conn, patient_id, tenant_ids)
        invoices = visits.invoices(conn, patient_id, tenant_ids)
        found = records.records(conn, patient_id, tenant_ids)
        emr_summary = emr.build(conn, patient_id, tenant_ids)
        doctors = browse.clinic_doctors(conn, tenant_ids)
    rx = prescriptions(engine, patient_id, tenant_ids)
    detail = mapper.detail(row, {
        "lastVisit": mapper.day(row["lastVisit"]), "totalVisits": row["totalVisits"],
        "nextAppointment": mapper.day(row["nextAppointment"]), "primaryDoctor": row["primaryDoctor"],
        "branch": row["branch"], "visitHistory": [], "prescriptions": [], "labReports": [],
        "invoices": [], "vitalsHistory": []})
    detail["avatarUrl"] = with_asset_scope(row["avatar"], tenant_ids[0] if tenant_ids else None)
    return {
        "patient": detail, "appointments": appointments, "invoices": invoices, "prescriptions": rx,
        "records": found, "clinics": clinics, "clinicDoctors": doctors,
        "recentActivity": _activity(row, links, appointments, invoices, rx, found),
        "emr": emr_summary,
    }
