"""Procedure records: writing, the three sign-offs, amendments and the booking they are for."""

from datetime import UTC, datetime
from urllib.parse import urlencode

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number
from app.modules.procedure_inventory.service import procedure_inventory_common_service as common
from app.modules.procedure_inventory.service.procedure_inventory_consumables_service import add_transaction, compute_status
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as billing
from app.modules.procedure_workflow.service import procedure_workflow_service as workflow
from app.modules.procedure_workflow.service.procedure_workflow_notices_service import notify_staff
from app.modules.procedure_record.repository import procedure_record_repository as repo
from app.modules.procedure_record.entity.procedure_record_entity import (
    AS_IS, COLUMNS, CONSUMABLE_KEYS, INJECTABLE, NIL_USER, OR_NULL)

def iso_now() -> str:
    return iso_utc(datetime.now(UTC))


def response(record: dict) -> dict:
    data = dict(record)
    data["createdAt"] = iso_utc(data["createdAt"])
    data["updatedAt"] = iso_utc(data["updatedAt"])
    for key in ("lockedAt", "stockCommittedAt"):
        data[key] = common.local_time(data[key])
    return data


def find(conn: Connection, tenant_id: str, record_id: str, lock: bool = False) -> dict:
    row = repo.find(conn, tenant_id, record_id, lock)
    if not row:
        raise not_found("Procedure record not found")
    return dict(row)


def _save(conn: Connection, before: dict, record: dict) -> None:
    """TypeORM save of a loaded entity. NestJS writes the loaded `updatedAt` back (its column
    transformer makes it look changed), so a save never moves it."""
    changed = [c for c in COLUMNS if before[c] != record[c]]
    if not changed:
        return
    repo.update_columns(conn, record["id"], {c: record[c] for c in changed})


def assert_patient(conn: Connection, tenant_id: str, patient_id: str) -> None:
    if not repo.patient_linked(conn, tenant_id, patient_id):
        raise not_found("Patient not found")


def _branch_of(conn, table: str, tenant_id: str, row_id):
    return repo.branch_of(conn, table, tenant_id, row_id)


def _record_branch(engine: Engine, request: Request, user: User, appointment_id, case_id):
    """The visit's branch, else the booked sitting's, else the writer's active one."""
    with engine.connect() as conn:
        for table, row_id in (("appointments", appointment_id),
                              ("procedure_scheduled_cases", case_id)):
            branch = _branch_of(conn, table, user.tenant_id, row_id) if row_id else None
            if branch:
                return branch
        active = (request.headers.get("x-active-branch-id") or "").strip()
        if not is_uuid(active):
            return None
        try:
            assert_branch_allowed(conn, user, active)
        except ApiError:
            return None
        return active


def _apply(record: dict, body: dict) -> None:
    for key in AS_IS:
        if key in body:
            record[key] = body[key]
    for key in OR_NULL:
        if key in body:
            record[key] = body[key] or None
    if "consumables" in body:
        record["consumables"] = [{k: line.get(k) for k in CONSUMABLE_KEYS}
                                 for line in body["consumables"]]
    if "equipmentUsed" in body:
        record["equipmentUsed"] = [{"equipmentId": e.get("equipmentId"), "label": e.get("label")}
                                   for e in body["equipmentUsed"]]


def set_equipment_status(conn: Connection, tenant_id: str, ids: list, status: str) -> None:
    """Retired and under-maintenance assets are never flipped."""
    ids = list(dict.fromkeys(i for i in ids if i))
    if not ids:
        return
    repo.set_equipment_status(conn, tenant_id, ids, status)


def _reconcile_equipment(conn, tenant_id: str, previous: list, following: list) -> None:
    kept = [e["equipmentId"] for e in following]
    set_equipment_status(conn, tenant_id,
                         [e["equipmentId"] for e in previous if e["equipmentId"] not in kept],
                         "Available")
    set_equipment_status(conn, tenant_id, kept, "In Use")


def _deduct(conn: Connection, user: User, record: dict, line: dict) -> None:
    row = repo.lock_consumable(conn, line["consumableId"], record["tenantId"])
    if not row:
        raise bad_request("Consumable is no longer available.")
    impact = 0 if row["usageType"] == "Reusable" else max(0, int(line["qty"]))
    if impact <= 0:
        return
    stock = row["stockQty"]
    after = stock - impact
    if after < 0:
        raise bad_request(
            f'Not enough stock for "{row["name"]}" (available {stock}, need {impact}).')
    repo.set_consumable_stock(conn, row["id"], after,
                              compute_status(after, row["minStockLevel"], row["expiryDate"]))
    price = line.get("unitCost")
    if price is None and row["issuePrice"] is not None:
        price = float(row["issuePrice"])
    add_transaction(
        conn, record["tenantId"], user.id, row["id"], "Procedure Consumption", impact, stock,
        after, price, referenceType="Procedure", referenceId=record["id"],
        referenceCode=record["procedureScheduledCaseId"], reason="Procedure record finalised",
        notes=f"Batch {line['batchNo']}" if line.get("batchNo") else None)


def _commit_stock(conn: Connection, user: User, record: dict) -> bool:
    """On draft to locked. True when the linked sitting was checked out by this."""
    if record["stockCommittedAt"]:
        return False
    for line in record["consumables"]:
        if line.get("consumableId") and (line.get("qty") or 0) > 0:
            _deduct(conn, user, record, line)
    record["stockCommittedAt"] = datetime.now()
    set_equipment_status(conn, record["tenantId"],
                         [e["equipmentId"] for e in record["equipmentUsed"]], "Available")
    case_id = record["procedureScheduledCaseId"]
    return bool(case_id) and workflow.mark_checked_out(conn, record["tenantId"], case_id)


# ── Notices ──────────────────────────────────────────────────────────────────

def _describe(engine: Engine, record: dict) -> str:
    with engine.connect() as conn:
        name = repo.patient_name(conn, record["tenantId"], record["patientId"])
    name = (name or "").strip() or "a patient"
    return (f"{record['procedureCategory'] or 'Procedure'} record for {name}"
            f" ({workflow.notice_when(record['recordDate'], None)})")


def _record_url(record: dict) -> str:
    params = {"patientId": record["patientId"]}
    if record["procedureScheduledCaseId"]:
        params["scheduledCaseId"] = record["procedureScheduledCaseId"]
    return f"/procedures/record?{urlencode(params)}"


def _floor_managers(engine: Engine, tenant_id: str, branch_id) -> list:
    """Those at the record's branch or clinic-wide; a clinic without one has Admins sign."""
    with engine.connect() as conn:
        for role in ("floor manager", "admin"):
            found = repo.floor_manager_ids(conn, tenant_id, role, branch_id)
            if found:
                return found
    return []


def _signers(sign_offs: dict, *extra) -> list:
    ids = [(sign_offs.get(k) or {}).get("userId")
           for k in ("therapist", "floorManager", "doctor")]
    return [i for i in (*ids, *extra) if i != NIL_USER]


def _notify_sign_off(engine: Engine, user: User, record: dict) -> None:
    """Tells whoever signs next. The sign-off is committed by now, so this never fails."""
    try:
        signs = record["signOffs"] or {}
        therapist, floor = signs.get("therapist"), signs.get("floorManager")
        doctor = signs.get("doctor")
        subject = _describe(engine, record)
        base = {"tenant_id": record["tenantId"], "event": "staff_procedure_signoff",
                "actor_id": user.id, "entity_type": "procedure_record",
                "entity_id": record["id"], "action_label": "Open record",
                "action_url": _record_url(record)}
        if record["status"] == "locked":
            decision = ("review not required" if (doctor or {}).get("decision") == "not_required"
                        else "approved")
            notify_staff(
                engine, **base, user_ids=_signers(signs, record["performedByStaffId"]),
                title="Procedure record complete",
                message=f"{subject} is signed off by therapist, floor manager and doctor"
                        f" ({decision}) and is now locked.",
                kind="success")
        elif therapist and not floor:
            notify_staff(
                engine, **base,
                user_ids=_floor_managers(engine, record["tenantId"], record["branchId"]),
                title="Procedure record awaiting your sign-off",
                message=f"{subject} is signed by the therapist and needs the floor-manager"
                        " sign-off.",
                kind="warning")
        elif floor and not doctor:
            treating = record["treatingDoctorId"]
            notify_staff(
                engine, **base, user_ids=[treating],
                permission_slugs=() if treating else ("tenant:opd.consultation:emr",),
                branch_id=record["branchId"], title="Procedure record awaiting doctor review",
                message=f"{subject} is signed by the floor manager and needs your review and"
                        " sign-off.",
                kind="warning")
    except Exception:  # noqa: BLE001 - only the notice is lost
        pass


# ── Operations ───────────────────────────────────────────────────────────────

def create(request: Request, user: User, body: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        assert_patient(conn, tenant, body["patientId"])
    record = dict.fromkeys(COLUMNS)
    record.update(
        tenantId=tenant, patientId=body["patientId"],
        procedureCategory=body["procedureCategory"],
        recordDate=body.get("recordDate") if body.get("recordDate") is not None
        else datetime.now(UTC).date().isoformat(),
        status="draft", signOffs={}, amendments=[], consumables=[], equipmentUsed=[],
        diagnosis=[], areaTreated=[], concernZones=[], screeningFlags={}, preFlags={},
        postFlags={}, procedureDetails={}, immediateResponse={},
        branchId=_record_branch(engine, request, user, body.get("appointmentId"),
                                body.get("procedureScheduledCaseId")))
    _apply(record, body)
    with engine.begin() as conn:
        _reconcile_equipment(conn, tenant, [], record["equipmentUsed"])
        saved = repo.insert(conn, record)
    record.update(id=saved[0], createdAt=saved[1], updatedAt=saved[2], deletedAt=None)
    return response(record)


def update(request: Request, user: User, record_id: str, body: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.begin() as conn:
        record = find(conn, tenant, record_id)
        before = dict(record)
        if record["status"] == "locked":
            raise bad_request("This record is locked. Use amend to record a correction.")
        _apply(record, body)
        if not record["branchId"]:
            record["branchId"] = _record_branch(engine, request, user, record["appointmentId"],
                                                record["procedureScheduledCaseId"])
        _reconcile_equipment(conn, tenant, before["equipmentUsed"] or [],
                             record["equipmentUsed"] or [])
        _save(conn, before, record)
    return response(record)


def _sign(request: Request, user: User, record_id: str, apply) -> dict:
    engine = request.app.state.engine
    checked_out = False
    with engine.begin() as conn:
        # Locked so two final signatures cannot both deduct stock.
        record = find(conn, user.tenant_id, record_id, lock=True)
        before = dict(record)
        if record["status"] == "locked":
            raise bad_request("This record is locked. Use amend to record a correction.")
        apply(record)
        signs = record["signOffs"]
        if signs.get("therapist") and signs.get("floorManager") and signs.get("doctor"):
            record["status"] = "locked"
            record["lockedAt"] = datetime.now()
            checked_out = _commit_stock(conn, user, record)
        _save(conn, before, record)
    _notify_sign_off(engine, user, record)
    if checked_out and record["procedureScheduledCaseId"]:
        workflow.notify_checked_out(engine, user, record["procedureScheduledCaseId"])
    return response(record)


def _signature(record: dict, key: str, user: User, **extra) -> None:
    record["signOffs"] = {**(record["signOffs"] or {}),
                          key: {"userId": user.id, "at": iso_now(), **extra}}


def sign_therapist(request: Request, user: User, record_id: str) -> dict:
    return _sign(request, user, record_id, lambda r: _signature(r, "therapist", user))


def sign_floor_manager(request: Request, user: User, record_id: str) -> dict:
    def apply(record):
        performed_by = (record["procedureDetails"] or {}).get("performedBy")
        if not isinstance(performed_by, str) or not performed_by.strip():
            raise bad_request(
                "Record who performed the procedure before the floor-manager sign-off.")
        _signature(record, "floorManager", user)

    return _sign(request, user, record_id, apply)


def sign_doctor(request: Request, user: User, record_id: str, decision: str) -> dict:
    def apply(record):
        if decision == "not_required":
            if (record["immediateResponse"] or {}).get("Any complication") is True:
                raise bad_request("A complication is recorded on this procedure; doctor review"
                                  " is mandatory.")
            if record["procedureCategory"] in INJECTABLE:
                raise bad_request("Injectable procedures require doctor review.")
        _signature(record, "doctor", user, decision=decision)

    return _sign(request, user, record_id, apply)


def amend(request: Request, user: User, record_id: str, summary: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        record = find(conn, user.tenant_id, record_id, lock=True)
        before = dict(record)
        if record["status"] != "locked":
            raise bad_request(
                "Amendments apply only to a locked record; edit the draft instead.")
        record["amendments"] = [*(record["amendments"] or []),
                                {"userId": user.id, "at": iso_now(), "summary": summary}]
        _save(conn, before, record)
    notify_staff(
        engine, tenant_id=user.tenant_id, actor_id=user.id, event="staff_procedure_signoff",
        user_ids=_signers(record["signOffs"] or {}), title="Signed procedure record amended",
        message=f"{_describe(engine, record)}, which you signed, was amended: {summary}",
        entity_type="procedure_record_amendment", entity_id=record["id"],
        action_label="Open record", action_url=_record_url(record), kind="warning")
    return response(record)


def get(engine: Engine, user: User, record_id: str) -> dict:
    with engine.connect() as conn:
        return response(find(conn, user.tenant_id, record_id))


def _names_of(conn: Connection, table: str, column: str, tenant_id: str, ids: set) -> dict:
    if not ids:
        return {}
    return dict(repo.names_of(conn, table, column, tenant_id, ids))


def list_for_patient(engine: Engine, user: User, patient_id: str) -> list:
    """Every sitting across branches, each naming the branch it was performed at."""
    tenant = user.tenant_id
    with engine.connect() as conn:
        assert_patient(conn, tenant, patient_id)
        records = repo.for_patient(conn, tenant, patient_id)
        cases = {r["procedureScheduledCaseId"] for r in records
                 if not r["branchId"] and r["procedureScheduledCaseId"]}
        case_branches = _names_of(conn, "procedure_scheduled_cases", '"branchId"::text', tenant,
                                  cases)
        for record in records:
            record["branchId"] = record["branchId"] or case_branches.get(
                record["procedureScheduledCaseId"])
        names = _names_of(conn, "branches", "name", tenant,
                          {r["branchId"] for r in records if r["branchId"]})
    return [{**response(r), "branchName": names.get(r["branchId"])} for r in records]


def _money(value) -> float:
    return plain_number(billing.cents(value))


def _booking_view(sitting) -> dict:
    """toProcedureRecordBookingContext: the booked services and what they cost."""
    included = sitting["packageItemIndex"] is not None
    fee = _money(sitting["totalCost"])
    if not included and not fee > 0:
        fee = _money(sitting["baseCost"])
    services = [{"name": (sitting["procedureName"] or "").strip() or "Procedure", "quantity": 1,
                 "unitPrice": fee, "amount": fee}]
    for line in sitting["additionalServices"] or []:
        name = ((line or {}).get("name") or "").strip()
        if name:
            services.append({
                "name": name,
                "quantity": plain_number(billing.amount_of(line.get("quantity"))) or 1,
                "unitPrice": _money(line.get("unitPrice")),
                "amount": _money(line.get("amount"))})
    appointment = sitting["sourceAppointmentId"]
    return {
        "scheduledCaseId": sitting["id"], "appointmentId": appointment,
        "billingAppointmentId": appointment, "includedInPackage": included,
        "packageBilling": None, "ownBill": None, "branchId": sitting["branchId"],
        "branchName": sitting["branchName"], "date": sitting["scheduledDate"] or "",
        "time": (sitting["scheduledTime"] or "")[:5], "status": sitting["status"],
        "services": services, "total": _money(sum(s["amount"] for s in services)),
    }


def booking_context(request: Request, user: User, query: dict):
    tenant = user.tenant_id
    with request.app.state.engine.connect() as conn:
        assert_patient(conn, tenant, query["patientId"])
        case_id, day = query.get("scheduledCaseId"), query.get("date")
        if not case_id and not day:
            return None
        branches = None
        if not case_id:
            branches = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
        sitting = repo.find_booking_sitting(conn, tenant, query["patientId"], case_id, day,
                                            query.get("recordId"), branches)
        if not sitting:
            return None
        data = _booking_view(sitting)
        # Booked with a consultation at reception: billed on that visit's bill.
        if not data["billingAppointmentId"] and sitting["bookingGroupId"]:
            siblings = repo.booking_siblings(conn, tenant, sitting["bookingGroupId"])
            data["billingAppointmentId"] = next(
                (s[0] for s in siblings if billing.is_consultation(s[1], s[2])), None)
        if not data["billingAppointmentId"] and not sitting["procedureBookingId"]:
            data["ownBill"] = billing.own_procedure_invoices(
                conn, tenant, [sitting["id"]]).get(sitting["id"])
        package = sitting["patientPackageId"]
        if package:
            data["packageBilling"] = billing.package_billing_summaries(
                conn, tenant, [package]).get(package)
    return data
