"""buildRecords and getHealthRecords. Both read only the patient's linked clinics."""

from datetime import UTC

from sqlalchemy.engine import Connection

from app.modules.patient_journey.service import patient_journey_journey_service as journey
from app.modules.patient_journey.service import patient_journey_plans_service as plans
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import with_asset_scope
from app.modules.patient_portal_records.repository import patient_portal_records_repository as repo
from app.modules.patient_portal_records.service import patient_portal_records_emr_service as emr
from app.modules.patient_portal_records.entity.patient_portal_records_entity import FINAL as _FINAL, SHOWN_PLANS as _SHOWN_PLANS
from app.modules.patient_portal_visits.service import patient_portal_visits_service as visits


def _moment(value) -> tuple[str, str]:
    """toClinicMoment of an aware or local time."""
    local = value.astimezone(emr.CLINIC_ZONE)
    return local.date().isoformat(), f"{local:%H:%M}"


def _lab_reports(conn: Connection, params: dict) -> list[dict]:
    """Final reports, and interim ones for the tests already verified."""
    orders = repo.lab_orders(conn, params)
    items: dict = {}
    for row in repo.lab_order_items(conn, [o["id"] for o in orders]):
        items.setdefault(row["order_id"], []).append(row)
    result = []
    for order in orders:
        tests = items.get(order["id"], [])
        verified = [t for t in tests if t["verifiedAt"]]
        final = order["status"] in _FINAL
        if not final and not verified:
            continue
        interim = not final and len(verified) < len(tests)
        reported = (order["reportSentAt"] or order["reportReadyAt"]
                    or max((t["verifiedAt"] for t in verified), default=None))
        day, time = _moment(reported) if reported else (order["ordered"], None)
        doctor = emr.person(order, "u")
        result.append({
            "id": f"record-lab-{order['id']}",
            "title": f"{'Interim Lab Report' if interim else 'Lab Report'} - {order['id']}",
            "type": "Lab Report", "date": day, "time": time,
            "clinicName": "Linked Clinic" if order["clinic"] is None else order["clinic"],
            "doctorName": "Assigned Doctor" if doctor is None else doctor,
            "result": f"{len(verified)} of {len(tests)} tests ready; the rest awaited" if interim
            else f"{len(tests)} test{'' if len(tests) == 1 else 's'}",
            "status": "Abnormal" if any(t["abnormal"] for t in (verified if interim else tests))
            else "Normal",
            "fileType": "PDF"})
    return result


def _documents(conn: Connection, params: dict) -> list[dict]:
    result = []
    for row in repo.documents(conn, params):
        outside = row["kind"] == "EXTERNAL_LAB_REPORT"
        day, time = _moment(row["createdAt"].replace(tzinfo=UTC))
        result.append({
            "id": f"record-document-{row['id']}", "title": row["title"],
            "type": "Outside Lab Report" if outside else "Education Canvas"
            if row["kind"] == "EDUCATION_CANVAS" else "Document",
            "date": day, "time": time,
            "clinicName": "" if row["clinic"] is None else row["clinic"], "doctorName": "",
            "result": (row["externalLabName"] or "Outside lab") if outside
            else "Available in documents",
            "status": "Completed",
            "fileType": "PDF" if row["mimeType"] == "application/pdf" else "PNG",
            "fileUrl": with_asset_scope(row["storagePath"], row["tenant"]),
            "documentId": row["id"],
            "canDelete": row["source"] == "PATIENT_PORTAL" and row["kind"] == "UPLOADED_DOCUMENT"})
    return result


def _entry(kind: str, source: str, title: str, record_type: str, date: str, clinic: str,
           doctor: str, result: str, status: str = "Completed") -> dict:
    return {"id": f"record-{kind}-{source}", "title": title, "type": record_type, "date": date,
            "clinicName": clinic, "doctorName": doctor, "result": result, "status": status,
            "fileType": "PDF"}


def records(conn: Connection, patient_id: str, tenant_ids: list[str]) -> list[dict]:
    if not tenant_ids:
        return []
    params = {"p": patient_id, "tenants": tenant_ids}
    found = _lab_reports(conn, params)
    for row in repo.prescriptions(conn, params):
        doctor = emr.doctor_of(row)
        clinic = f"Clinic {row['tenant'][:6]}" if row["clinic"] is None else row["clinic"]
        found.append(_entry(
            "prescription", row["id"], f"Prescription - {doctor}", "Prescription",
            emr.prescribed_on(row), clinic, doctor,
            ", ".join(row["diagnosis"] or []) or "Clinical diagnosis"))
    for bill in visits.invoices(conn, patient_id, tenant_ids):
        found.append(_entry(
            "invoice", bill["id"], f"Invoice - {bill['invoiceNo']}", "Billing", bill["date"],
            bill["clinicName"], bill["doctorName"], f"Total {bill['total']:.2f}",
            bill["status"]))
    for vital in emr.build(conn, patient_id, tenant_ids)["vitals"]:
        found.append(_entry(
            "vital", vital["id"], "Vitals Snapshot", "Vitals", vital["date"], vital["clinic"],
            vital["doctor"],
            f"BP {vital['bp']}, Pulse {vital['pulse']}, SpO2 {vital['spo2']}"))
    for visit in visits.appointments(conn, patient_id, tenant_ids):
        if visit["status"] == "Completed":
            found.append(_entry(
                "appointment", visit["id"], f"Consultation - {visit['department']}",
                "Consultation", visit["date"], visit["clinicName"], visit["doctorName"],
                visit["notes"] or "Consultation completed."))
    found += _documents(conn, params)
    found.sort(key=lambda record: record["date"], reverse=True)
    return found


def _advised(plan: dict) -> dict:
    """toPortalAdvisedPlan: what the patient may see of a plan."""
    items = []
    for item in plan.get("items") or []:
        entry = {key: item[key] for key in ("name", "sessions", "rate", "gstPercent")
                 if key in item}
        entry.update({key: item.get(key) for key in ("area", "intervalWeeks", "intervalDays")})
        items.append(entry)
    return {
        **{key: plan.get(key) for key in ("id", "estimateNo", "name", "planType", "status",
                                          "advisedByName", "note", "invoiceNumber")},
        "advisedOn": plan.get("advisedOn") or "", "validTill": plan.get("validTill") or "",
        "discountPercent": "0" if plan.get("discountPercent") is None
        else plan["discountPercent"],
        "items": items}


def health_records(conn: Connection, patient_id: str, tenant_ids: list[str]) -> list[dict]:
    result = []
    for tenant_id in tenant_ids:
        name = repo.tenant_name(conn, tenant_id)
        record = journey.assemble(conn, patient_id, tenant_id, True, False)
        result.append({
            "tenantId": tenant_id, "clinicName": name or "", "journey": record,
            "advisedPlans": [_advised(p) for p in plans.list_plans(conn, patient_id, tenant_id)
                             if p["status"] in _SHOWN_PLANS],
            "lastContactDate": record.get("lastContactDate")})
    return result
