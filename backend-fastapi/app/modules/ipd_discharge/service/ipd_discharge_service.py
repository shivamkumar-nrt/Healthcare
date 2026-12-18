"""Discharge summary, clearances and follow-up. Port of ipd-discharge.service.ts."""

import logging
import re

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.ipd_discharge.repository import ipd_discharge_repository as repo
from app.modules.ipd_discharge.entity.ipd_discharge_entity import (
    FREQUENCY_LABELS, MEDICINE_FIELDS, TEXT_FIELDS, TOLERANCE)

logger = logging.getLogger("klinivate")


def _money(value) -> str:
    return f"₹{db.inr(value)}"


def _plural(count: int, one: str, many: str | None = None) -> str:
    return f"{count} {one if count == 1 else many or one + 's'}"


def evaluate_clearances(facts: dict) -> dict:
    """evaluateClearances."""
    outcome, status = facts["outcome"], facts["summaryStatus"]
    # LAMA and death never wait for paperwork.
    summary_blocks = status != "Signed" and outcome not in ("LAMA", "Expired")

    def item(key, label, state, blocking, detail):
        return {"key": key, "label": label, "status": state, "blocking": blocking,
                "detail": detail}

    doses, lab = facts["overdueDoses"], facts["openLabOrders"]
    alerts, plans = facts["unacknowledgedAlerts"], facts["activeCarePlans"]
    corporate = (f" {_money(facts['corporateDue'])} is owed by the sponsoring company on credit."
                 if facts["corporateDue"] > 0 else "")
    items = [
        item("summary", "Discharge summary",
             "clear" if status == "Signed" else "blocked" if summary_blocks else "info",
             summary_blocks,
             "Signed by a doctor." if status == "Signed"
             else "A draft exists but is not signed yet." if status == "Draft"
             else "Not written yet."),
        item("doses", "Medicines due", "blocked" if doses > 0 else "clear", doses > 0,
             f"{_plural(doses, 'dose')} past due and not charted." if doses > 0
             else "Every due dose is charted."),
        item("lab", "Laboratory", "blocked" if lab > 0 else "clear", lab > 0,
             f"{_plural(lab, 'lab order')} still with the lab." if lab > 0
             else "No lab work outstanding."),
        item("alerts", "Urgent nursing notes", "info" if alerts > 0 else "clear", False,
             f"{_plural(alerts, 'urgent note')} not acknowledged." if alerts > 0
             else "All acknowledged."),
        item("careplans", "Nursing care plans", "info" if plans > 0 else "clear", False,
             f"{_plural(plans, 'care plan item')} still active. They are closed when the patient"
             " leaves." if plans > 0 else "None active."),
        item("billing", "Billing", "info", False,
             f"{_money(facts['unbilledAmount'])} not yet billed, {_money(facts['billsDue'])} due"
             f" on issued bills, {_money(facts['depositHeld'])} held as deposit.{corporate}"
             " The final bill is issued after discharge."),
    ]
    theatre, booked = facts["surgeriesInProgress"], facts["surgeriesScheduled"]
    recovering = facts["inRecovery"]
    if theatre > 0 or booked > 0 or recovering > 0:
        blocked = theatre > 0 or recovering > 0
        parts = [
            f"{_plural(theatre, 'surgery')} still in theatre." if theatre > 0 else None,
            "The patient is still in the recovery room. Discharge them from recovery first."
            if recovering > 0 else None,
            f"{_plural(booked, 'booked surgery')} will be cancelled at discharge."
            if booked > 0 else None,
        ]
        items.append(item("surgery", "Surgery", "blocked" if blocked else "info", blocked,
                          " ".join(p for p in parts if p)))
    blocking = [i for i in items if i["blocking"]]
    return {"items": items, "blocking": blocking, "ready": not blocking}


def collect_facts(conn: Connection, tenant_id: str, admission_id: str, outcome: str) -> dict:
    raw = repo.collect_facts(conn, tenant_id, admission_id)
    return {
        "outcome": outcome,
        "summaryStatus": raw["summaryStatus"],
        "overdueDoses": raw["overdueDoses"],
        "openLabOrders": raw["openLabOrders"],
        "unacknowledgedAlerts": raw["unacknowledgedAlerts"],
        "activeCarePlans": raw["activeCarePlans"],
        "unbilledAmount": raw["unbilledAmount"],
        "billsDue": max(0.0, raw["patientShare"] - raw["patientPaid"]),
        "corporateDue": max(0.0, raw["corporateShare"] - raw["corporatePaid"]),
        "depositHeld": raw["depositHeld"],
        "surgeriesInProgress": raw["surgeriesInProgress"],
        "surgeriesScheduled": raw["surgeriesScheduled"],
        "inRecovery": raw["inRecovery"],
    }


def assert_can_discharge(conn: Connection, admission: dict, outcome: str,
                         override_reason: str | None) -> str | None:
    """For the admissions discharge route. Returns the reason an override was used."""
    facts = collect_facts(conn, str(admission["tenantId"]), str(admission["id"]), outcome)
    result = evaluate_clearances(facts)
    if result["ready"]:
        return None
    reason = (override_reason or "").strip()
    if len(reason) >= 10:
        return reason
    raise db.conflict("The patient cannot be discharged yet: " + " ".join(
        f"{i['label']}: {i['detail']}" for i in result["blocking"]))


def close_out(conn: Connection, admission: dict, user: User, at) -> dict:
    """Stops what is still running, inside the discharge transaction. `at` is naive UTC."""
    params = {"tenant": str(admission["tenantId"]), "admission": str(admission["id"]),
              "user": user.id, "at": at}
    orders = repo.running_orders(conn, params)
    stoppable = [o for o in orders if o["orderType"] != "Lab"]
    for order in stoppable:
        repo.save_order(conn, order, {
            "status": "Stopped",
            "stopAt": at if at > order["startAt"] else None,
            "statusHistory": [*order["statusHistory"], {
                "status": "Stopped", "at": iso_utc(at), "byUserId": user.id,
                "reason": "Patient left the hospital"}],
        })
    if stoppable:
        repo.cancel_pending_doses(conn, [str(o["id"]) for o in stoppable])
    visits, plans = repo.close_related(conn, params)
    return {"ordersStopped": len(stoppable), "visitsEnded": visits, "carePlansClosed": plans}


def _summary_row(conn: Connection, tenant_id: str, admission_id: str) -> dict | None:
    return repo.summary_row(conn, tenant_id, admission_id)


def summary_dto(conn: Connection, tenant_id: str, admission_id: str) -> dict | None:
    summary = _summary_row(conn, tenant_id, admission_id)
    if not summary:
        return None
    addenda = repo.addenda(conn, tenant_id, summary["id"])
    names = db.staff_names(conn, [summary["authorId"], summary["signedByUserId"],
                                  *(a["authorId"] for a in addenda)])
    signer = summary["signedByUserId"]
    return {
        "id": str(summary["id"]),
        **{k: summary[k] for k in ("finalDiagnosis", "hospitalCourse", "proceduresDone",
                                   "conditionAtDischarge")},
        "dischargeMedications": summary["dischargeMedications"] or [],
        **{k: summary[k] for k in ("followUp", "instructions", "redFlags", "status")},
        "authorName": names.get(str(summary["authorId"]), "Staff"),
        "signedByName": names.get(str(signer)) if signer else None,
        "signedAt": iso_utc(summary["signedAt"]),
        "addenda": [{"id": str(a["id"]), "authorName": names.get(str(a["authorId"]), "Staff"),
                     "text": a["text"], "createdAt": iso_utc(a["createdAt"])} for a in addenda],
    }


def workflow(request: Request, user: User, admission_id: str, outcome: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        evaluated = evaluate_clearances(
            collect_facts(conn, user.tenant_id, admission["id"], outcome))
        summary = summary_dto(conn, user.tenant_id, admission["id"])
        orders = repo.running_order_count(conn, user.tenant_id, admission["id"])
    return {"admissionStatus": admission["status"], "summary": summary,
            "clearances": evaluated["items"], "ready": evaluated["ready"], "ordersToStop": orders}


def _course(conn: Connection, tenant_id: str, admission_id: str) -> str:
    zone = records.time_zone(conn, tenant_id)
    notes = repo.signed_notes(conn, tenant_id, admission_id)
    lines = []
    for note in sorted(notes, key=lambda n: n["signedAt"] or n["createdAt"]):
        parts = [f"Assessment: {note['assessment']}" if note["assessment"] else None,
                 f"Plan: {note['plan']}" if note["plan"] else None]
        parts = [p for p in parts if p]
        if parts:
            day = db.clinic_day(note["signedAt"] or note["createdAt"], zone)
            lines.append(f"{day} ({note['noteType']}): {'. '.join(parts)}")
    return "\n".join(lines)


def draft(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        meds = repo.running_medicines(conn, user.tenant_id, admission["id"])
        course = _course(conn, user.tenant_id, admission["id"])

    def frequency(m):
        if m["isPrn"]:
            return "PRN" + (f": {m['prnIndication']}" if m["prnIndication"] else "")
        return FREQUENCY_LABELS.get(m["frequency"], m["frequency"])

    return {
        "finalDiagnosis": admission["provisionalDiagnosis"] or "",
        "hospitalCourse": course,
        "dischargeMedications": [
            {"name": m["name"], "dose": f"{db.num(m['doseAmount'])} {m['doseUnit']}",
             "route": m["route"], "frequency": frequency(m),
             "duration": f"{m['durationDays']} days" if m["durationDays"] else "",
             "instructions": m["instructions"] or ""}
            for m in meds
        ],
    }


def claim_ai_draft(conn: Connection, draft_id: str | None, tenant_id: str, admission_id: str,
                   user_id: str, use_cases: tuple) -> str | None:
    """claimAiDraft: checks the dictated draft belongs here and marks it used."""
    if not draft_id:
        return None
    found = repo.lock_ai_draft(conn, draft_id, tenant_id, admission_id)
    if not found:
        raise bad_request("That AI draft does not belong to this admission")
    if found["useCase"] not in use_cases:
        raise bad_request("That AI draft was made for something else")
    if found["status"] == "Discarded":
        raise db.conflict("That AI draft was discarded")
    if found["status"] == "Draft":
        repo.save_ai_draft(conn, found, {
            "status": "Accepted", "resolvedByUserId": user_id, "resolvedAt": db.utc_now()})
    return str(found["id"])



def save_summary(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        admission = db.admission(conn, request, user, admission_id)
        repo.lock_admission(conn, admission["id"])
        summary = _summary_row(conn, user.tenant_id, admission["id"])
        if summary and summary["status"] == "Signed":
            raise db.conflict("The discharge summary is signed and cannot be edited. Add an"
                              " addendum instead.")
        ai_draft = claim_ai_draft(conn, dto.get("aiDraftId"), user.tenant_id, admission["id"],
                                  user.id, ("ipd_discharge_summary",))
        changes: dict = {}
        if ai_draft:
            changes = {"entryMode": "ai", "aiDraftId": ai_draft}
        # class-transformer keeps a sent null, so it clears the field.
        for key in TEXT_FIELDS:
            if key in dto:
                changes[key] = (dto[key] or "").strip() or None
        if "conditionAtDischarge" in dto:
            changes["conditionAtDischarge"] = dto["conditionAtDischarge"]
        if dto.get("dischargeMedications") is not None:
            medicines = [{k: m[k].strip() for k in MEDICINE_FIELDS} for m in dto["dischargeMedications"]]
            changes["dischargeMedications"] = [m for m in medicines if m["name"]]
        if summary:
            if "aiDraftId" in changes and summary["aiDraftId"]:
                summary["aiDraftId"] = str(summary["aiDraftId"])
            summary_id = str(repo.save_summary(conn, summary, changes)["id"])
        else:
            summary_id = repo.insert_summary(conn, {
                "tenantId": user.tenant_id, "branchId": admission["branchId"],
                "admissionId": admission["id"], "patientId": admission["patientId"],
                "authorId": user.id, "status": "Draft", "entryMode": "manual",
                "dischargeMedications": [], **changes})
        db.audit(conn, request, user, "UPDATE", "ipd_discharge_summary", summary_id,
                 {"admissionId": admission["id"], "status": "Draft", "saved": True})
    with engine.connect() as conn:
        return summary_dto(conn, user.tenant_id, admission["id"])


def sign(request: Request, user: User, admission_id: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        admission = db.admission(conn, request, user, admission_id)
        repo.lock_admission(conn, admission["id"])
        summary = _summary_row(conn, user.tenant_id, admission["id"])
        if not summary:
            raise not_found("Write the discharge summary first")
        if summary["status"] == "Signed":
            raise db.conflict("This summary is already signed")
        if not ((summary["finalDiagnosis"] or "").strip()
                and (summary["conditionAtDischarge"] or "").strip()):
            raise db.unprocessable("A summary needs at least the final diagnosis and the"
                                   " condition at discharge before it can be signed")
        repo.save_summary(conn, summary, {
            "status": "Signed", "signedByUserId": user.id, "signedAt": db.utc_now()})
        db.audit(conn, request, user, "UPDATE", "ipd_discharge_summary", summary["id"],
                 {"admissionId": admission["id"], "signed": True})
    with engine.connect() as conn:
        return summary_dto(conn, user.tenant_id, admission["id"])


def add_addendum(request: Request, user: User, admission_id: str, value: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        admission = db.admission(conn, request, user, admission_id)
        body = value.strip()
        if len(body) < 3:
            raise db.unprocessable("Write the correction or addition")
        summary = _summary_row(conn, user.tenant_id, admission["id"])
        if not summary:
            raise not_found("There is no discharge summary yet")
        if summary["status"] != "Signed":
            raise db.conflict("Only a signed summary takes an addendum. Edit the draft instead.")
        created = repo.insert_addendum(conn, {
            "tenantId": user.tenant_id, "summaryId": str(summary["id"]), "authorId": user.id,
            "text": body})
        db.audit(conn, request, user, "CREATE", "ipd_discharge_addendum", created,
                 {"summaryId": str(summary["id"]), "admissionId": admission["id"]})
    with engine.connect() as conn:
        return summary_dto(conn, user.tenant_id, admission["id"])


def _log_later(request: Request, user: User, action: str, entity_type: str, entity_id: str,
               new: dict) -> None:
    """IpdAuditService without a transaction: a failed entry is logged, not raised."""
    try:
        with request.app.state.engine.begin() as conn:
            db.audit(conn, request, user, action, entity_type, entity_id, new)
    except Exception as error:
        logger.error("Could not write IPD audit entry (%s %s): %s", entity_type, entity_id,
                     type(error).__name__)


def clearance_certificate(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        if admission["status"] == "Active":
            raise db.conflict("This patient has not been discharged yet. The certificate is"
                              " issued after discharge.")
        facts = collect_facts(conn, user.tenant_id, admission["id"], admission["status"])
        blockers = []
        if facts["unbilledAmount"] > TOLERANCE:
            blockers.append(f"₹{db.fixed(facts['unbilledAmount'])} of charges are not on a bill"
                            " yet. Issue the final bill first.")
        if facts["billsDue"] > TOLERANCE:
            blockers.append(f"₹{db.fixed(facts['billsDue'])} is still due on issued bills.")
        if blockers:
            raise db.conflict(" ".join(blockers))
        detail = repo.certificate_detail(conn, admission["id"], user.tenant_id) or {}
        names = db.staff_names(conn, [admission["doctorId"], user.id])
    certificate = {
        "certificateNumber": f"CLR-{admission['admissionNumber']}",
        "issuedAt": iso_utc(db.utc_now()),
        "issuedByName": names.get(user.id, "Staff"),
        "admissionNumber": admission["admissionNumber"],
        "patientName": detail.get("patient") or "",
        "patientNumber": detail.get("patient_number") or "",
        "admittedOn": iso_utc(admission["admittedOn"]),
        "dischargedOn": iso_utc(admission["dischargedOn"]),
        "outcome": admission["status"],
        "ward": detail.get("ward") or "",
        "bed": detail.get("bed") or "",
        "doctorName": names.get(admission["doctorId"], "Doctor"),
        "billNumber": detail.get("bill_number"),
        "billedAmount": db.num(detail.get("billed")),
        "paidAmount": db.num(detail.get("paid")),
        "depositHeld": db.num(facts["depositHeld"]),
        "settled": True,
    }
    _log_later(request, user, "VIEW", "ipd_clearance_certificate", admission["id"],
               {"admissionId": admission["id"],
                "certificateNumber": certificate["certificateNumber"]})
    return certificate


def book_follow_up(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        today, _ = records.zoned_now(records.time_zone(conn, user.tenant_id))
    day, time = dto["appointmentDate"], dto["startTime"]
    if admission["status"] == "Expired":
        raise db.unprocessable("This patient has died. No follow-up can be booked.")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day, re.ASCII):
        raise db.unprocessable("Use a date as YYYY-MM-DD")
    if day < today:
        raise db.unprocessable("A follow-up cannot be booked in the past")
    department = dto.get("departmentId") or admission["departmentId"]
    if not department:
        raise db.unprocessable(
            "This admission has no department, so the follow-up needs one choosing.")
    reason = dto.get("reason")
    appointment = writes.create(request, user, {
        "patientId": admission["patientId"],
        "doctorId": dto.get("doctorId") or admission["doctorId"],
        "departmentId": department, "branchId": admission["branchId"],
        "appointmentDate": day, "startTime": time,
        "reason": "Post-discharge follow-up" if reason is None else reason,
        "notes": f"Booked from the discharge of {admission['admissionNumber']}.",
    })
    _log_later(request, user, "CREATE", "ipd_discharge_follow_up", appointment["id"],
               {"admissionId": admission["id"], "appointmentId": appointment["id"],
                "appointmentDate": day, "startTime": time})
    return {k: appointment.get(k) for k in (
        "id", "tokenNumber", "appointmentDate", "startTime", "doctorName", "departmentName",
        "status")}
