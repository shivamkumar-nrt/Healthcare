"""visit-booking.service.ts createVisit and updateVisitByAppointment, with
visit-confirmation.service.ts, consult-type-fee.util.ts, visit-service-lines.util.ts and
procedure-staff.util.ts."""

import logging
import math
import re
from datetime import date, datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import dispatch, mailer, staff_notice, staff_notify
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.service_catalogue import plain_number
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.appointments.service import appointments_notices_service as appointment_notices
from app.modules.billing.service import billing_notices_service as billing_notices
from app.modules.booking.repository import booking_repository as common_repo
from app.modules.booking.repository import booking_visit_writes_repository as repo
from app.modules.booking.service import booking_packages_service as packages
from app.modules.booking.service import booking_visits_service as visits
from app.modules.communication.service import communication_sending_service as sending
from app.modules.communication.service import communication_templates_service as templates
from app.modules.procedure_rooms.service import procedure_rooms_slots_service as staff_slots
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as sitting_billing
from app.modules.procedure_workflow.service import procedure_workflow_reservations_service as reservations

logger = logging.getLogger("klinivate")

GAP_CONSULT_TO_PROC = 20
CURRENCY = "INR"
_FEE_LINE = re.compile(r"^Therapist Fee \((.+)\)$")
_EVENT = "booking_confirmation"
_STARTED = ("Engaged", "Checked Out")


def _round2(value: float) -> float:
    return plain_number(sitting_billing.to_fixed(value))


# ── Service lines and fees ──────────────────────────────────────────────────

def _service_lines(conn: Connection, tenant: str, lines) -> list[dict]:
    """resolveVisitServiceLines."""
    out = []
    for line in lines or []:
        line = line if isinstance(line, dict) else {}
        name = (line.get("name") or "").strip()
        price = line.get("unitPrice")
        source, catalog_id = "custom", None
        if line.get("procedureCatalogId"):
            entry = common_repo.own(conn, "procedure_catalog", tenant, line["procedureCatalogId"])
            if not entry:
                raise not_found("Selected service was not found.")
            if not entry["isActive"]:
                raise bad_request("Selected service is no longer offered and cannot be added.")
            source, catalog_id, name = "procedure", entry["id"], entry["name"]
            price = float(entry["baseCost"] or 0) if price is None else price
        if not name:
            raise bad_request("A service name is required.")
        price = 0 if price is None else price
        quantity = 1 if line.get("quantity") is None else line["quantity"]
        out.append({"source": source, "procedureCatalogId": catalog_id, "name": name,
                    "quantity": quantity, "unitPrice": _round2(price),
                    "amount": _round2(price * quantity)})
    return out


def _find_type(offered: list, wanted: str | None) -> dict | None:
    if not (wanted or "").strip():
        return None
    wanted = wanted.strip().lower()
    return next((t for t in offered if t["name"].strip().lower() == wanted), None)


def _amount(row) -> float:
    value = float(row["amount"] or 0)
    return plain_number(value) if math.isfinite(value) and value > 0 else 0


def _offered(conn: Connection, tenant: str, user_id) -> list[dict]:
    return repo.offered_types(conn, tenant, user_id)


def _consult_fee(conn: Connection, tenant: str, doctor: str, consult_type) -> tuple:
    """(fee, its GST): the booked type's, else the doctor's, else their first priced type's."""
    offered = _offered(conn, tenant, doctor)
    profile = repo.find_profile(conn, doctor) or {}

    def tax(row, keys=("taxRateId", "gstPercent", "taxTreatment")):
        rate, percent, treatment = (row.get(k) for k in keys)
        return {"taxRateId": rate, "gstPercent": "0.00" if percent is None else percent,
                "taxTreatment": treatment or "exempt"}

    match = _find_type(offered, consult_type)
    if match:
        return _amount(match), tax(match)
    fee = float(profile.get("consultationFee") or 0)
    if fee > 0:
        return plain_number(fee), tax(profile, ("feeTaxRateId", "feeGstPercent",
                                                "feeTaxTreatment"))
    first = next((t for t in offered if _amount(t) > 0), None)
    return (_amount(first), tax(first)) if first else (0, None)


def _with_fee_line(conn: Connection, tenant: str, block: dict) -> list:
    """The therapist's fee is priced here from their own fee types, never by the browser."""
    lines = [line for line in block.get("services") or []
             if not (isinstance(line, dict)
                     and _FEE_LINE.match((line.get("name") or "").strip()))]
    fee_type = (block.get("therapistFeeType") or "").strip()
    if not fee_type or not block.get("therapistId"):
        return lines
    match = _find_type(_offered(conn, tenant, block["therapistId"]), fee_type)
    if not match:
        raise bad_request(f'"{fee_type}" is not one of this therapist\'s fees. Choose the'
                          " therapist fee again.")
    return [*lines, {"name": f"Therapist Fee ({match['name'].strip()})", "quantity": 1,
                     "unitPrice": _amount(match)}]


def _catalog_fee(catalog: dict) -> int:
    """Math.round(calculateServiceTotal(...))."""
    def money(value):
        return math.floor((value + 2 ** -52) * 100 + 0.5) / 100

    price = max(0.0, float(catalog["baseCost"] or 0))
    treatment = catalog["taxTreatment"] or "taxable"
    rate = 0.0 if treatment == "exempt" else max(0.0, float(catalog["gstPercent"] or 0))
    if rate == 0:
        total = money(price)
    else:
        taxable = price / (1 + rate / 100) if catalog["priceIncludesGst"] else price
        half = money(taxable * rate / 100 / 2)
        total = money(money(taxable) + half * 2)
    return math.floor(total + 0.5)


def _staff(catalog: dict, block: dict) -> dict:
    """resolveProcedureStaff."""
    therapist = block.get("therapistId") or None
    if catalog.get("systemKey") == "aesthetic-consultation":
        consultant = block.get("consultantId") or None
        if not consultant:
            raise bad_request("Select the Aesthetic Consultant for this consultation.")
        return {"performer": therapist or consultant, "consultant": consultant,
                "therapist": therapist, "slot": consultant, "role": "consultant"}
    if not therapist:
        raise bad_request("Select the therapist for this procedure.")
    return {"performer": therapist, "consultant": None, "therapist": therapist,
            "slot": therapist, "role": "therapist"}


def _assert_consultant(conn: Connection, tenant: str, user_id: str) -> None:
    if not repo.is_consultant(conn, tenant, user_id):
        raise bad_request("The selected consultant is not an Aesthetic Consultant of this clinic.")


# ── Lookups ─────────────────────────────────────────────────────────────────

def _provider_name(conn: Connection, user_id: str, doctor: bool) -> str:
    profile = repo.find_profile(conn, user_id) or {}
    name = f"{profile.get('firstName') or ''} {profile.get('lastName') or ''}".strip()
    if not name:
        return "Doctor" if doctor else "Therapist"
    if not doctor or re.match(r"dr\.?\s", name, re.IGNORECASE):
        return name
    return f"Dr. {name}"


def _branch_block(conn: Connection, tenant: str, branch_id: str) -> tuple[str, str | None]:
    """(name, address)."""
    branch = common_repo.own(conn, "branches", tenant, branch_id) or {}
    parts = [branch.get(k) for k in ("street", "city", "state")]
    return branch.get("name") or "", ", ".join(p for p in parts if p) or None


def _patient(conn: Connection, tenant: str, patient_id: str) -> dict:
    link = repo.patient_linked(conn, tenant, patient_id)
    patient = link and repo.find_patient(conn, patient_id)
    if not patient:
        raise not_found("Patient not found")
    return patient


def _clinic_name(conn: Connection, tenant: str) -> str:
    name = repo.clinic_name(conn, tenant)
    return (name or "").strip() or "our clinic"


def _reference(conn: Connection, tenant: str) -> str:
    """Soft-deleted visits keep their numbers."""
    prefix = f"VST-{datetime.now().year}-"
    last = repo.last_reference(conn, tenant, f"{prefix}%")
    tail = re.match(r"\s*[+-]?\d+", last[len(prefix):]) if last else None
    return f"{prefix}{(int(tail[0]) if tail else 0) + 1:05d}"


def _write_lines(conn: Connection, tenant: str, appointment_id: str, lines: list) -> None:
    for index, line in enumerate(lines):
        common_repo.insert(conn, "appointment_services", {
            "tenantId": tenant, "appointmentId": appointment_id, "source": line["source"],
            "procedureCatalogId": line["procedureCatalogId"], "name": line["name"],
            "quantity": line["quantity"], "unitPrice": f"{line['unitPrice']:.2f}",
            "amount": f"{line['amount']:.2f}", "sortOrder": index})


# ── The consultation half ───────────────────────────────────────────────────

def _compose_notes(consult_type, notes) -> str | None:
    parts = [f"Consult type: {consult_type}" if consult_type else None, notes]
    return " • ".join(p for p in parts if p) or None


def _consult_half(conn: Connection, tenant: str, block: dict, appointment: dict,
                  services: list) -> tuple:
    """(result, confirmation block, fee GST) once the appointment row is written."""
    fee, fee_tax = _consult_fee(conn, tenant, block["doctorId"], block.get("consultType"))
    name, address = _branch_block(conn, tenant, block["branchId"])
    result = {
        **{key: appointment[key] for key in (
            "appointmentId", "tokenNumber", "doctorId", "branchId", "appointmentDate",
            "startTime", "endTime", "visitType")},
        "fee": fee, "services": services}
    context = {
        "doctorName": _provider_name(conn, block["doctorId"], True),
        "date": appointment["appointmentDate"], "time": appointment["startTime"],
        "branchName": name, "branchAddress": address,
        "consultType": block.get("consultType"), "fee": fee}
    return result, context, fee_tax


def _create_consult(conn: Connection, tenant: str, patient: dict, block: dict,
                    group_id: str) -> tuple:
    day = block["appointmentDate"][:10]
    schedule, session, end_time = slots.resolve_slot(
        conn, tenant, day=day, start_time=block["startTime"], doctor_id=block["doctorId"],
        branch_id=block["branchId"], visit_type=block.get("visitType") or "OPD",
        department_id=block["departmentId"], duration=block.get("durationMinutes"))
    token = writes.allocate_token(conn, tenant, block["branchId"], day, session["type"])
    notes = _compose_notes(block.get("consultType"), block.get("notes"))
    values = {
        "tenantId": tenant, "patientId": patient["id"], "doctorId": block["doctorId"],
        "departmentId": block["departmentId"], "branchId": block["branchId"],
        "scheduleId": schedule["id"], "scheduleSessionId": session["id"], "appointmentDate": day,
        "startTime": block["startTime"], "endTime": end_time, "visitType": session["type"],
        "status": "scheduled", "tokenNumber": token,
        "reason": (block.get("reason") or "").strip() or None,
        "notes": (notes or "").strip() or None, "bookingGroupId": group_id}
    appointment_id = common_repo.insert(conn, "appointments", values)
    services = _service_lines(conn, tenant, block.get("services"))
    _write_lines(conn, tenant, appointment_id, services)
    saved = {**values, "appointmentId": appointment_id,
             "appointmentDate": block["appointmentDate"]}
    return _consult_half(conn, tenant, block, saved, services)


def _update_consult(conn: Connection, tenant: str, existing: dict, block: dict,
                    group_id: str) -> tuple:
    current = common_repo.own(conn, "appointments", tenant, existing["id"])
    if not current:
        raise not_found("Appointment not found")
    if current["status"] in ("completed", "cancelled", "no_show"):
        raise bad_request("A finished or dropped consultation cannot be edited.")
    given, start = block["appointmentDate"], block["startTime"]
    day = given[:10]
    doctor, branch = block["doctorId"], block["branchId"]
    slots.assert_doctor_assigned(conn, tenant, doctor, branch)
    schedule, session, end_time = slots.resolve_slot(
        conn, tenant, day=day, start_time=start, doctor_id=doctor, branch_id=branch,
        visit_type=block.get("visitType") or current["visitType"],
        department_id=block["departmentId"], exclude=current["id"],
        upcoming=not (given == current["appointmentDate"] and start == current["startTime"]
                      and doctor == current["doctorId"]),
        clinic_open=not (given == current["appointmentDate"] and branch == current["branchId"]),
        duration=block.get("durationMinutes"))
    refresh = (branch != current["branchId"] or given != current["appointmentDate"]
               or session["type"] != current["visitType"] or not current["tokenNumber"])
    token = writes.allocate_token(conn, tenant, branch, day, session["type"], current["id"]) \
        if refresh else current["tokenNumber"]
    _, other_notes = visits._consult_notes(existing["notes"])
    given_notes = block.get("notes")
    notes = _compose_notes(block.get("consultType"),
                           other_notes if given_notes is None else given_notes)
    values = {
        "doctorId": doctor, "departmentId": block["departmentId"], "branchId": branch,
        "scheduleId": schedule["id"], "scheduleSessionId": session["id"], "appointmentDate": day,
        "startTime": start, "endTime": end_time, "visitType": session["type"],
        "notes": (notes or "").strip() or None, "bookingGroupId": group_id,
        "tokenNumber": token}
    common_repo.save(conn, "appointments", current["id"], values)
    repo.delete_appointment_services(conn, tenant, current["id"])
    services = _service_lines(conn, tenant, block.get("services"))
    _write_lines(conn, tenant, current["id"], services)
    saved = {**values, "appointmentId": current["id"], "appointmentDate": given}
    return _consult_half(conn, tenant, block, saved, services)


# ── The procedure half ──────────────────────────────────────────────────────

def _assert_open_day(conn: Connection, tenant: str, block: dict) -> None:
    if staff_slots.clinic_closed(conn, tenant, block["branchId"], block["scheduledDate"][:10]):
        raise bad_request("The clinic is closed on the selected date.")


def _assert_future(conn: Connection, tenant: str, block: dict) -> None:
    start = slots.minutes_of(block["scheduledTime"])
    if staff_slots.elapsed(block["scheduledDate"], start, staff_slots.clinic_now(conn, tenant)):
        raise bad_request(staff_slots.PAST_BOOKING_MESSAGE)


def _assert_staff_free(engine, tenant: str, staff: dict, block: dict, exclude=None) -> None:
    staff_slots.assert_staff_slot_bookable(
        engine, tenant, staff_id=staff["slot"], role=staff["role"],
        therapist_id=staff["therapist"] if staff["role"] == "consultant" else None,
        branch_id=block["branchId"], day=block["scheduledDate"],
        start_time=block["scheduledTime"], duration_minutes=block["durationMinutes"],
        exclude_case_id=exclude)


def _reserve(conn: Connection, tenant: str, case_id: str, block: dict) -> None:
    case = common_repo.own(conn, "procedure_scheduled_cases", tenant, case_id)
    reservations.reserve(conn, case, block["durationMinutes"])


def _procedure_result(case_id, block, catalog, staff, fee, package_id, number, remaining,
                      lines) -> dict:
    return {
        "scheduledCaseId": case_id, "kind": block["kind"], "procedureId": catalog["id"],
        "procedureName": catalog["name"], "therapistId": staff["therapist"],
        "consultantId": staff["consultant"], "branchId": block["branchId"], "roomId": None,
        "roomLabel": None, "scheduledDate": block["scheduledDate"],
        "scheduledTime": block["scheduledTime"], "durationMinutes": block["durationMinutes"],
        "fee": fee, "patientPackageId": package_id, "sittingNumber": number,
        "sittingsRemaining": remaining, "additionalServices": lines}


def _procedure_context(conn: Connection, tenant: str, block, catalog, therapist_name, fee,
                       number, purchased, remaining, prepaid) -> dict:
    name, address = _branch_block(conn, tenant, block["branchId"])
    return {
        "procedureName": catalog["name"], "therapistName": therapist_name,
        "date": block["scheduledDate"], "time": block["scheduledTime"], "branchName": name,
        "branchAddress": address, "roomLabel": None, "sittingNumber": number,
        "sittingsPurchased": purchased, "sittingsRemaining": remaining, "fee": fee,
        "prepaidPackage": prepaid}


def _stored_lines(lines: list) -> list:
    keys = ("procedureCatalogId", "name", "quantity", "unitPrice", "amount")
    return [{k: line[k] for k in keys} for line in lines]


def _package_procedure(conn: Connection, tenant: str, package: dict) -> str | None:
    if not package["packageId"]:
        # Billed from an advised plan, whose lines say what the sittings are for.
        plan = repo.advised_plan(conn, tenant, package["id"])
        lines = (plan or {}).get("items")
    else:
        template = common_repo.own(conn, "procedure_packages", tenant, package["packageId"])
        lines = (template or {}).get("procedures")
    return next((line.get("procedureId") for line in lines or [] if line.get("procedureId")),
                None)


def _consume_sitting(conn: Connection, package: dict, day: str, override: bool) -> int:
    """PatientPackagesService.consumeSitting; the sitting's number."""
    today = packages.today_iso()
    if package["expiryDate"] < today:
        raise bad_request("Package has expired — revalidation is required before booking a"
                          " sitting.")
    if package["sittingsPurchased"] - package["sittingsCompleted"] <= 0:
        raise bad_request("No sittings remaining in this package.")
    eligible = packages._next_eligible(package["lastSittingDate"], package["gapDays"])
    if eligible and day < eligible and not override:
        raise bad_request(f"This package's next sitting is eligible from {eligible}. Enable the"
                          " gap override to book earlier.")
    completed = package["sittingsCompleted"] + 1
    common_repo.save(conn, "patient_packages", package["id"], {
        "sittingsCompleted": completed, "lastSittingDate": day[:10],
        "status": packages._status(package["sittingsPurchased"], completed,
                                   package["expiryDate"], today)})
    return completed


def _schedule(engine, conn: Connection, tenant: str, patient: dict, block: dict, group_id: str,
              override: bool) -> tuple:
    """scheduleProcedure: (result, confirmation block)."""
    package, procedure_id = None, block.get("procedureId")
    if block["kind"] == "package-sitting":
        if not block.get("patientPackageId"):
            raise bad_request("A package sitting requires patientPackageId.")
        package = repo.find_patient_package(conn, tenant, patient["id"],
                                            block["patientPackageId"])
        if not package:
            raise not_found("Patient package not found.")
        procedure_id = procedure_id or _package_procedure(conn, tenant, package)
    if not procedure_id:
        raise bad_request(
            f"{package['packageName']} does not list which procedure it covers. Add the"
            " procedure for this sitting under Services." if package
            else "Select the procedure to schedule.")
    catalog = common_repo.own(conn, "procedure_catalog", tenant, procedure_id)
    if not catalog:
        raise not_found("Procedure not found in the catalog.")
    staff = _staff(catalog, block)
    if staff["consultant"]:
        _assert_consultant(conn, tenant, staff["consultant"])
    _assert_open_day(conn, tenant, block)
    _assert_future(conn, tenant, block)
    # Checked before a package sitting is consumed.
    _assert_staff_free(engine, tenant, staff, block)
    therapist_name = _provider_name(conn, staff["slot"], False)

    number = purchased = remaining = package_id = None
    fee, prepaid = 0, False
    if package:
        number = _consume_sitting(conn, package, block["scheduledDate"], override)
        package_id, purchased = package["id"], package["sittingsPurchased"]
        remaining, prepaid = max(purchased - number, 0), True
    else:
        fee = _catalog_fee(catalog)
    lines = _service_lines(conn, tenant, _with_fee_line(conn, tenant, block))
    case_id = common_repo.insert(conn, "procedure_scheduled_cases", {
        "tenantId": tenant, "patientId": patient["id"], "doctorId": staff["performer"],
        "consultantId": staff["consultant"], "durationMinutes": block["durationMinutes"],
        "branchId": block["branchId"], "procedureId": catalog["id"], "bookingGroupId": group_id,
        "packageItemIndex": number, "patientPackageId": package_id,
        "scheduledDate": block["scheduledDate"][:10], "scheduledTime": block["scheduledTime"],
        "status": "Scheduled", "consentStatus": "Pending",
        "anesthesiaType": catalog["anesthesiaType"] or "None",
        "specialInstructions": block.get("specialInstructions"), "plannedEquipment": [],
        "assignedEquipment": [], "plannedConsumables": [], "actualConsumables": [],
        "additionalServices": _stored_lines(lines), "totalCost": fee})
    _reserve(conn, tenant, case_id, block)
    return (
        _procedure_result(case_id, block, catalog, staff, fee, package_id, number, remaining,
                          lines),
        _procedure_context(conn, tenant, block, catalog, therapist_name, fee, number, purchased,
                           remaining, prepaid))


def _update_sitting(engine, conn: Connection, tenant: str, sitting: dict, block: dict,
                    group_id: str) -> tuple:
    """updateSitting: the booked sitting changed in place."""
    if sitting["status"] in _STARTED:
        raise bad_request("A procedure that has started or finished cannot be changed from the"
                          " booking.")
    package = sitting["packageItemIndex"] is not None
    procedure_id = sitting["procedureId"] if package else \
        block.get("procedureId") or sitting["procedureId"]
    catalog = common_repo.own(conn, "procedure_catalog", tenant, procedure_id)
    if not catalog:
        raise not_found("Procedure not found in the catalog.")
    if (block["scheduledDate"] != sitting["scheduledDate"]
            or block["branchId"] != sitting["branchId"]):
        _assert_open_day(conn, tenant, block)
    retimed = (block["scheduledDate"] != sitting["scheduledDate"]
               or block["scheduledTime"][:5] != (sitting["scheduledTime"] or "")[:5])
    if retimed:
        _assert_future(conn, tenant, block)
    staff = _staff(catalog, block)
    if staff["consultant"] and staff["consultant"] != sitting["consultantId"]:
        _assert_consultant(conn, tenant, staff["consultant"])
    # An unchanged booking stays editable even if its people's timings have since changed.
    if (retimed or staff["performer"] != sitting["doctorId"]
            or staff["consultant"] != sitting["consultantId"]
            or block["durationMinutes"] != sitting["durationMinutes"]):
        _assert_staff_free(engine, tenant, staff, block, sitting["id"])
    lines = _service_lines(conn, tenant, _with_fee_line(conn, tenant, block))
    fee = plain_number(float(sitting["totalCost"] or 0)) \
        if package or catalog["id"] == sitting["procedureId"] else _catalog_fee(catalog)
    values = {
        "procedureId": catalog["id"], "doctorId": staff["performer"],
        "consultantId": staff["consultant"], "durationMinutes": block["durationMinutes"],
        "branchId": block["branchId"], "roomId": None, "roomLabel": None,
        "scheduledDate": block["scheduledDate"][:10], "scheduledTime": block["scheduledTime"],
        "bookingGroupId": group_id, "totalCost": fee,
        "additionalServices": _stored_lines(lines)}
    if "specialInstructions" in block:
        values["specialInstructions"] = block["specialInstructions"]
    common_repo.save(conn, "procedure_scheduled_cases", sitting["id"], values)
    _reserve(conn, tenant, sitting["id"], block)
    number = sitting["packageItemIndex"]
    charged = 0 if package else fee
    result = _procedure_result(sitting["id"], block, catalog, staff, charged,
                               sitting["patientPackageId"], number, None, lines)
    context = _procedure_context(
        conn, tenant, block, catalog, _provider_name(conn, staff["slot"], False), charged,
        number, None, None, package)
    return result, context


def _cancel_sitting(conn: Connection, sitting: dict) -> None:
    if sitting["status"] in _STARTED:
        raise bad_request("A procedure that has started or finished cannot be removed from the"
                          " booking.")
    common_repo.save(conn, "procedure_scheduled_cases", sitting["id"], {"status": "Cancelled"})
    reservations.release_for_status(conn, {**sitting, "status": "Cancelled"})


def _enforce_timing(consult, procedure, mode: str) -> None:
    if (not consult or not procedure or mode != "sequential"
            or consult["appointmentDate"] != procedure["scheduledDate"]):
        return
    end, start = visits._minutes(consult["endTime"]), visits._minutes(procedure["scheduledTime"])
    if end is not None and start is not None and start < end + GAP_CONSULT_TO_PROC:
        raise bad_request(
            f"In a same-day sequential visit the procedure must start at least"
            f" {GAP_CONSULT_TO_PROC} minutes after the consultation ends. Adjust the times or"
            " choose the parallel flow.")


def _totals(consult, procedure) -> dict:
    consult_fee = consult["fee"] if consult else 0
    procedure_fee = procedure["fee"] if procedure else 0
    lines = [*(consult["services"] if consult else []),
             *(procedure["additionalServices"] if procedure else [])]
    services = _round2(sum(line["amount"] for line in lines))
    total = plain_number(consult_fee + procedure_fee + services)
    return {"consultFee": consult_fee, "procedureFee": procedure_fee, "servicesFee": services,
            "total": total, "currency": CURRENCY}


# ── The confirmation ────────────────────────────────────────────────────────

def _day(value: str) -> str:
    """toLocaleDateString('en-IN', weekday, day, month)."""
    try:
        day = date.fromisoformat(value) if len(value) == 10 else None
    except ValueError:
        day = None
    if not day:
        return "Invalid Date"
    month = "Sept" if day.month == 9 else day.strftime("%b")
    return f"{day:%a}, {day.day} {month}"


def _money(amount) -> str:
    """Rupees with toLocaleString('en-IN')."""
    whole, decimals = f"{abs(float(amount)):.3f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)
    decimals = decimals.rstrip("0")
    return ("₹" + ("-" if amount < 0 else "") + (f"{head},{tail}" if head else tail)
            + (f".{decimals}" if decimals else ""))


def _detail_lines(context: dict) -> list[str]:
    consult, procedure = context["consult"], context["procedure"]
    lines, index = [], 0

    def where(block):
        address = block["branchAddress"]
        return block["branchName"] + (f" — {address}" if address else "")

    if consult:
        index += 1
        lines += [f"{index}️⃣ *Consultation — {consult['doctorName']}*",
                  f"🗓 {_day(consult['date'])} • {consult['time']}", f"📍 {where(consult)}",
                  "(Please arrive 10 min early for registration)", ""]
    if procedure:
        index += 1
        lines += [f"{index}️⃣ *{procedure['procedureName']}*",
                  f"🗓 {_day(procedure['date'])} • {procedure['time']}",
                  f"👩‍⚕️ {procedure['therapistName']}", f"📍 {where(procedure)}"]
        if procedure["sittingNumber"] and procedure["sittingsPurchased"]:
            lines.append(f"📦 Session {procedure['sittingNumber']} of"
                         f" {procedure['sittingsPurchased']} —"
                         f" {procedure['sittingsRemaining'] or 0} remaining")
        lines.append("")
    if consult and procedure:
        lines += ["ℹ️ Both are in the same visit — we will guide you between them."
                  if consult["date"] == procedure["date"] else
                  "ℹ️ These are on different dates and can be rescheduled individually.", ""]
    return lines


def _template_values(context: dict) -> dict:
    consult, procedure = context["consult"], context["procedure"]
    primary = consult or procedure
    return {
        "patientName": context["patientName"], "clinicName": context["clinicName"],
        "doctorName": consult["doctorName"] if consult
        else procedure["therapistName"] if procedure else None,
        "appointmentDate": _day(primary["date"]) if primary else None,
        "appointmentTime": primary["time"] if primary else None, "visitMode": "In-Person",
        "appointmentStatus": "Upcoming",
        "branchName": primary["branchName"] if primary else None,
        "bookingReference": context["reference"],
        "visitDetails": "\n".join(_detail_lines(context)).strip(),
        "payableAmount": _money(context["total"])}


def _built_in_message(context: dict) -> tuple[str, str]:
    bundled = bool(context["consult"] and context["procedure"])
    lines = [f"Namaste {context['patientName']}! 🙏",
             f"Your appointment{'s' if bundled else ''} at *{context['clinicName']}*"
             f" {'are' if bundled else 'is'} confirmed ✨",
             "", f"🔗 Booking ref: {context['reference']}", "", *_detail_lines(context),
             f"💳 Payable at visit: {_money(context['total'])}", "",
             "To reschedule, reply here or call the clinic.", f"– Team {context['clinicName']}"]
    return f"Appointment confirmed — {context['reference']}", "\n".join(lines)


def _template(engine, tenant: str, channel: str, context: dict) -> dict | None:
    with engine.connect() as conn:
        return sending.render(conn, tenant, templates.BY_EVENT[_EVENT], channel, None,
                              _template_values(context))


def _render(engine, tenant: str, context: dict) -> tuple[str, str]:
    """(title, message): the clinic's WhatsApp wording, else the built-in text."""
    try:
        rendered = _template(engine, tenant, "whatsapp", context)
    except Exception:  # noqa: BLE001 - a broken template falls back to the built-in text
        rendered = None
    if rendered:
        return rendered["subject"], rendered["body"]
    return _built_in_message(context)


def _dispatch(engine, tenant: str, group_id: str, context: dict) -> None:
    """sendForEvent with the clinic's template for each channel."""
    title, message = _render(engine, tenant, context)
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant)
    if not settings:
        return
    for channel in ("email", "sms", "whatsapp", "push", "webhook"):
        if not staff_notice.channel_allowed(settings, _EVENT, channel):
            continue
        if channel == "webhook":
            dispatch.enqueue_webhook(engine, settings, str(tenant), _EVENT)
        elif channel == "push":  # A visit's confirmation names no portal account.
            with engine.begin() as conn:
                common_repo.insert(conn, "communication_logs", {
                    "tenantId": tenant, "eventId": _EVENT, "channel": "push",
                    "status": "SKIPPED", "reason": "missing_push_recipient",
                    "templateSource": "none", "entityType": "booking_group",
                    "entityId": group_id, "source": "reception_visit_booking"})
        else:
            sending.deliver_and_log(
                engine, settings, tenant, _EVENT, channel,
                context["patientEmail"] if channel == "email" else context["patientPhone"],
                title=title, message=message,
                rendering=lambda name=channel: _template(engine, tenant, name, context),
                entity_type="booking_group", entity_id=group_id,
                source="reception_visit_booking")


# ── After the commit ────────────────────────────────────────────────────────

def _bill(engine, user: User, done: dict) -> None:
    """The consultation's bill, then the sitting's charges. Neither undoes the booking."""
    tenant, consult = user.tenant_id, done["consult"]
    reference = done["group"]["reference"]
    if consult:
        try:
            kind = done["consultContext"]["consultType"]
            invoice = invoicing.ensure_invoice(
                engine, tenant,
                {"id": consult["appointmentId"], "patientId": done["patient"]["id"],
                 "doctorId": consult["doctorId"], "branchId": consult["branchId"]},
                user.id, fee_override=consult["fee"], fee_tax=done["feeTax"],
                description=f"Consultation Fee ({kind})" if kind else None)
            if invoice:
                billing_notices.invoice_generated(engine, invoice)
        except Exception as error:  # noqa: BLE001
            logger.warning("Visit %s: consult invoice failed: %s", reference,
                           type(error).__name__)
    try:
        sitting_billing._sync_visit_charges(engine, tenant, user.id, done["group"]["id"])
        if done["procedure"]:
            sitting_billing.sync_sitting_bill(engine, tenant, user.id,
                                              done["procedure"]["scheduledCaseId"])
    except Exception as error:  # noqa: BLE001
        logger.warning("Visit %s: procedure billing sync failed: %s", reference,
                       type(error).__name__)


def _notify_sitting(engine, user: User, kind: str, patient_name: str, sitting: dict,
                    previous: dict | None = None) -> None:
    when = appointment_notices.when(sitting["scheduledDate"], sitting["scheduledTime"])
    name = sitting["procedureName"]

    def send(event, user_id, title, message, entity_type, level="info"):
        staff_notify.notify_staff(
            engine, user.tenant_id, event, title=title, message=message,
            entity_type=entity_type, entity_id=sitting["scheduledCaseId"], user_ids=[user_id],
            actor_user_id=user.id, action_label="View sitting",
            action_url=f"/procedures/scheduled/{sitting['scheduledCaseId']}", kind=level)

    if kind == "booked":
        send("staff_appointment_booked", sitting["therapistId"], "New procedure sitting",
             f"{patient_name} is booked for {name} with you on {when}.",
             "procedure_sitting_booked")
        return
    if kind == "cancelled":
        send("staff_appointment_changed", sitting["therapistId"], "Procedure sitting cancelled",
             f"{patient_name}'s {name} sitting on {when} was removed from the visit.",
             "procedure_sitting_changed", "warning")
        return
    before = appointment_notices.when(previous["scheduledDate"], previous["scheduledTime"])
    send("staff_appointment_changed", sitting["therapistId"], "Procedure sitting changed",
         f"{patient_name}'s {name} sitting moved from {before} to {when}." if before != when
         else f"{patient_name}'s {name} sitting on {when} is now with you.",
         "procedure_sitting_changed")
    if previous["therapistId"] and previous["therapistId"] != sitting["therapistId"]:
        send("staff_appointment_changed", previous["therapistId"],
             "Procedure sitting reassigned",
             f"{patient_name}'s {name} sitting on {before} is no longer with you.",
             "procedure_sitting_reassigned")


def _context(done: dict) -> dict:
    patient, group = done["patient"], done["group"]
    return {
        "patientName": patient["fullName"], "patientPhone": patient["phone"],
        "patientEmail": patient["email"], "clinicName": done["clinicName"],
        "reference": group["reference"], "total": done["totals"]["total"],
        "consult": done["consultContext"], "procedure": done["procedureContext"]}


def _response(done: dict, message: str, sent: bool) -> dict:
    patient, group, consult = done["patient"], done["group"], done["consult"]
    return {
        "visitId": group["id"], "reference": group["reference"],
        "timingMode": group["timingMode"], "patientId": patient["id"], "consult": consult,
        "procedure": done["procedure"],
        "appointmentIds": [consult["appointmentId"]] if consult else [],
        "totals": done["totals"],
        "confirmation": {"message": message, "whatsappTo": patient["phone"],
                         "emailTo": patient["email"]},
        "confirmationSent": sent}


def _branches(conn: Connection, user: User, consult, procedure) -> str | None:
    """The one branch both halves are written to, each checked before anything is saved."""
    found = []
    for block, staff in (
            (consult, consult and consult.get("doctorId")),
            (procedure, procedure and (procedure.get("therapistId")
                                       or procedure.get("consultantId")))):
        if block is None:
            continue
        branch = (block.get("branchId") or "").strip()
        if branch:
            assert_branch_allowed(conn, user, branch)
            if staff:
                slots.assert_doctor_assigned(conn, user.tenant_id, staff, branch)
        found.append(resolve_branch_for_write(conn, user, branch).lower())
    if len(set(found)) > 1:
        raise bad_request("A single visit cannot span two branches. Book the consultation and"
                          " the procedure separately.")
    return found[0] if found else None


def _new_group(conn: Connection, user: User, branch_id, patient: dict, mode: str,
               override: bool, request_id=None) -> dict:
    group = {"tenantId": user.tenant_id, "branchId": branch_id, "patientId": patient["id"],
             "reference": _reference(conn, user.tenant_id), "timingMode": mode,
             "status": "active", "gapOverride": override, "clientRequestId": request_id,
             "createdBy": user.id}
    group["id"] = common_repo.insert(conn, "booking_groups", group)
    return group


def create(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    consult_block, procedure_block = dto.get("consult"), dto.get("procedure")
    if consult_block is None and procedure_block is None:
        raise bad_request("A visit must include a consultation and/or a procedure.")
    with engine.connect() as conn:
        branch_id = _branches(conn, user, consult_block, procedure_block)
    mode = dto.get("timingMode") or "independent"
    override = bool(dto.get("gapOverride"))

    with engine.begin() as conn:
        patient = _patient(conn, tenant, dto["patientId"])
        clinic = _clinic_name(conn, tenant)
        group = _new_group(conn, user, branch_id, patient, mode, override,
                           dto.get("clientRequestId"))
        consult = consult_context = fee_tax = procedure = procedure_context = None
        if consult_block is not None:
            consult, consult_context, fee_tax = _create_consult(
                conn, tenant, patient, consult_block, group["id"])
        if procedure_block is not None:
            procedure, procedure_context = _schedule(
                engine, conn, tenant, patient, procedure_block, group["id"], override)
        _enforce_timing(consult, procedure, mode)
        totals = _totals(consult, procedure)
        common_repo.save(conn, "booking_groups", group["id"], {"totalsSnapshot": totals})

    done = {"group": group, "patient": patient, "clinicName": clinic, "consult": consult,
            "consultContext": consult_context, "feeTax": fee_tax, "procedure": procedure,
            "procedureContext": procedure_context, "totals": totals}
    _bill(engine, user, done)
    if consult:
        appointment_notices.booked(engine, tenant, consult["appointmentId"], user.id)
    if procedure:
        _notify_sitting(engine, user, "booked", patient["fullName"], procedure)

    context = _context(done)
    _, message = _render(engine, tenant, context)
    with engine.begin() as conn:
        common_repo.save(conn, "booking_groups", group["id"], {"confirmationMessage": message})
    sent = False
    if dto.get("sendConfirmation"):
        try:
            _dispatch(engine, tenant, group["id"], context)
            sent = True
            with engine.begin() as conn:
                common_repo.mark_confirmation_sent(conn, group["id"])
        except Exception as error:  # noqa: BLE001
            logger.warning("Visit %s: confirmation dispatch failed: %s", group["reference"],
                           type(error).__name__)
    return _response(done, message, sent)


def _notify_edit(engine, user: User, done: dict, existing: dict, sitting: dict | None,
                 outcome: str | None) -> None:
    """The doctor hears of a moved consultation, the therapist of a changed sitting."""
    consult, procedure = done["consult"], done["procedure"]
    if consult and (consult["doctorId"] != existing["doctorId"]
                    or consult["appointmentDate"] != existing["appointmentDate"]
                    or (consult["startTime"] or "")[:5] != (existing["startTime"] or "")[:5]):
        appointment_notices.changed(
            engine, user.tenant_id, consult["appointmentId"], "edited", user.id,
            {k: existing[k] for k in ("doctorId", "appointmentDate", "startTime")})
    name = done["patient"]["fullName"]
    previous = sitting and {
        "scheduledCaseId": sitting["id"], "therapistId": sitting["doctorId"],
        "scheduledDate": sitting["scheduledDate"], "scheduledTime": sitting["scheduledTime"]}
    if previous and outcome in ("dropped", "replaced"):
        with engine.connect() as conn:
            catalog = repo.catalog_name(conn, sitting["procedureId"])
        _notify_sitting(engine, user, "cancelled", name,
                        {**previous, "procedureName": (catalog or {}).get("name") or "procedure"})
    if procedure and outcome in ("booked", "replaced"):
        _notify_sitting(engine, user, "booked", name, procedure)
    elif procedure and outcome == "updated" and (
            procedure["therapistId"] != previous["therapistId"]
            or procedure["scheduledDate"] != previous["scheduledDate"]
            or procedure["scheduledTime"][:5] != (previous["scheduledTime"] or "")[:5]):
        _notify_sitting(engine, user, "moved", name, procedure, previous)


def update(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    consult_block, procedure_block = dto.get("consult"), dto.get("procedure")
    if consult_block is None and procedure_block is None:
        raise bad_request("A visit must keep a consultation and/or a procedure. To drop the"
                          " whole visit, cancel it instead.")
    existing = writes._find(request, user, appointment_id)
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, existing["branchId"])
    writes.assert_visit_open(request, user, existing)
    writes.take_over_online_booking(request, user, existing["id"])
    if dto["patientId"] != existing["patientId"]:
        raise bad_request("The patient of a booking cannot be changed. Cancel it and book again"
                          " for the other patient.")
    with engine.connect() as conn:
        branch_id = _branches(conn, user, consult_block, procedure_block)
        sitting = visits._linked_sitting(conn, tenant, existing)
    live = existing["status"] not in ("cancelled", "no_show", "completed")
    drops_consult = consult_block is None and live
    drops_procedure = procedure_block is None and sitting is not None
    reason = (dto.get("cancelReason") or "").strip()
    if (drops_consult or drops_procedure) and not reason:
        raise bad_request("Give a reason for removing the consultation or the procedure from"
                          " this visit.")
    if consult_block is not None and not live:
        raise bad_request("A finished or dropped consultation cannot be edited.")
    mode = dto.get("timingMode") or "independent"
    override = bool(dto.get("gapOverride"))
    outcome = None

    with engine.begin() as conn:
        patient = _patient(conn, tenant, existing["patientId"])
        clinic = _clinic_name(conn, tenant)
        group = existing["bookingGroupId"] and common_repo.own(conn, "booking_groups", tenant,
                                                    existing["bookingGroupId"])
        group = {**(group or _new_group(conn, user, branch_id, patient, mode, override)),
                 "timingMode": mode}
        consult = consult_context = fee_tax = procedure = procedure_context = None
        if consult_block is not None:
            consult, consult_context, fee_tax = _update_consult(
                conn, tenant, existing, consult_block, group["id"])
        elif not existing["bookingGroupId"]:
            # Kept with the visit it now belongs to, even while being dropped.
            common_repo.save(conn, "appointments", existing["id"], {"bookingGroupId": group["id"]})
        if procedure_block is not None:
            same_kind = sitting is not None and (sitting["packageItemIndex"] is not None) == (
                procedure_block["kind"] == "package-sitting")
            if same_kind:
                procedure, procedure_context = _update_sitting(
                    engine, conn, tenant, sitting, procedure_block, group["id"])
                outcome = "updated"
            else:
                if sitting:
                    _cancel_sitting(conn, sitting)
                outcome = "replaced" if sitting else "booked"
                procedure, procedure_context = _schedule(
                    engine, conn, tenant, patient, procedure_block, group["id"], override)
        elif sitting:
            _cancel_sitting(conn, sitting)
            outcome = "dropped"
        _enforce_timing(consult, procedure, mode)
        totals = _totals(consult, procedure)
        common_repo.save(conn, "booking_groups", group["id"], {
            "timingMode": mode, "gapOverride": override, "totalsSnapshot": totals,
            "status": "partially_cancelled" if drops_consult or drops_procedure else "active"})

    done = {"group": group, "patient": patient, "clinicName": clinic, "consult": consult,
            "consultContext": consult_context, "feeTax": fee_tax, "procedure": procedure,
            "procedureContext": procedure_context, "totals": totals}
    if drops_consult:
        writes.set_status(request, user, existing["id"],
                          {"status": "cancelled", "cancellationReason": reason})
    _bill(engine, user, done)
    _, message = _render(engine, tenant, _context(done))
    _notify_edit(engine, user, done, existing, sitting, outcome)
    # The patient was told the previous version, so the new message is unsent.
    with engine.begin() as conn:
        common_repo.save(conn, "booking_groups", group["id"],
              {"confirmationMessage": message, "confirmationSentAt": None})
    return _response(done, message, False)
