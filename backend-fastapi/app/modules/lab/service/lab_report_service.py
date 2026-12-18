"""The lab report: its PDF and sending it to the patient and the doctor.

The PDF follows lab-report-pdf.ts (watermark omitted).
"""

import logging
import re

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import clock, dispatch, mailer, pdf as pdf_core, staff_notice, staff_notify
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.modules.ipd_beds.service.ipd_beds_notices_service import _mask_phone
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.service import lab_common_service as common
from app.modules.lab.service import lab_report_pdf_service as report_pdf
from app.modules.lab.entity.lab_entity import REPORT_EVENT as EVENT
from app.modules.lab.entity.lab_entity import REPORT_TEMPLATES as _TEMPLATES
from app.modules.lab.service.lab_catalogue_service import report_settings, short_date

logger = logging.getLogger("klinivate")


def _engine(request: Request) -> Engine:
    return request.app.state.engine


def stage(order: dict) -> dict | None:
    """What can be issued now: final, interim (some tests verified) or nothing."""
    items = order["items"]
    verified = [i for i in items if i["verifiedAt"]]
    last = max((i["verifiedAt"] for i in verified), default=None)
    if order["status"] in common.FINALISED:
        return {"interim": False, "verified": len(items), "total": len(items), "last": last}
    if order["status"] == "Cancelled" or not verified:
        return None
    return {"interim": len(verified) < len(items), "verified": len(verified),
            "total": len(items), "last": last}


def _performed_at(item: dict) -> str | None:
    if item["source"] != "EXTERNAL":
        return None
    day = item["externalReportDate"]
    parts = [(item["externalLabName"] or "").strip() or "an outside lab",
             f"{short_date(day)} {day.year}" if day else None]
    return ", ".join(p for p in parts if p)


def _document(conn, order: dict, at: dict) -> bytes:
    tenant = order["tenantId"]
    settings = report_settings(conn, tenant)
    patient = order["patient"] or {}
    verifier = common.actor_name(conn, order["verifiedBy"]) if order["verifiedBy"] else "System"
    tests = []
    for item in order["items"]:
        performed = _performed_at(item)
        results = [] if at["interim"] and not item["verifiedAt"] else item["results"]
        tests.append({
            "testName": item["testName"], "sampleType": (item["test"] or {}).get("sampleType"),
            "performedAt": performed,
            "results": [{"paramName": r["paramName"], "value": r["value"], "unit": r["unit"],
                         "refRange": r["refRange"], "flag": r["flag"]} for r in results]})
    age = common.age(patient.get("dateOfBirth"))
    return report_pdf.build({
        "clinic": pdf_core.load_clinic_letterhead(conn, tenant),
        "reportColor": settings["reportColor"], "labName": settings["labName"],
        "logo": pdf_core.read_tenant_upload_image(settings["logoUrl"], tenant),
        "watermark": settings["showWatermark"],
        "labEmail": settings["labEmail"], "labPhone": settings["labPhone"],
        "orderId": order["id"], "patientName": patient.get("fullName") or "-",
        "patientPhone": patient.get("phone"), "patientAge": age,
        "patientGender": patient.get("gender"), "doctorName": common.doctor_name(order),
        "orderDate": str(order["orderDate"]), "status": order["status"],
        "sampleId": order["sampleId"], "sampleCollectedAt": order.get("sampleCollectedDate"),
        "collectedBy": order["collectedBy"],
        "reportedAt": order.get("reportReadyAt") or order.get("completedDate") or at["last"],
        "verifiedByName": None if verifier == "System" else verifier,
        "labObservations": order["labObservations"],
        "reportStage": (f"Interim ({at['verified']} of {at['total']} tests)"
                        if at["interim"] else None),
        "tests": tests})


def _pdf(engine: Engine, tenant: str, order_id: str) -> tuple[str, bytes, dict, dict]:
    with engine.connect() as conn:
        order = common.find_order(conn, tenant, order_id)
        at = stage(order)
        if not at:
            raise bad_request("The report is available once the results are entered and verified"
                              f" — this order is {order['status']}.")
        return f"lab-report-{order_id}.pdf", _document(conn, order, at), order, at


def pdf(request: Request, user: User, order_id: str) -> tuple[str, bytes]:
    name, content, _, _ = _pdf(_engine(request), user.tenant_id, order_id)
    return name, content


# -- sending --

def _render(template: str, values: dict) -> str:
    out = re.sub(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}",
                 lambda m: str(values.get(m[1]) or "—"), template.replace("\r\n", "\n"))
    return re.sub(r"\n{3,}", "\n\n", out).strip()


def _template(conn, tenant: str, channel: str, values: dict):
    """The clinic's own wording for the channel, else the built-in one."""
    if channel not in _TEMPLATES:
        return None
    custom = repo.custom_template(conn, tenant, EVENT, channel)
    subject, body = (custom["subject"], custom["body"]) if custom else _TEMPLATES[channel]
    return (_render(subject or "", values), _render(body, values),
            "custom" if custom else "default")


def _deliver(engine: Engine, settings: dict, tenant: str, channel: str, *, title: str,
             message: str, email: str | None, phone: str | None, order_id: str,
             attachments: list, values: dict | None = None) -> None:
    """One channel, one attempt, one log row; never raises."""
    source, status, reason = "none", "SENT", None
    try:
        with engine.connect() as conn:
            rendered = _template(conn, tenant, channel, values) if values else None
        subject, body = title, message
        if rendered:
            subject, body, source = rendered[0] or title, rendered[1] or message, rendered[2]
        if channel == "email" and email:
            staff_notify.send_email(engine, settings, email, subject, body, attachments)
        elif channel in ("sms", "whatsapp") and phone:
            send = dispatch.send_sms if channel == "sms" else dispatch.send_whatsapp
            send(settings, phone, body)
        elif channel == "webhook":
            dispatch.enqueue_webhook(engine, settings, str(tenant), EVENT,
                                     entity_type="lab_order", entity_id=order_id)
            return  # deliveries keep their own log
        else:
            kind = {"email": "email", "push": "push"}.get(channel, "phone")
            status, reason = "SKIPPED", f"missing_{kind}_recipient"
    except staff_notify._NotConfigured:
        status, reason = "FAILED", f"{channel}_not_configured"
    except (mailer.MailError, ApiError) as error:
        status, reason = "FAILED", str(getattr(error, "message", error))
    except Exception as error:
        status, reason = "FAILED", type(error).__name__
    if channel == "webhook":
        return
    with engine.begin() as conn:
        repo.insert(conn, "communication_logs", {
            "tenantId": tenant, "eventId": EVENT, "channel": channel, "status": status,
            "reason": staff_notice._reason_code(channel, reason),
            "recipientMasked": staff_notice._mask_email(email) if channel == "email"
            else _mask_phone(phone) if channel in ("sms", "whatsapp") else None,
            "templateSource": source,
            "deliveryMode": "text" if channel == "whatsapp" else None,
            "entityType": "lab_order", "entityId": order_id})


def _notify_patient(conn, order: dict, title: str, message: str) -> None:
    repo.notify_patient(conn, order, title, message)


def _dispatch(engine: Engine, order: dict, at: dict, recipients, content: bytes,
              filename: str) -> None:
    """sendLabResultsReady."""
    tenant, order_id = order["tenantId"], order["id"]
    patient = order["patient"] or {}
    with engine.connect() as conn:
        clinic = repo.clinic_name(conn, tenant)
        settings = mailer.settings_row(conn, tenant)
    name = patient.get("fullName") or ""
    attachments = [(filename, content, "application/pdf")]
    title = "Interim lab report ready" if at["interim"] else "Lab report ready"
    message = (f"Results for {at['verified']} of {at['total']} tests on your lab order {order_id}"
               " are ready. The remaining results will follow." if at["interim"]
               else f"Your lab report (order {order_id}) is now available.")
    if recipients is None or "patient" in recipients:
        with engine.begin() as conn:
            _notify_patient(conn, order, title, message)
        if settings:
            # The template's wording replaces the interim one, as in NestJS.
            values = {"patientName": name, "clinicName": clinic or "Clinic",
                      "doctorName": common.doctor_name(order), "orderReference": order_id}
            for channel in ("email", "sms", "whatsapp", "push", "webhook"):
                if staff_notice.channel_allowed(settings, EVENT, channel):
                    _deliver(engine, settings, tenant, channel, title=title, message=message,
                             email=patient.get("email"), phone=patient.get("phone"),
                             order_id=order_id, attachments=attachments, values=values)
    email = (order["doctor"] or {}).get("email")
    if (recipients is None or "doctor" in recipients) and email and settings \
            and staff_notice.channel_allowed(settings, EVENT, "email"):
        body = (f"Results for {at['verified']} of {at['total']} tests for {name} (order"
                f" {order_id}) are ready; the rest are awaited." if at["interim"]
                else f"The lab report for {name} (order {order_id}) is ready.")
        _deliver(engine, settings, tenant, "email", title=f"{title} — {name}", message=body,
                 email=email, phone=None, order_id=order_id, attachments=attachments)


def send(engine: Engine, user: User, order_id: str, recipients=None, auto: bool = False) -> dict:
    tenant = user.tenant_id
    with engine.connect() as conn:
        order = common.find_order(conn, tenant, order_id)
    if not stage(order):
        raise bad_request("Report is not ready to send. Verify the results first.")
    filename, content, order, at = _pdf(engine, tenant, order_id)
    _dispatch(engine, order, at, recipients, content, filename)

    status = order["status"] if at["interim"] \
        else "Delivered" if order["status"] == "Delivered" else "Report Sent"
    label = " & ".join(["patient", "doctor"] if recipients is None else recipients)
    with engine.begin() as conn:
        repo.set_report_sent(conn, order_id, status, clock.now_local())
        by = common.actor_name(conn, user.id)
        common.timeline(
            conn, order_id, "ReportSent", status=status, by=by,
            detail=f"Interim report ({at['verified']} of {at['total']} tests) sent to {label}"
            if at["interim"] else f"Report sent to {label}")
        if not at["interim"]:
            common.sync_sample(conn, tenant, order_id, status, by)
    if not auto and (recipients is None or "doctor" in recipients):
        common.notify_doctor(
            engine, user, order, "Lab report sent to you",
            f"The lab sent the report for {common.describe_order(order)}.", "success")
    return common.get_order(engine, tenant, order_id)


def send_report(request: Request, user: User, order_id: str, recipients) -> dict:
    return send(_engine(request), user, order_id, recipients)


