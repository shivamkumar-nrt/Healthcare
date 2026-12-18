"""Port of procedure-workflow.service.ts: procedure bookings and scheduled sittings.

TypeORM writes a foreign key from a loaded relation when there is one, so a PUT
cannot change a sitting's patient, doctor, branch, procedure or (once it has one)
room. That is copied here; see `update_case`.
"""

import json
import math
import re
from datetime import UTC, date, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, branch_filter_ids, resolve_branch_for_write
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number
from app.modules.booking.service.booking_notices_service import notice_date
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert, next_code, save
from app.modules.procedure_packages.service import procedure_packages_service as packages
from app.modules.procedure_rooms.service import procedure_rooms_slots_service as slots
from app.modules.procedure_workflow.repository import procedure_workflow_repository as repo
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as billing
from app.modules.procedure_workflow.service import procedure_workflow_reservations_service as reservations
from app.modules.procedure_workflow.entity.procedure_workflow_entity import (
    ACTIVE_APPOINTMENTS, CASE_COLUMNS as _CASE_COLUMNS, DAY as _DAY,
    DOCTOR_ROLES as _DOCTOR_ROLES, IDS as _IDS, JSON as _JSON, TRANSITIONS,
)
from app.modules.procedure_workflow.service.procedure_workflow_notices_service import notify_staff

TERMINAL = reservations.TERMINAL


# ── Small ports ─────────────────────────────────────────────────────────────

def _trimmed(value) -> str | None:
    return (value or "").strip() or None


def _number(value) -> float:
    """JavaScript's Number(), as far as stored values need it."""
    if value is None:
        return 0.0
    try:
        return float(value.strip() or 0) if isinstance(value, str) else float(value)
    except (TypeError, ValueError):
        return math.nan


def _time_parts(value: str) -> tuple[float, float]:
    parts = [_number(p) for p in value.split(":")]
    return parts[0], parts[1] if len(parts) > 1 else 0


def add_minutes(value: str, minutes) -> str:
    hours, mins = _time_parts(value)
    total = hours * 60 + mins + minutes
    if math.isnan(total):
        return "NaN:NaN"
    return f"{int(total // 60) % 24:02d}:{int(math.fmod(total, 60)):02d}"


def notice_when(day: str, time: str | None) -> str:
    """formatNoticeDate."""
    if not day:
        return ""
    shown = notice_date(day) if _DAY.match(str(day)[:10]) else str(day)
    clock = str(time)[:5] if time else ""
    return f"{shown} at {clock}" if clock else shown


def assert_not_past(conn: Connection, tenant_id: str, day: str, start: str) -> None:
    hours, mins = _time_parts(start)
    minutes = (0 if math.isnan(hours) else hours) * 60 + (0 if math.isnan(mins) else mins)
    if slots.elapsed(day, minutes, slots.clinic_now(conn, tenant_id)):
        raise bad_request(slots.PAST_BOOKING_MESSAGE)


def _one(conn: Connection, table: str, tenant_id: str, row_id, extra: str = ""):
    return repo.one(conn, table, tenant_id, row_id, extra)


# ── Reading sittings ────────────────────────────────────────────────────────

def _row(row) -> dict:
    """A joined row with string ids and dates, safe to change in memory."""
    item = dict(row)
    for key in (*_IDS, "doctorJoin", "patientJoin", "branchJoin", "procedureJoin", "roomJoin",
                "packageId", "bookingAppointmentId", "sourceId", "bookedId", "taxRateId"):
        item[key] = str(item[key]) if item[key] else None
    item["scheduledDate"] = item["scheduledDate"].isoformat()
    for key in _JSON:
        item[key] = item[key] or []
    return item


def find_case(conn: Connection, tenant_id: str, case_id: str) -> dict:
    row = repo.find_case_row(conn, tenant_id, case_id)
    if not row:
        raise not_found("Scheduled procedure not found")
    item = _row(row)
    # findOne does not load the consultant relation.
    item["consultantEmail"] = item["consultantProfile"] = None
    return item


def _full_name(item: dict, prefix: str, otherwise):
    if item[f"{prefix}Profile"]:
        return f"{item[prefix + 'First']} {item[prefix + 'Last']}".strip()
    return otherwise if item[f"{prefix}Email"] is None else item[f"{prefix}Email"]


def _lines(items: list, keys: tuple, optional: tuple) -> list:
    out = []
    for entry in items:
        line = {k: entry.get(k) for k in keys if k in entry}
        for key in optional:  # `?? undefined`: an empty one is left out
            if entry.get(key) is not None:
                line[key] = entry[key]
        out.append(line)
    return out


def _own_consultation(item: dict) -> str | None:
    for prefix in ("source", "booked"):
        if item[f"{prefix}Id"] and billing.is_consultation(item[f"{prefix}Type"],
                                                           item[f"{prefix}Status"]):
            return item[f"{prefix}Id"]
    return None


def _own_billing(item: dict) -> str | None:
    return item["sourceAppointmentId"] or item["bookingAppointmentId"]


def response(item: dict, group_consultation: str | None = None) -> dict:
    """toScheduledCaseResponse."""
    services = [s for s in item["additionalServices"] if s and (s.get("name") or "").strip()]
    minutes = item["durationMinutes"]
    return {
        "id": item["id"], "patientId": item["patientId"],
        "procedureBookingId": item["procedureBookingId"],
        "billingAppointmentId": _own_billing(item) or group_consultation,
        "consultationAppointmentId": _own_consultation(item) or group_consultation,
        "bookingType": item["bookingType"], "packageId": item["packageId"],
        "packageName": item["packageName"], "patientPackageId": item["patientPackageId"],
        "packageBilling": None, "ownBill": None,
        "packageItemIndex": item["packageItemIndex"],
        "patientName": item["patientName"] or "", "patientNumber": item["patientNumber"] or "",
        "patientPhone": item["patientPhone"],
        "doctorId": item["doctorId"], "doctorName": _full_name(item, "doctor", ""),
        "consultantId": item["consultantId"],
        "consultantName": _full_name(item, "consultant", None) if item["consultantId"] else None,
        "isAestheticConsultation": item["systemKey"] == "aesthetic-consultation",
        "branchId": item["branchId"], "branchName": item["branchName"] or "",
        "procedureId": item["procedureId"], "procedureCode": item["procedureCode"] or "",
        "procedureName": item["procedureName"] or "",
        "procedureCategory": item["procedureCategory"] or "",
        "estimatedDurationMinutes": minutes if minutes is not None
        else item["catalogMinutes"] or 0,
        "departmentName": item["departmentName"] or "",
        "roomId": item["roomId"] or item["roomJoin"],
        "roomLabel": item["roomName"] if item["roomName"] is not None else item["roomLabel"],
        "scheduledDate": item["scheduledDate"], "scheduledTime": item["scheduledTime"],
        "status": item["status"], "consentStatus": item["consentStatus"],
        "anesthesiaType": item["anesthesiaType"], "anesthesiologist": item["anesthesiologist"],
        "specialInstructions": item["specialInstructions"],
        "plannedEquipment": _lines(item["plannedEquipment"], ("label", "quantity"),
                                   ("equipmentId", "notes")),
        "assignedEquipment": [
            {"equipmentId": e.get("equipmentId"), "code": e.get("code"), "name": e.get("name"),
             "assignedAt": e.get("assignedAt"), "releasedAt": e.get("releasedAt")}
            for e in item["assignedEquipment"]],
        "plannedConsumables": _lines(
            item["plannedConsumables"], ("name", "category", "quantity", "unit", "unitCost"),
            ("consumableId", "notes")),
        "actualConsumables": _lines(
            item["actualConsumables"],
            ("name", "category", "plannedQty", "actualQty", "unit", "unitCost", "status"),
            ("consumableId", "notes")),
        "procedureNotes": item["procedureNotes"], "complications": item["complications"],
        "outcome": item["outcome"], "postOpNotes": item["postOpNotes"],
        "actualDurationMinutes": item["actualDurationMinutes"],
        "totalCost": plain_number(item["totalCost"]),
        "procedureBaseCost": plain_number(item["baseCost"] or 0),
        "procedureCalendarColor": item["calendarColor"],
        "additionalServices": [
            {"name": s["name"].strip(), "procedureCatalogId": s.get("procedureCatalogId"),
             "quantity": plain_number(billing.amount_of(s.get("quantity", 1)) or 1),
             "amount": plain_number(billing.amount_of(s.get("amount")))}
            for s in services],
        "createdAt": iso_utc(item["createdAt"]), "updatedAt": iso_utc(item["updatedAt"]),
    }


def responses(conn: Connection, tenant_id: str, items: list) -> list:
    """toScheduledCaseResponses: adds the visit, the package balance and the own bill."""
    groups = list(dict.fromkeys(
        i["bookingGroupId"] for i in items
        if (not _own_consultation(i) or not _own_billing(i)) and i["bookingGroupId"]))
    by_group: dict = {}
    if groups:
        siblings = repo.sibling_appointments(conn, tenant_id, groups)
        for sibling in siblings:
            key = str(sibling[1])
            if key not in by_group and billing.is_consultation(sibling[2], sibling[3]):
                by_group[key] = str(sibling[0])
    balances = billing.package_billing_summaries(
        conn, tenant_id, [i["patientPackageId"] for i in items])
    bills = billing.own_procedure_invoices(
        conn, tenant_id, [i["id"] for i in items if not i["procedureBookingId"]])
    out = []
    for item in items:
        data = response(item, by_group.get(item["bookingGroupId"]))
        balance = balances.get(item["patientPackageId"]) if item["patientPackageId"] else None
        data["packageBilling"] = balance
        if data["packageName"] is None and balance:
            data["packageName"] = balance["packageName"]
        data["ownBill"] = bills.get(item["id"])
        out.append(data)
    return out


def _hydrated(conn: Connection, tenant_id: str, case_id: str) -> tuple[dict, dict]:
    item = find_case(conn, tenant_id, case_id)
    return item, responses(conn, tenant_id, [item])[0]


def get_case(engine: Engine, tenant_id: str, case_id: str) -> dict:
    with engine.connect() as conn:
        return _hydrated(conn, tenant_id, case_id)[1]


def _page(conn, tenant_id: str, query: dict, where: list, params: dict):
    rows, meta, links = repo.paginate_cases(conn, tenant_id, query, where, params)
    items = [_row(r) for r in rows]
    for item in items:
        # Paginate's own join of `procedure` replaces the one carrying the department.
        item["departmentName"] = None
    return responses(conn, tenant_id, items), meta, links


def list_cases(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        return _page(conn, user.tenant_id, query, [], {})


def list_log(engine: Engine, request: Request, user: User, query: dict):
    """Finished sittings of the selected branch, searched across every name shown."""
    where = ["c.status IN ('Cancelled', 'Not Available', 'Checked Out')"]
    params: dict = {}
    with engine.connect() as conn:
        branches = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
        if branches == []:
            where.append("1 = 0")
        elif branches is not None:
            where.append('c."branchId" = ANY(CAST(:branches AS uuid[]))')
            params["branches"] = branches
        search = (query["search"] or "").strip()
        if search:
            params["log_search"] = "%" + re.sub(r"([\\%_])", r"\\\1", search) + "%"
            names = ("p.name", "p.code", 'pt."fullName"', 'pt."patientNumber"',
                     "concat_ws(' ', dp.\"firstName\", dp.\"lastName\")",
                     "concat_ws(' ', cp.\"firstName\", cp.\"lastName\")", 'c."roomLabel"', "b.name")
            record = (
                "EXISTS (SELECT 1 FROM procedure_records log_record JOIN user_profiles log_person"
                ' ON log_person."userId"::text IN (log_record."treatingDoctorId"::text,'
                ' log_record."performedByStaffId"::text,'
                " log_record.\"procedureDetails\"->>'treatingDoctor',"
                " log_record.\"procedureDetails\"->>'performedBy') WHERE"
                ' log_record."procedureScheduledCaseId" = c.id AND log_record."deletedAt" IS NULL'
                " AND concat_ws(' ', log_person.\"firstName\", log_person.\"lastName\")"
                " ILIKE :log_search)")
            where.append("(" + " OR ".join(
                [*(f"{n} ILIKE :log_search" for n in names), record]) + ")")
        return _page(conn, user.tenant_id, {**query, "search": None}, where, params)


# ── Lookups ─────────────────────────────────────────────────────────────────

def _procedure(conn: Connection, tenant_id: str, procedure_id, active: bool = False):
    row = _one(conn, "procedure_catalog", tenant_id, procedure_id,
               ' AND "isActive" = true' if active else "")
    if not row:
        raise not_found("Procedure not found")
    return row


def _patient(conn: Connection, tenant_id: str, patient_id) -> None:
    if not repo.patient_linked(conn, tenant_id, patient_id):
        raise bad_request("Selected patient does not belong to the authenticated tenant.")


def _doctor(conn: Connection, tenant_id: str, doctor_id) -> None:
    if not repo.tenant_doctor_exists(conn, tenant_id, doctor_id):
        raise bad_request("Selected doctor does not belong to the authenticated tenant.")


def _doctor_at_branch(conn: Connection, tenant_id: str, doctor_id, branch_id) -> None:
    doctor = repo.doctor_role_and_branch(conn, tenant_id, doctor_id)
    if not doctor:
        raise not_found("Doctor not found")
    role = (doctor[0] or "").strip().lower()
    if "doctor" not in role and role not in _DOCTOR_ROLES:
        return
    if str(doctor[1]) == branch_id or repo.branch_assigned(conn, tenant_id, doctor_id, branch_id):
        return
    raise forbidden("Doctor is not assigned to this branch")


def _room(conn: Connection, tenant_id: str, room_id, branch_id=None):
    room = _one(conn, "procedure_rooms", tenant_id, room_id)
    if not room:
        raise bad_request("Selected room was not found.")
    if not room["isActive"]:
        raise bad_request(f"{room['name']} is inactive and cannot be assigned.")
    if room["branchId"] and branch_id and str(room["branchId"]) != str(branch_id).lower():
        raise bad_request(
            f"{room['name']} belongs to another branch. Pick a room in this branch.")
    return room


def _equipment(conn: Connection, tenant_id: str, equipment_id):
    equipment = _one(conn, "procedure_equipment_assets", tenant_id, equipment_id)
    if not equipment:
        raise bad_request("Selected equipment was not found.")
    name = equipment["name"]
    if not equipment["isActive"] or equipment["status"] == "Retired":
        raise bad_request(f"{name} is not available for assignment.")
    if equipment["status"] == "Under Maintenance":
        raise bad_request(f"{name} is under maintenance and cannot be assigned.")
    return equipment


# ── Lines and cost ──────────────────────────────────────────────────────────

def _text_or_none(value):
    return value.strip() if isinstance(value, str) else None


def catalog_equipment(lines) -> list:
    out = []
    for entry in lines if isinstance(lines, list) else []:
        if isinstance(entry, str):
            if entry.strip():
                out.append({"label": entry.strip(), "quantity": 1, "notes": None})
        elif isinstance(entry, dict):
            label = entry.get("label") if isinstance(entry.get("label"), str) else entry.get("name")
            label = _text_or_none(label)
            if label:
                quantity = entry.get("quantity")
                out.append({
                    "equipmentId": entry["equipmentId"]
                    if isinstance(entry.get("equipmentId"), str) else None,
                    "label": label,
                    "quantity": plain_number(1 if quantity is None else quantity),
                    "notes": _text_or_none(entry.get("notes"))})
    return out


def catalog_consumables(lines) -> list:
    out = []
    for entry in lines if isinstance(lines, list) else []:
        name = _text_or_none(entry.get("name")) if isinstance(entry, dict) else None
        if not name:
            continue
        out.append({
            "consumableId": entry["consumableId"]
            if isinstance(entry.get("consumableId"), str) else None,
            "name": name,
            "category": entry["category"]
            if isinstance(entry.get("category"), str) else "Consumable",
            "quantity": plain_number(_number(entry.get("quantity"))),
            "unit": entry["unit"] if isinstance(entry.get("unit"), str) else "pcs",
            "unitCost": plain_number(_number(entry.get("unitCost"))),
            "notes": _text_or_none(entry.get("notes"))})
    return out


def _planned_equipment(lines: list) -> list:
    return [{"equipmentId": line.get("equipmentId"), "label": line["label"].strip(),
             "quantity": plain_number(line["quantity"]), "notes": _trimmed(line.get("notes"))}
            for line in lines if line["label"].strip()]


def _planned_consumables(lines: list) -> list:
    return [{"consumableId": line.get("consumableId"), "name": line["name"].strip(),
             "category": line["category"], "quantity": plain_number(line["quantity"]),
             "unit": line["unit"], "unitCost": plain_number(line["unitCost"]),
             "notes": _trimmed(line.get("notes"))}
            for line in lines if line["name"].strip()]


def _actual_consumables(lines: list) -> list:
    return [{"consumableId": line.get("consumableId"), "name": line["name"].strip(),
             "category": line["category"], "plannedQty": plain_number(line["plannedQty"]),
             "actualQty": plain_number(line["actualQty"]), "unit": line["unit"],
             "unitCost": plain_number(line["unitCost"]),
             "totalCost": plain_number(line["actualQty"] * line["unitCost"]),
             "status": line["status"], "notes": _trimmed(line.get("notes"))}
            for line in lines if line["name"].strip()]


def cost(procedure, lines: list) -> float:
    """The procedure with its tax plus the materials."""
    materials = 0.0
    for line in lines:
        total = line.get("totalCost")
        if isinstance(total, (int, float)):
            materials += total
            continue
        quantity = next((line[k] for k in ("actualQty", "quantity", "plannedQty")
                         if isinstance(line.get(k), (int, float))), 0)
        materials += quantity * _number(line.get("unitCost"))
    price = billing.procedure_total(procedure) if procedure else 0.0
    return billing.to_fixed(price + materials)


# ── Writing ─────────────────────────────────────────────────────────────────

def _save_case(conn: Connection, before: dict, item: dict, frozen: tuple = ()) -> None:
    """TypeORM save: changed columns only; `frozen` ones keep what is stored."""
    changed = {}
    for key in _CASE_COLUMNS:
        if key in frozen:
            continue
        old, new = before[key], item[key]
        if key == "scheduledDate":
            new = str(new)
        # A recomputed numeric is a number against a stored string: always written.
        if old != new or (key == "totalCost" and type(old) is not type(new)):
            changed[key] = json.dumps(item[key]) if key in _JSON else item[key]
    if not changed:
        return
    repo.update_case_columns(conn, changed, item["id"])


def _insert_case(conn: Connection, values: dict) -> str:
    return insert(conn, "procedure_scheduled_cases",
                  {k: json.dumps(v) if k in _JSON else v for k, v in values.items()})


def _new_case(conn: Connection, values: dict, procedure) -> None:
    """Inserts a sitting and holds its resources."""
    case_id = _insert_case(conn, values)
    reservations.reserve(conn, {**values, "id": case_id},
                         procedure["estimatedDurationMinutes"])
    return case_id


def _fresh(conn: Connection, tenant_id: str, patient_id, doctor_id, branch_id, procedure) -> dict:
    return {
        "tenantId": tenant_id, "patientId": patient_id, "doctorId": doctor_id,
        "branchId": branch_id, "procedureId": str(procedure["id"]), "assignedEquipment": [],
        "actualConsumables": [],
    }


def _log(conn, request, user, action, case_id, old, new) -> None:
    log_activity(conn, request, user, action, "procedure_scheduled_case", case_id, old, new)


def _describe(sitting: dict) -> str:
    room = f", {sitting['roomLabel']}" if sitting["roomLabel"] else ""
    return (f"{sitting['procedureName'] or 'Procedure'} for"
            f" {sitting['patientName'] or 'a patient'} on"
            f" {notice_when(sitting['scheduledDate'], sitting['scheduledTime'])}{room}")


def _tell(engine: Engine, user: User, sitting: dict, users: list, title: str, message: str,
          event: str = "staff_procedure_assigned", kind: str = "info") -> None:
    notify_staff(
        engine, tenant_id=user.tenant_id, actor_id=user.id, event=event, user_ids=users,
        title=title, message=message, entity_type="procedure_scheduled_case",
        entity_id=sitting["id"], action_label="Open sitting",
        action_url=f"/procedures/scheduled/{sitting['id']}", kind=kind)


def _tell_changed(engine: Engine, user: User, before: dict, after: dict) -> None:
    if before["doctorId"] != after["doctorId"]:
        _tell(engine, user, after, [after["doctorId"]], "Procedure sitting assigned to you",
              f"{_describe(after)}. It was with {before['doctorName'] or 'another clinician'}.")
        notify_staff(
            engine, tenant_id=user.tenant_id, actor_id=user.id, event="staff_procedure_assigned",
            user_ids=[before["doctorId"]], title="Procedure sitting reassigned",
            message=f"{_describe(after)} now goes to"
                    f" {after['doctorName'] or 'another clinician'}.",
            entity_type="procedure_scheduled_case_reassigned", entity_id=after["id"],
            action_label="Open calendar", action_url="/procedures/schedule", kind="warning")
        return
    same_slot = (before["scheduledDate"] == after["scheduledDate"]
                 and (before["scheduledTime"] or "")[:5] == (after["scheduledTime"] or "")[:5])
    if same_slot and (before["roomLabel"] or "") == (after["roomLabel"] or ""):
        return
    room = f", {before['roomLabel']}" if before["roomLabel"] else ""
    _tell(engine, user, after, [after["doctorId"]], "Procedure sitting rescheduled",
          f"{_describe(after)} (was"
          f" {notice_when(before['scheduledDate'], before['scheduledTime'])}{room}).",
          kind="warning")


def _tell_status(engine: Engine, user: User, sitting: dict) -> None:
    status, doctor = sitting["status"], [sitting["doctorId"]]
    if status == "Pre-Op":
        room = f", {sitting['roomLabel']}" if sitting["roomLabel"] else ""
        _tell(engine, user, sitting, doctor, "Patient ready for procedure",
              f"{sitting['patientName'] or 'Your patient'} has arrived and is being readied for"
              f" {sitting['procedureName'] or 'the procedure'}"
              f" ({notice_when(sitting['scheduledDate'], sitting['scheduledTime'])}{room}).",
              event="staff_patient_arrived")
    elif status in ("Cancelled", "Not Available"):
        cancelled = status == "Cancelled"
        _tell(engine, user, sitting, doctor,
              "Procedure sitting cancelled" if cancelled else "Patient did not turn up",
              f"{_describe(sitting)} was cancelled." if cancelled
              else f"{_describe(sitting)} was marked Not Available; the slot is free.",
              kind="warning")
    elif status == "Checked Out":
        bill = sitting["ownBill"]
        by = f" by {sitting['doctorName']}" if sitting["doctorName"] else ""
        note = f" Bill {bill['invoiceNumber']} is {bill['status']}." if bill else ""
        notify_staff(
            engine, tenant_id=user.tenant_id, actor_id=user.id,
            event="staff_consultation_completed",
            permission_slugs=["tenant:finance.billing:payment"], branch_id=sitting["branchId"],
            title="Procedure done - ready to bill",
            message=f"{_describe(sitting)} is checked out{by}.{note}",
            entity_type="procedure_scheduled_case_checked_out", entity_id=sitting["id"],
            action_label="Open bill" if bill else "Open invoices",
            action_url=f"/billing/invoices/{bill['invoiceId']}" if bill else "/billing/invoices",
            kind="success")


def _sync_invoice(engine: Engine, user: User, case_id: str) -> None:
    """syncScheduledCaseInvoice."""
    with engine.connect() as conn:
        item = find_case(conn, user.tenant_id, case_id)
        procedure = repo.catalog_procedure(conn, item["procedureId"])
    if not item["procedureBookingId"]:
        billing.sync_sitting_bill(engine, user.tenant_id, user.id, case_id)
        return
    billing.sync_service_charge(engine, {
        "tenantId": user.tenant_id, "patientId": item["patientId"],
        "appointmentId": item["sourceAppointmentId"], "branchId": item["branchId"],
        "actorUserId": user.id, "sourceType": "procedure", "sourceId": item["id"],
        "sourceDisplayId": procedure["code"] if procedure else item["id"],
        "sourceLabel": "Procedure", "serviceDate": item["scheduledDate"],
        "paymentState": "pending", "paymentMethod": None,
        "lines": billing.procedure_charge_lines(
            procedure["name"] if procedure else "Procedure", float(item["totalCost"] or 0),
            procedure, 1)})


def create_case(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        procedure = _procedure(conn, tenant, dto["procedureId"])
        _patient(conn, tenant, dto["patientId"])
        _doctor(conn, tenant, dto["doctorId"])
        resolve_branch_for_write(conn, user, dto["branchId"])
        room = (_room(conn, tenant, dto["roomId"], dto["branchId"])
                if dto.get("roomId") else None)
        consumables = (_planned_consumables(dto["plannedConsumables"])
                       if dto.get("plannedConsumables")
                       else catalog_consumables(procedure["materialsRequired"]))
        assert_not_past(conn, tenant, dto["scheduledDate"], dto["scheduledTime"].strip())
        status = dto.get("status")
        anesthesia = dto.get("anesthesiaType")
        values = {
            **_fresh(conn, tenant, dto["patientId"], dto["doctorId"], dto["branchId"], procedure),
            "roomId": str(room["id"]) if room else None,
            "roomLabel": room["name"] if room else _trimmed(dto.get("roomLabel")),
            "scheduledDate": dto["scheduledDate"],
            "scheduledTime": dto["scheduledTime"].strip(),
            "status": status if status is not None else "Scheduled",
            "consentStatus": _trimmed(dto.get("consentStatus")) or "Pending",
            "anesthesiaType": anesthesia if anesthesia is not None
            else procedure["anesthesiaType"],
            "anesthesiologist": _trimmed(dto.get("anesthesiologist")),
            "specialInstructions": _trimmed(dto.get("specialInstructions")),
            "plannedEquipment": _planned_equipment(dto["plannedEquipment"])
            if dto.get("plannedEquipment")
            else catalog_equipment(procedure["equipmentRequired"]),
            "plannedConsumables": consumables,
            "totalCost": cost(procedure, consumables),
        }
        case_id = _new_case(conn, values, procedure)
        item, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "CREATE", case_id, None, response(item))
    _sync_invoice(engine, user, case_id)
    _tell(engine, user, data, [data["doctorId"]], "Procedure sitting booked for you",
          f"{_describe(data)}.")
    return data


def _service_lines(conn: Connection, tenant_id: str, lines) -> list:
    """resolveVisitServiceLines, as the sitting stores them."""
    out = []
    for line in lines or []:
        line = line if isinstance(line, dict) else {}
        name = (line.get("name") or "").strip()
        price, catalog_id = line.get("unitPrice"), line.get("procedureCatalogId")
        linked = None
        if catalog_id:
            entry = _one(conn, "procedure_catalog", tenant_id, catalog_id)
            if not entry:
                raise not_found("Selected service was not found.")
            if not entry["isActive"]:
                raise bad_request("Selected service is no longer offered and cannot be added.")
            linked, name = str(entry["id"]), entry["name"]
            price = float(entry["baseCost"] or 0) if price is None else price
        if not name:
            raise bad_request("A service name is required.")
        price = 0 if price is None else price
        quantity = line.get("quantity")
        quantity = 1 if quantity is None else int(quantity)
        out.append({"procedureCatalogId": linked, "name": name, "quantity": quantity,
                    "unitPrice": plain_number(billing.to_fixed(price)),
                    "amount": plain_number(billing.to_fixed(price * quantity))})
    return out


def _moved(item: dict, dto: dict) -> bool:
    return (dto["scheduledDate"] != item["scheduledDate"]
            or dto["scheduledTime"].strip()[:5] != (item["scheduledTime"] or "")[:5])


def _assert_people_free(engine: Engine, tenant_id: str, item: dict, minutes) -> None:
    consultant = item["consultantId"]
    slots.assert_staff_slot_bookable(
        engine, tenant_id, staff_id=consultant or item["doctorId"],
        role="consultant" if consultant else "therapist",
        therapist_id=item["doctorId"] if consultant and item["doctorId"] != consultant else None,
        branch_id=item["branchId"], day=item["scheduledDate"], start_time=item["scheduledTime"],
        duration_minutes=minutes, exclude_case_id=item["id"])


def _minutes(item: dict, procedure):
    if item["durationMinutes"] is not None:
        return item["durationMinutes"]
    return procedure["estimatedDurationMinutes"] or 0


def update_case(request: Request, user: User, case_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        item = find_case(conn, tenant, case_id)
        before = dict(item)
        old = response(item)
        _patient(conn, tenant, dto["patientId"])
        _doctor(conn, tenant, dto["doctorId"])
        resolve_branch_for_write(conn, user, dto["branchId"])
        procedure = _procedure(conn, tenant, dto["procedureId"])
        room = (_room(conn, tenant, dto["roomId"], dto["branchId"])
                if dto.get("roomId") else None)
        if "additionalServices" in dto:
            if item["status"] != "Scheduled":
                raise bad_request("Services can be changed only while the procedure is Scheduled.")
            item["additionalServices"] = _service_lines(conn, tenant, dto["additionalServices"])
        for key in ("patientId", "doctorId", "branchId", "procedureId"):
            item[key] = dto[key]
        item["roomId"] = str(room["id"]) if room else None
        item["roomLabel"] = room["name"] if room else _trimmed(dto.get("roomLabel"))
        start = dto["scheduledTime"].strip()
        if _moved(item, dto):
            assert_not_past(conn, tenant, dto["scheduledDate"], start)
        changed = dto["doctorId"] != old["doctorId"] or _moved(item, dto)
        item["scheduledDate"], item["scheduledTime"] = dto["scheduledDate"], start
        if changed:
            _assert_people_free(engine, tenant, item, _minutes(item, procedure))
        for key in ("status", "anesthesiaType"):
            if dto.get(key) is not None:
                item[key] = dto[key]
        item["consentStatus"] = _trimmed(dto.get("consentStatus")) or item["consentStatus"]
        item["anesthesiologist"] = _trimmed(dto.get("anesthesiologist"))
        item["specialInstructions"] = _trimmed(dto.get("specialInstructions"))
        if dto.get("plannedEquipment") is not None:
            item["plannedEquipment"] = _planned_equipment(dto["plannedEquipment"])
        if dto.get("plannedConsumables") is not None:
            item["plannedConsumables"] = _planned_consumables(dto["plannedConsumables"])
        if item["packageItemIndex"] is None:
            item["totalCost"] = cost(
                procedure, item["actualConsumables"] or item["plannedConsumables"])
        # The loaded relation wins over the changed id.
        frozen = tuple(key for key, join in (
            ("patientId", "patientJoin"), ("doctorId", "doctorJoin"), ("branchId", "branchJoin"),
            ("procedureId", "procedureJoin"), ("roomId", "roomJoin")) if before[join])
        _save_case(conn, before, item, frozen)
        if not before["roomJoin"]:
            # A loaded empty relation also blanks the id the holds are then made from.
            item["roomId"] = None
        reservations.reserve(conn, item, procedure["estimatedDurationMinutes"])
        hydrated, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "UPDATE", case_id, old, response(hydrated))
    _sync_invoice(engine, user, case_id)
    _tell_changed(engine, user, old, data)
    return data


def reschedule_case(request: Request, user: User, case_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        item = find_case(conn, tenant, case_id)
        before = dict(item)
        old = response(item)
        if item["status"] in TERMINAL:
            raise bad_request(f"A {item['status'].lower()} procedure cannot be moved.")
        procedure = _procedure(conn, tenant, item["procedureId"])
        if "roomId" in dto:
            room = _room(conn, tenant, dto["roomId"]) if dto["roomId"] else None
            item["roomId"] = str(room["id"]) if room else None
            item["roomLabel"] = room["name"] if room else _trimmed(dto.get("roomLabel"))
        elif "roomLabel" in dto:
            item["roomLabel"] = dto["roomLabel"].strip() or None
        start = dto["scheduledTime"].strip()
        moved = _moved(item, dto)
        if moved:
            assert_not_past(conn, tenant, dto["scheduledDate"], start)
        item["scheduledDate"], item["scheduledTime"] = dto["scheduledDate"], start
        if moved:
            _assert_people_free(engine, tenant, item, _minutes(item, procedure))
        _save_case(conn, before, item)
        reservations.reserve(conn, item, procedure["estimatedDurationMinutes"])
        hydrated, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "UPDATE", case_id, old, response(hydrated))
    _tell_changed(engine, user, old, data)
    return data


def _sync_equipment(conn: Connection, item: dict) -> None:
    assets = [_equipment(conn, item["tenantId"], e["equipmentId"])
              for e in item["assignedEquipment"]]
    status = "In Use" if item["status"] == "Engaged" else "Available"
    for asset in assets:
        save(conn, "procedure_equipment_assets", asset, {"status": status})


def update_status(request: Request, user: User, case_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        item = find_case(conn, tenant, case_id)
        before = dict(item)
        old = response(item)
        current, wanted = item["status"], dto["status"]
        if current in TERMINAL:
            raise bad_request(f"A {current.lower()} procedure cannot be changed.")
        if wanted != current and wanted not in TRANSITIONS[current]:
            raise bad_request(f"A procedure cannot move from {current} to {wanted}.")
        if wanted == "Engaged" and item["consentStatus"] not in ("Signed", "Waived"):
            raise bad_request("Procedure cannot be started until consent is signed or waived.")
        item["status"] = wanted
        if dto.get("consentStatus"):
            item["consentStatus"] = dto["consentStatus"]
        _save_case(conn, before, item)
        _sync_equipment(conn, item)
        reservations.release_for_status(conn, item)
        hydrated, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "STATUS_CHANGE", case_id, old, response(hydrated))
    _tell_status(engine, user, data)
    try:
        billing.sync_sitting_bill(engine, tenant, user.id, case_id)
    except Exception:  # noqa: BLE001 - as NestJS, the status change stands either way
        pass
    return data


def mark_checked_out(conn: Connection, tenant_id: str, case_id: str) -> bool:
    """For a signed-off procedure record, inside the caller's transaction."""
    row = repo.case_row(conn, tenant_id, case_id)
    if not row or row["status"] in TERMINAL:
        return False
    item = dict(row)
    for key in _IDS:
        item[key] = str(item[key]) if item[key] else None
    item["assignedEquipment"] = item["assignedEquipment"] or []
    item["status"] = "Checked Out"
    repo.set_checked_out(conn, case_id)
    _sync_equipment(conn, item)
    reservations.release_for_status(conn, item)
    return True


def notify_checked_out(engine: Engine, user: User, case_id: str) -> None:
    """Tells the front desk, after the record's transaction. Never throws."""
    try:
        _tell_status(engine, user, get_case(engine, user.tenant_id, case_id))
    except Exception:  # noqa: BLE001 - the notice is not the work
        pass


def update_equipment(request: Request, user: User, case_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        item = find_case(conn, tenant, case_id)
        before = dict(item)
        old = response(item)
        ids = dto["equipmentIds"]
        assets = [_equipment(conn, tenant, i) for i in ids]
        now = iso_utc(datetime.now(UTC))
        released = [e["equipmentId"] for e in item["assignedEquipment"]
                    if e["equipmentId"] not in ids]
        assigned = []
        for asset in assets:
            existing = next((e for e in item["assignedEquipment"]
                             if e["equipmentId"] == str(asset["id"])), None)
            assigned.append({
                "equipmentId": str(asset["id"]), "code": asset["code"], "name": asset["name"],
                "assignedAt": (existing or {}).get("assignedAt") or now, "releasedAt": None})
        item["assignedEquipment"] = assigned
        _save_case(conn, before, item)
        if item["status"] == "Engaged":
            for asset in assets:
                save(conn, "procedure_equipment_assets", asset, {"status": "In Use"})
        for asset in [_equipment(conn, tenant, i) for i in released]:
            if asset["status"] == "In Use":
                save(conn, "procedure_equipment_assets", asset, {"status": "Available"})
        hydrated, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "UPDATE", case_id, old, response(hydrated))
    return data


def consumable_status(stock: float, minimum, expiry) -> str:
    if expiry:
        midnight = datetime.combine(expiry, datetime.min.time())
        days = math.floor((midnight - datetime.now()).total_seconds() / 86_400)
        if days <= 0:
            return "Expired"
        if days <= 90:
            return "Near Expiry"
    if stock <= 0:
        return "Out of Stock"
    return "Low Stock" if stock <= minimum else "In Stock"


def _apply_usage(conn: Connection, user: User, item: dict, lines: list) -> None:
    """Moves stock by the difference from what was recorded before."""
    previous = {e["consumableId"]: e for e in item["actualConsumables"] if e.get("consumableId")}
    for line in lines:
        key = line["consumableId"]
        if not key:
            continue
        consumable = _one(conn, "procedure_consumables", user.tenant_id, key)
        if not consumable:
            raise bad_request(f'Consumable "{line["name"]}" is no longer available.')

        def impact(usage):
            if consumable["usageType"] == "Reusable":
                return usage["actualQty"] if usage["status"] == "Wasted" else 0
            return usage["actualQty"]

        delta = impact(line) - (impact(previous[key]) if key in previous else 0)
        if delta == 0:
            continue
        stock = consumable["stockQty"]
        after = stock - delta
        if after < 0:
            raise bad_request(
                f'Saving usage for "{consumable["name"]}" would drive stock below zero.')
        if after != int(after):  # stock is an integer column
            raise ValueError("fractional stock")
        after, quantity = int(after), int(abs(delta))
        values = {"stockQty": after,
                  "status": consumable_status(after, consumable["minStockLevel"],
                                              consumable["expiryDate"])}
        if delta < 0:
            values["lastRestocked"] = datetime.now()
        save(conn, "procedure_consumables", consumable, values)
        insert(conn, "procedure_consumable_stock_transactions", {
            "tenantId": user.tenant_id, "consumableId": str(consumable["id"]),
            "type": "Procedure Consumption" if delta > 0 else "Returned",
            "quantity": quantity, "previousStock": stock, "newStock": after,
            "unitPrice": line["unitCost"], "referenceType": "Procedure",
            "referenceId": item["id"], "referenceCode": item["procedureId"],
            "reason": "Procedure case usage update", "notes": line["notes"],
            "createdBy": user.id, "code": next_code(conn, user.tenant_id, "PSTK"),
            "amount": quantity * line["unitCost"], "transactionDate": datetime.now()})


def save_usage(request: Request, user: User, case_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        item = find_case(conn, tenant, case_id)
        before = dict(item)
        old = response(item)
        lines = _actual_consumables(dto["actualConsumables"])
        _apply_usage(conn, user, item, lines)
        item["actualConsumables"] = lines
        item["actualDurationMinutes"] = (
            None if dto.get("actualDurationMinutes") is None
            else int(dto["actualDurationMinutes"]))
        for key in ("procedureNotes", "complications", "outcome", "postOpNotes"):
            item[key] = _trimmed(dto.get(key))
        if item["packageItemIndex"] is None:
            item["totalCost"] = cost(item if item["procedureJoin"] else None, lines)
        _save_case(conn, before, item)
        reservations.release_consumables(
            conn, item, {line["consumableId"] for line in lines if line["consumableId"]})
        hydrated, data = _hydrated(conn, tenant, case_id)
        _log(conn, request, user, "UPDATE", case_id, old, response(hydrated))
    _sync_invoice(engine, user, case_id)
    return data


# ── Procedure bookings ──────────────────────────────────────────────────────

def _booking_response(conn: Connection, tenant_id: str, booking_id: str) -> tuple[dict, dict]:
    row = repo.booking_row(conn, tenant_id, booking_id)
    if not row:
        raise not_found("Procedure booking not found")
    sittings = []
    for case in repo.booking_cases(conn, tenant_id, booking_id):
        item = _row(case)
        # This find loads neither appointment nor the consultant.
        item["sourceId"] = item["bookedId"] = None
        item["consultantEmail"] = item["consultantProfile"] = None
        sittings.append(response(item))
    snapshot = row["sourceSnapshot"] or {}
    name = snapshot.get("name")
    if not (isinstance(name, str) and name.strip()):
        name = next((n for n in (row["procedureName"], row["packageName"]) if n is not None),
                    "Procedure booking")
    total = float(row["totalCost"] or 0)
    fee = float(snapshot.get("consultationFee") or 0)
    subtotal = snapshot.get("procedureSubtotal")
    subtotal = max(0.0, total - fee) if subtotal is None else float(subtotal)
    data = {
        "id": str(row["id"]), "appointmentId": str(row["appointmentId"]),
        "patientId": str(row["patientId"]), "patientName": row["patientName"] or "",
        "doctorId": str(row["doctorId"]), "doctorName": _full_name(row, "doctor", ""),
        "branchId": str(row["branchId"]), "branchName": row["branchName"] or "",
        "bookingType": row["bookingType"],
        "procedureId": str(row["procedureId"]) if row["procedureId"] else None,
        "packageId": str(row["packageId"]) if row["packageId"] else None,
        "packageName": row["packageName"], "displayName": name,
        "scheduledDate": row["scheduledDate"].isoformat(), "scheduledTime": row["scheduledTime"],
        "procedureSubtotal": plain_number(subtotal), "consultationFee": plain_number(fee),
        "totalCost": plain_number(total), "scheduledCases": sittings,
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }
    return dict(row), data


def get_booking(engine: Engine, tenant_id: str, booking_id: str) -> dict:
    with engine.connect() as conn:
        return _booking_response(conn, tenant_id, booking_id)[1]


def _catalog_entry(procedure, total, count: int) -> dict:
    return {
        "procedureId": str(procedure["id"]), "procedureCode": procedure["code"],
        "procedureName": procedure["name"],
        "estimatedDurationMinutes": procedure["estimatedDurationMinutes"],
        "baseCost": plain_number(procedure["baseCost"]),
        "gstPercent": plain_number(procedure["gstPercent"] or 0), "totalCost": plain_number(total),
        "count": count,
    }


def _department_name(conn: Connection, department_id) -> str | None:
    if not department_id:
        return None
    return repo.department_name(conn, department_id)


def _booking_source(conn: Connection, tenant_id: str, dto: dict) -> dict:
    """What is being booked: its sittings, price and frozen breakdown."""
    fee = float(repo.consultation_fee(conn, dto["doctorId"]) or 0)
    fee = billing.to_fixed(fee) if math.isfinite(fee) and fee > 0 else 0
    if dto["bookingType"] == "catalog":
        procedure = _procedure(conn, tenant_id, dto["procedureId"], active=True)
        subtotal = cost(procedure, catalog_consumables(procedure["materialsRequired"]))
        department = str(procedure["departmentId"]) if procedure["departmentId"] else None
        return {
            "procedureId": str(procedure["id"]), "packageId": None, "departmentId": department,
            "name": procedure["name"], "total": billing.to_fixed(subtotal + fee),
            "procedures": [(procedure, 1)],
            "snapshot": {
                "code": procedure["code"], "name": procedure["name"], "departmentId": department,
                "departmentName": _department_name(conn, department),
                "procedureSubtotal": plain_number(subtotal),
                "consultationFee": plain_number(fee),
                "procedures": [_catalog_entry(procedure, subtotal, 1)]}}

    pack = _one(conn, "procedure_packages", tenant_id, dto["packageId"], ' AND "isActive" = true')
    if not pack:
        raise not_found("Procedure package not found")
    wanted = pack["procedures"] or []
    catalogs = repo.active_catalogs(conn, tenant_id, [p.get("procedureId") for p in wanted])
    procedures = []
    for entry in wanted:
        catalog = catalogs.get(entry.get("procedureId"))
        if not catalog:
            raise bad_request("One or more package procedures are inactive or unavailable.")
        count = entry.get("count")
        procedures.append((catalog, max(1, _number(1 if count is None else count))))
    pricing = packages._response({**pack, "branchName": None, "departmentName": None})
    charge = pricing["finalPrice"]
    own = str(pack["departmentId"]) if pack["departmentId"] else None
    first = procedures[0][0]["departmentId"] if procedures else None
    return {
        "procedureId": None, "packageId": str(pack["id"]),
        "departmentId": own or (str(first) if first else None), "name": pack["name"],
        "total": billing.to_fixed(charge + fee), "procedures": procedures,
        "snapshot": {
            "code": pack["code"], "name": pack["name"], "departmentId": own,
            "departmentName": _department_name(conn, own),
            "packagePrice": plain_number(pack["packagePrice"]), "roomCharges": 0,
            "packageSubtotal": pricing["packageSubtotal"], "gstPercent": pricing["gstPercent"],
            "gstAmount": pricing["gstAmount"], "individualTotal": pricing["individualTotal"],
            "procedureSubtotal": charge, "consultationFee": plain_number(fee),
            "procedures": [
                _catalog_entry(c, cost(c, catalog_consumables(c["materialsRequired"])),
                               plain_number(n))
                for c, n in procedures]}}


def _to_minutes(value: str) -> float:
    hours, mins = _time_parts(value)
    return hours * 60 + mins


def select_session(sessions: list, day: str, visit_type: str, start: str, on: str,
                   anchor) -> tuple:
    """selectScheduleSession: (session, reason)."""
    requested = _to_minutes(start)
    today = [s for s in sessions if s["day"] == day and s["status"] == "active"]
    if not today:
        return None, f"Selected doctor does not consult on {day}."

    def runs(session):
        frequency = session["frequency"] or "every_week"
        occurrence = math.ceil(_number(on[8:10]) / 7)
        if frequency == "first_third":
            return occurrence in (1, 3)
        if frequency == "second_fourth":
            return occurrence in (2, 4)
        if frequency == "alternate" and anchor:
            def week(value):
                return ((date.fromisoformat(value[:10]) - date(1970, 1, 1)).days + 3) // 7
            return abs(week(on) - week(anchor)) % 2 == 0
        return True

    active = [s for s in today if runs(s)]
    if not active:
        labels = {"first_third": "1st & 3rd", "second_fourth": "2nd & 4th",
                  "alternate": "alternate"}
        kinds = ", ".join(dict.fromkeys(labels.get(s["frequency"], "some") for s in today))
        return None, f"Selected doctor consults only on {kinds} {day}s, not on this one."
    typed = [s for s in active if s["type"] == visit_type]
    if not typed:
        offered = ", ".join(dict.fromkeys(s["type"] for s in active))
        return None, (f"Selected doctor runs no {visit_type} session on {day}"
                      f" (available: {offered}).")
    within = [s for s in typed if requested >= _to_minutes(s["startTime"])
              and requested + s["slotDuration"] <= _to_minutes(s["endTime"])]
    if not within:
        windows = ", ".join(f"{s['startTime']}-{s['endTime']}" for s in typed)
        return None, f"{start} is outside the doctor's {visit_type} hours on {day} ({windows})."
    session = next((s for s in within if s["slotDuration"]
                    and math.fmod(requested - _to_minutes(s["startTime"]),
                                  s["slotDuration"]) == 0), None)
    if not session:
        durations = ", ".join(dict.fromkeys(str(s["slotDuration"]) for s in within))
        return None, (f"{start} does not fall on a slot boundary for this session"
                      f" ({durations}-minute slots).")
    end = requested + session["slotDuration"]
    for item in session["breaks"]:
        if requested < _to_minutes(item["endTime"]) and end > _to_minutes(item["startTime"]):
            return None, (f"{start} falls in the doctor's break"
                          f" ({item['startTime']}-{item['endTime']}).")
    return session, None


def _appointment_slot(conn: Connection, tenant_id: str, dto: dict, department, visit_type: str):
    """(schedule, session, endTime) by the rules every other booking follows."""
    on, start, doctor = dto["appointmentDate"], dto["startTime"], dto["doctorId"]
    day = date.fromisoformat(on).strftime("%A") if _DAY.match(on) else "Invalid Date"
    schedules = repo.doctor_schedules(conn, tenant_id, doctor, dto["branchId"], department)
    if repo.on_leave(conn, tenant_id, doctor, on):
        raise bad_request("Selected doctor is on leave on the selected date.")
    if slots.clinic_closed(conn, tenant_id, dto["branchId"], on):
        raise bad_request("The clinic is closed on the selected date.")

    refusal = "Selected doctor does not have an available procedure slot for this time."
    for schedule in schedules:
        sessions = repo.schedule_sessions(conn, schedule["id"])
        for session in sessions:
            session["breaks"] = repo.session_breaks(conn, session["id"])
        anchor = schedule["createdAt"].date().isoformat() if schedule["createdAt"] else None
        session, reason = select_session(sessions, day, visit_type, start, on, anchor)
        if not session:
            refusal = reason
            continue
        end = add_minutes(start, session["slotDuration"])
        assert_not_past(conn, tenant_id, on, start)
        taken = repo.appointments_taken(
            conn, tenant_id, doctor, on, list(ACTIVE_APPOINTMENTS), end, start)
        if taken >= session["maxPatientsPerSlot"]:
            raise bad_request("Selected appointment slot is already full.")
        return schedule, session, end
    raise bad_request(refusal)


def _booking_invoice(engine: Engine, user: User, booking: dict, payment: str,
                     method: str | None) -> None:
    """The booking's own bill: the charge and the consultation fee on separate lines."""
    package = booking["bookingType"] == "package"
    cases = booking["scheduledCases"]
    display = ((booking["packageName"] or booking["displayName"]) if package
               else (cases[0]["procedureCode"] if cases else booking["id"]))
    amount = float(booking["procedureSubtotal"])
    fee = float(booking["consultationFee"])

    def master(table, row_id):  # withDeleted
        if not row_id:
            return None
        with engine.connect() as conn:
            return repo.master_row(conn, table, user.tenant_id, row_id)

    if package:
        pack = master("procedure_packages", booking["packageId"])
        percent = float(pack["gstPercent"] or 0) if pack else 0.0
        taxed = billing.catalog_line_tax({
            "taxRateId": pack["taxRateId"] if pack else None, "gstPercent": percent,
            "taxTreatment": "taxable" if percent > 0 else "exempt", "priceIncludesGst": True,
        }, amount)
        lines = [{"description": booking["displayName"], "qty": 1, "rate": taxed["amount"],
                  "serviceType": "other", **taxed}]
    else:
        lines = billing.procedure_charge_lines(
            booking["displayName"], amount,
            master("procedure_catalog", booking["procedureId"]), len(cases))
    if fee > 0:
        lines.append({"description": "Consultation Fee", "qty": 1, "rate": fee, "amount": fee,
                      "serviceType": "consultation_fee"})
    billing.sync_service_charge(engine, {
        "tenantId": user.tenant_id, "patientId": booking["patientId"],
        "appointmentId": booking["appointmentId"],
        "actorUserId": None if user.type == "PATIENT" else user.id, "sourceType": "procedure",
        "sourceId": booking["id"], "sourceDisplayId": display,
        "sourceLabel": "Procedure Package" if package else "Procedure Booking",
        "serviceDate": booking["scheduledDate"], "paymentState": payment,
        "paymentMethod": (_trimmed(method) or "Cash") if payment == "paid" else None,
        "lines": lines})


def create_booking(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    if dto["bookingType"] == "catalog":
        if not dto.get("procedureId") or dto.get("packageId"):
            raise bad_request("Catalog procedure booking requires procedureId only.")
    elif not dto.get("packageId") or dto.get("procedureId"):
        raise bad_request("Package procedure booking requires packageId only.")
    payment = dto.get("paymentState") or "pending"
    patient, doctor, branch = dto["patientId"], dto["doctorId"], dto["branchId"]

    with engine.begin() as conn:
        _patient(conn, tenant, patient)
        _doctor(conn, tenant, doctor)
        assert_branch_allowed(conn, user, branch)
        _doctor_at_branch(conn, tenant, doctor, branch)
        resolve_branch_for_write(conn, user, branch)
        room = _room(conn, tenant, dto["roomId"], branch) if dto.get("roomId") else None
        source = _booking_source(conn, tenant, dto)
        surgery = any(c["category"] in ("Major", "Surgical") for c, _ in source["procedures"])
        visit_type = "Surgery" if surgery else "Procedure"
        schedule, session, end = _appointment_slot(
            conn, tenant, dto, source["departmentId"], visit_type)
        notes = _trimmed(dto.get("specialInstructions"))
        appointment = insert(conn, "appointments", {
            "tenantId": tenant, "patientId": patient, "doctorId": doctor,
            "departmentId": source["departmentId"] or str(schedule["departmentId"]),
            "branchId": branch, "scheduleId": str(schedule["id"]),
            "scheduleSessionId": str(session["id"]), "appointmentDate": dto["appointmentDate"],
            "startTime": dto["startTime"], "endTime": end, "visitType": visit_type,
            "status": "scheduled", "reason": source["name"], "notes": notes})
        booking_id = insert(conn, "procedure_bookings", {
            "tenantId": tenant, "appointmentId": appointment, "patientId": patient,
            "doctorId": doctor, "branchId": branch, "bookingType": dto["bookingType"],
            "procedureId": source["procedureId"], "packageId": source["packageId"],
            "sourceSnapshot": json.dumps(source["snapshot"]),
            "scheduledDate": dto["appointmentDate"], "scheduledTime": dto["startTime"].strip(),
            "totalCost": source["total"], "createdBy": user.id})

        start, index = dto["startTime"].strip(), 0
        anesthesia = dto.get("anesthesiaType")
        for procedure, count in source["procedures"]:
            for _ in range(math.ceil(count)):
                index += 1
                consumables = catalog_consumables(procedure["materialsRequired"])
                chosen = anesthesia if anesthesia is not None else procedure["anesthesiaType"]
                _new_case(conn, {
                    **_fresh(conn, tenant, patient, doctor, branch, procedure),
                    "sourceAppointmentId": appointment, "procedureBookingId": booking_id,
                    "packageItemIndex": index if dto["bookingType"] == "package" else None,
                    "roomId": str(room["id"]) if room else None,
                    "roomLabel": room["name"] if room else _trimmed(dto.get("roomLabel")),
                    "scheduledDate": dto["appointmentDate"], "scheduledTime": start,
                    "status": "Scheduled",
                    "consentStatus": _trimmed(dto.get("consentStatus")) or "Pending",
                    "anesthesiaType": chosen if chosen is not None else "None",
                    "anesthesiologist": _trimmed(dto.get("anesthesiologist")),
                    "specialInstructions": notes,
                    "plannedEquipment": catalog_equipment(procedure["equipmentRequired"]),
                    "plannedConsumables": consumables,
                    "totalCost": cost(procedure, consumables)}, procedure)
                start = add_minutes(
                    start, max(1, _number(procedure["estimatedDurationMinutes"]) or 60))

        data = _booking_response(conn, tenant, booking_id)[1]
        log_activity(conn, request, user, "CREATE", "procedure_booking", booking_id, None, data)

    _booking_invoice(engine, user, data, payment, dto.get("paymentMethod"))
    created = get_booking(engine, tenant, booking_id)
    first = created["scheduledCases"][0] if created["scheduledCases"] else None
    when = notice_when(
        first["scheduledDate"] if first else created["scheduledDate"],
        first["scheduledTime"] if first else created["scheduledTime"])
    at = f" at {created['branchName']}" if created["branchName"] else ""
    notify_staff(
        engine, tenant_id=tenant, actor_id=user.id, event="staff_procedure_assigned",
        user_ids=[created["doctorId"]], title="Procedure booked for you",
        message=f"{created['displayName']} for {created['patientName'] or 'a patient'}"
                f" on {when}{at}.",
        entity_type="procedure_booking", entity_id=created["id"], action_label="Open sitting",
        action_url=f"/procedures/scheduled/{first['id']}" if first else "/procedures/schedule")
    return created
