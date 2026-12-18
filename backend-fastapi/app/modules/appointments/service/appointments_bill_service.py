"""The visit's bill from the appointment popup, and the procedures linked in consultation."""

from app.core import branches
from app.common.filters.errors import bad_request, not_found
from app.modules.appointments.repository import appointments_bill_repository as repo
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.appointments.service import appointments_journey_service as journey
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.billing.service import billing_service as service
from app.modules.billing.service import billing_common_service as common
from app.modules.billing.service import billing_notices_service as notices
from app.modules.procedure_catalog.service.procedure_catalog_service import gst
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as charges
from app.modules.procedure_workflow.service import procedure_workflow_reservations_service as reservations
from app.modules.procedure_workflow.service import procedure_workflow_service as sittings

TERMINAL = ("Checked Out", "Cancelled", "Not Available")


# ── The visit's bill ────────────────────────────────────────────────────────

def _engine(request):
    return request.app.state.engine


def _appointment(request, user, appointment_id: str) -> dict:
    with _engine(request).connect() as conn:
        found = mapper.find(conn, user.tenant_id, appointment_id)
        branches.assert_branch_allowed(conn, user, found["branchId"])
    return found


def _bill(request, user, appointment_id: str) -> dict | None:
    return common.by_appointment(_engine(request), user.tenant_id, appointment_id)


def _sync_visit(request, user, appointment: dict) -> None:
    """Procedures booked in the same visit are billed on its consultation."""
    group = appointment["bookingGroupId"]
    if not group:
        return
    engine = _engine(request)
    with engine.connect() as conn:
        billed_on = charges._visit_appointment(conn, user.tenant_id, group)
    if billed_on and str(billed_on) == str(appointment["id"]):
        charges._sync_visit_charges(engine, user.tenant_id, user.id, group)


def _ensure(request, user, appointment: dict) -> dict:
    engine = _engine(request)
    existed = _bill(request, user, appointment["id"])
    if not existed:
        invoicing.ensure_invoice(engine, user.tenant_id, appointment, user.id)
    invoice = _bill(request, user, appointment["id"])
    if not invoice:
        raise not_found("Consultation invoice not found")
    if not existed:
        notices.invoice_generated(engine, invoice["id"])
    _sync_visit(request, user, appointment)
    return _bill(request, user, appointment["id"])


def open_bill(request, user, appointment_id: str) -> dict:
    appointment = _appointment(request, user, appointment_id)
    return mapper.billing_summary(appointment["id"], _ensure(request, user, appointment))


def get_bill(request, user, appointment_id: str) -> dict | None:
    appointment = _appointment(request, user, appointment_id)
    if not _bill(request, user, appointment["id"]):
        return None
    _sync_visit(request, user, appointment)
    return _bill(request, user, appointment["id"])


def add_items(request, user, appointment_id: str, dto: dict) -> dict:
    appointment = _appointment(request, user, appointment_id)
    writes.assert_visit_open(request, user, appointment)
    writes.take_over_online_booking(request, user, appointment["id"])
    invoice = _ensure(request, user, appointment)
    return service.add_items(_engine(request), user, invoice["id"], dto["items"])


def remove_item(request, user, appointment_id: str, item_id: str) -> dict:
    appointment = _appointment(request, user, appointment_id)
    writes.assert_visit_open(request, user, appointment)
    writes.take_over_online_booking(request, user, appointment["id"])
    invoice = _bill(request, user, appointment["id"])
    if not invoice:
        raise not_found("This appointment has no bill yet")
    return service.remove_item(_engine(request), user, invoice["id"], item_id)


def collect(request, user, appointment_id: str, dto: dict) -> dict:
    appointment = _appointment(request, user, appointment_id)
    invoice = _ensure(request, user, appointment)
    paid = service.record_payments(_engine(request), user, None, invoice["id"],
                                   dto["payments"], dto.get("notes"))
    return mapper.billing_summary(appointment["id"], paid)


def set_state(request, user, appointment_id: str, dto: dict) -> dict:
    with _engine(request).connect() as conn:
        appointment = mapper.find(conn, user.tenant_id, appointment_id)
    writes.assert_visit_open(request, user, appointment)
    with _engine(request).connect() as conn:
        branches.assert_branch_allowed(conn, user, appointment["branchId"])
    writes.take_over_online_booking(request, user, appointment["id"])
    invoice = _ensure(request, user, appointment)
    reason = (dto.get("reason") or "").strip()
    engine = _engine(request)
    if dto["paymentState"] == "paid":
        if not dto.get("paymentMethod"):
            raise bad_request("Payment method is required when marking appointment as paid.")
        if invoice["amountDue"] > 0:
            invoice = service.record_payments(
                engine, user, None, invoice["id"],
                [{"method": dto["paymentMethod"], "amount": invoice["amountDue"]}],
                reason or "Payment recorded from appointment booking flow.")
    elif invoice["amountPaid"] > 0:
        invoice = service.request_refund(
            engine, user, None, invoice["id"], invoice["amountPaid"],
            reason or "Payment reverted to unpaid from appointment booking flow.")
    return mapper.billing_summary(appointment["id"], invoice)


# ── Procedures linked in consultation ───────────────────────────────────────

def _active(conn, table: str, tenant_id: str, row_id, label: str, extra: str = ""):
    row = repo.active_row(conn, table, tenant_id, row_id, extra)
    if not row:
        raise not_found(f"{label} not found")
    return row


def _clean(value) -> str | None:
    return (value or "").strip() or None


def _linked(conn, tenant_id: str, appointment_id: str) -> list[dict]:
    rows = repo.linked_cases(conn, tenant_id, appointment_id)
    found = []
    for row in rows:
        item = dict(row)
        for key in ("id", "tenantId", "patientId", "doctorId", "branchId", "procedureId",
                    "roomId", "procedureBookingId", "sourceAppointmentId"):
            item[key] = str(item[key]) if item[key] else None
        item["scheduledDate"] = str(item["scheduledDate"])
        item["totalCost"] = str(item["totalCost"])
        found.append(item)
    return found


def _upsert(conn, user, appointment: dict, item: dict, existing: dict) -> str:
    tenant = user.tenant_id
    procedure = _active(conn, "procedure_catalog", tenant, item["procedureId"], "Procedure")
    _active(conn, "users", tenant, item["doctorId"], "Doctor", " AND \"userType\"::text = 'TENANT'")
    _active(conn, "branches", tenant, item["branchId"], "Branch")
    room = _active(conn, "procedure_rooms", tenant, item["roomId"], "Procedure room") \
        if item.get("roomId") else None
    case_id = item.get("scheduledCaseId")
    current = existing.get(case_id.lower()) if case_id else None
    if case_id and not current:
        raise not_found("Linked procedure record not found for this consultation.")
    if current and current["status"] in TERMINAL:
        raise bad_request("Checked out, cancelled or not-available procedures cannot be edited"
                          " from consultation.")
    start = item["scheduledTime"].strip()
    if (not current or current["scheduledDate"] != item["scheduledDate"]
            or current["scheduledTime"][:5] != start[:5]):
        sittings.assert_not_past(conn, tenant, item["scheduledDate"], start[:5])

    consumables = sittings._planned_consumables(
        sittings.catalog_consumables(procedure["materialsRequired"]))
    materials = sum(line["quantity"] * line["unitCost"] for line in consumables)
    before = current or {}
    index = item.get("packageItemIndex")
    values = {
        "tenantId": tenant, "patientId": appointment["patientId"],
        "sourceAppointmentId": appointment["id"],
        "procedureBookingId": _clean(item.get("procedureBookingId"))
        or before.get("procedureBookingId"),
        "packageItemIndex": int(index) if index is not None else before.get("packageItemIndex"),
        "procedureId": str(procedure["id"]), "doctorId": item["doctorId"].lower(),
        "branchId": item["branchId"].lower(), "roomId": str(room["id"]) if room else None,
        "roomLabel": room["name"] if room else _clean(item.get("roomLabel")),
        "scheduledDate": item["scheduledDate"][:10], "scheduledTime": start,
        "status": item.get("status") or before.get("status") or "Scheduled",
        "consentStatus": _clean(item.get("consentStatus")) or "Pending",
        "anesthesiaType": item.get("anesthesiaType") or procedure["anesthesiaType"] or "None",
        "anesthesiologist": _clean(item.get("anesthesiologist")),
        "specialInstructions": _clean(item.get("specialInstructions")),
        "plannedEquipment": sittings.catalog_equipment(procedure["equipmentRequired"]),
        "plannedConsumables": consumables,
        "totalCost": charges.to_fixed(gst(procedure)[1] + materials),
    }
    if not current:
        values |= {"assignedEquipment": [], "actualConsumables": []}
        case_id = sittings._insert_case(conn, values)
    else:
        case_id = current["id"]
        merged = {**current, **values}
        # TypeORM saves the loaded relations over the changed ids.
        frozen = ["procedureId", "doctorId", "branchId"]
        if current["roomId"]:
            frozen.append("roomId")
        sittings._save_case(conn, current, merged, tuple(frozen))
        extra = {k: values[k] for k in ("procedureBookingId", "packageItemIndex")
                 if values[k] != current[k]}
        if extra:
            repo.update_case_links(conn, extra, case_id)
        values = merged
    reservations.reserve(conn, {**values, "id": case_id},
                         procedure["estimatedDurationMinutes"])
    return case_id


def upsert_procedures(request, user, appointment_id: str, dto: dict) -> list[dict]:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        appointment = mapper.find(conn, tenant, appointment_id)
    writes.assert_consultation_open(appointment)
    writes.take_over_online_booking(request, user, appointment["id"])
    with engine.begin() as conn:
        existing = {c["id"]: c for c in _linked(conn, tenant, appointment["id"])}
        touched = {_upsert(conn, user, appointment, item, existing)
                   for item in dto.get("items") or []}
        for case in existing.values():
            if case["id"] in touched or case["status"] in TERMINAL:
                continue
            repo.cancel_case(conn, case["id"])
            reservations.release_for_status(conn, {**case, "status": "Cancelled"})
        synced = _linked(conn, tenant, appointment["id"])
    for case in synced:
        with engine.connect() as conn:
            procedure = charges._procedure(conn, case["procedureId"])
        charges.sync_service_charge(engine, {
            "tenantId": tenant, "patientId": appointment["patientId"],
            "appointmentId": appointment["id"], "actorUserId": user.id,
            "sourceType": "procedure", "sourceId": case["id"],
            "sourceDisplayId": procedure["code"] if procedure else case["id"],
            "sourceLabel": "Procedure", "serviceDate": case["scheduledDate"],
            "paymentState": "pending",
            "lines": [] if case["status"] == "Cancelled" else charges.procedure_charge_lines(
                procedure["name"] if procedure else "Procedure", float(case["totalCost"] or 0),
                procedure)})
    with engine.connect() as conn:
        return journey.procedures(conn, user, appointment["id"])
