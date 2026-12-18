"""Doctor notes, service lines, repeating courses and follow-up booking."""

import calendar
import json
import logging
from datetime import date, timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_extras_repository as repo
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.appointments.service.appointments_writes_service import _branch, _engine, _find, _log, _update

logger = logging.getLogger("klinivate")


def doctor_note(request: Request, user: User, appointment_id: str, dto: dict) -> dict | None:
    appointment = _find(request, user, appointment_id)
    writes.assert_consultation_open(appointment)
    _branch(request, user, appointment["branchId"])
    writes.take_over_online_booking(request, user, appointment["id"])
    items = [item.strip() for item in dto.get("items") or [] if item.strip()]
    key = {"tenant": user.tenant_id, "id": appointment["id"], "author": user.id}
    with _engine(request).begin() as conn:
        existing = repo.own_note(conn, key)
        if not items:
            if existing:
                repo.delete_note(conn, existing["id"])
            return None
        wanted = [i for i in dict.fromkeys(dto.get("sharedWithUserIds") or []) if i != user.id]
        known = {r["id"] for r in repo.tenant_user_ids(conn, user.tenant_id, wanted)
                 } if wanted else set()
        values = {"items": json.dumps(items),
                  "shared": json.dumps([i for i in wanted if i in known])}
        if existing:
            note_id = existing["id"]
            repo.update_note(conn, {**values, "id": note_id})
        else:
            note_id = repo.insert_note(
                conn, {**values, "tenant": user.tenant_id, "appointment": appointment["id"],
                       "patient": appointment["patientId"], "author": user.id})
        note = repo.note_by_id(conn, note_id)
    return {**note, "createdAt": db.wall_clock(note["createdAt"]),
            "updatedAt": db.wall_clock(note["updatedAt"])}


# -- service lines -----------------------------------------------------------

def _editable(request, user, appointment_id: str) -> None:
    appointment = _find(request, user, appointment_id)
    writes.assert_visit_open(request, user, appointment)
    _branch(request, user, appointment["branchId"])
    writes.take_over_online_booking(request, user, appointment["id"])


def _charge(request, user, appointment_id: str, change: str, line: dict) -> None:
    try:
        invoicing.sync_service_charge(_engine(request), user, appointment_id, change, line)
    except Exception as error:  # the service line stands without the bill
        logger.warning("Could not update the bill for appointment %s: %s", appointment_id,
                       type(error).__name__)


def _lines(request, user, appointment_id: str) -> list:
    with _engine(request).connect() as conn:
        return reads.services(conn, user, appointment_id)


def add_service(request: Request, user: User, appointment_id: str, dto: dict) -> list:
    _editable(request, user, appointment_id)
    name = (dto.get("name") or "").strip()
    price = dto.get("unitPrice") or 0
    source, catalog_id = "custom", None
    with _engine(request).begin() as conn:
        if dto.get("procedureCatalogId"):
            procedure = repo.catalog_service(conn, user.tenant_id, dto["procedureCatalogId"])
            if not procedure:
                raise not_found("Selected service was not found.")
            if not procedure["isActive"]:
                raise bad_request("Selected service is no longer offered and cannot be added.")
            source, catalog_id, name = "procedure", procedure["id"], procedure["name"]
            price = dto.get("unitPrice")
            price = float(procedure["baseCost"] or 0) if price is None else price
        if not name:
            raise bad_request("A service name is required.")
        quantity = 1 if dto.get("quantity") is None else int(dto["quantity"])
        key = {"tenant": user.tenant_id, "id": appointment_id}
        count = repo.service_line_count(conn, key)
        repo.insert_service(conn, {
            **key, "source": source, "catalog": catalog_id, "name": name, "quantity": quantity,
            "price": round(price, 2), "amount": round(price * quantity, 2), "position": count})
        _log(conn, request, user, "UPDATE", appointment_id, None,
             {"operation": "service-added", "name": name, "quantity": quantity,
              "unitPrice": db.number(price)})
    _charge(request, user, appointment_id, "added",
            {"name": name, "quantity": quantity, "unitPrice": price,
             "procedureCatalogId": catalog_id})
    return _lines(request, user, appointment_id)


def remove_service(request: Request, user: User, appointment_id: str, service_id: str) -> list:
    _editable(request, user, appointment_id)
    with _engine(request).begin() as conn:
        line = repo.service_line(conn, user.tenant_id, appointment_id, service_id)
        if not line:
            raise not_found("Service line was not found.")
        repo.delete_service(conn, service_id)
        _log(conn, request, user, "UPDATE", appointment_id,
             {"name": line["name"], "amount": f"{float(line['amount']):.2f}"},
             {"operation": "service-removed"})
    _charge(request, user, appointment_id, "removed", line)
    return _lines(request, user, appointment_id)


# -- repeating course --------------------------------------------------------

def series_dates(start: str, frequency: str, interval: int, occurrences: int) -> list[str]:
    first = date.fromisoformat(start[:10])
    dates = []
    for index in range(occurrences):
        if frequency == "monthly":
            offset = first.month - 1 + index * interval
            year, month = first.year + offset // 12, offset % 12 + 1
            day = date(year, month, min(first.day, calendar.monthrange(year, month)[1]))
        else:
            step = 7 * interval if frequency == "weekly" else interval
            day = first + timedelta(days=index * step)
        dates.append(day.isoformat())
    return dates


_COPIED = ("patientId", "doctorId", "departmentId", "branchId", "startTime", "reason", "notes",
           "resourceId")


def series(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    appointment = _find(request, user, appointment_id)
    writes.assert_visit_open(request, user, appointment)
    _branch(request, user, appointment["branchId"])
    if appointment["seriesId"]:
        raise bad_request("This appointment is already part of a repeating course.")
    if appointment["status"] in ("cancelled", "no_show"):
        raise bad_request("A dropped appointment cannot start a repeating course.")
    interval = int(dto["interval"]) if dto.get("interval") is not None else 1
    dates = series_dates(appointment["appointmentDate"], dto["frequency"], interval,
                         int(dto["occurrences"]))
    with engine.begin() as conn:
        series_id = repo.insert_series(conn, {
            "tenant": tenant, "patient": appointment["patientId"],
            "branch": appointment["branchId"], "frequency": dto["frequency"],
            "interval": interval, "count": len(dates), "start": dates[0], "end": dates[-1],
            "user": user.id})
        _update(conn, appointment["id"], {"seriesId": series_id, "seriesIndex": 1})
    created, skipped = [appointment["appointmentDate"]], []
    for day in dates[1:]:
        try:
            with engine.begin() as conn:
                schedule, session, end_time = slots.resolve_slot(
                    conn, tenant, day=day, start_time=appointment["startTime"],
                    doctor_id=appointment["doctorId"], branch_id=appointment["branchId"],
                    visit_type=appointment["visitType"],
                    department_id=appointment["departmentId"])
                repo.insert_appointment(conn, {
                    **{k: appointment[k] for k in _COPIED},
                    "tenantId": tenant, "scheduleId": schedule["id"],
                    "scheduleSessionId": session["id"], "appointmentDate": day,
                    "endTime": end_time, "visitType": session["type"], "status": "scheduled",
                    "seriesId": series_id, "seriesIndex": len(created) + 1,
                    "tokenNumber": writes.allocate_token(
                        conn, tenant, appointment["branchId"], day, session["type"]),
                })
            created.append(day)
        except ApiError as error:
            skipped.append({"date": day, "reason": error.message})
        except Exception as error:  # one bad date must not sink the course
            logger.warning("series occurrence failed: %s", type(error).__name__)
            skipped.append({"date": day, "reason": "That date could not be booked."})
    with engine.begin() as conn:
        if len(created) != len(dates):
            repo.shrink_series(conn, {"count": len(created), "end": created[-1],
                                      "id": series_id})
        _log(conn, request, user, "UPDATE", appointment["id"], None,
             {"operation": "series-created", "seriesId": series_id,
              "frequency": dto["frequency"], "interval": interval, "requested": len(dates),
              "created": len(created), "skipped": len(skipped)})
    return {"seriesId": series_id, "created": created, "skipped": skipped}


# -- follow-ups --------------------------------------------------------------

def _follow_up_slot(conn, tenant: str, source: dict, day: str, time: str | None,
                    exclude: str | None) -> tuple:
    """(schedule, session, start, end): the asked time, else the day's first free slot."""
    start = time or source["startTime"]
    try:
        with conn.begin_nested():
            schedule, session, end_time = slots.resolve_slot(
                conn, tenant, day=day, start_time=start, doctor_id=source["doctorId"],
                branch_id=source["branchId"], visit_type=source["visitType"],
                department_id=source["departmentId"], exclude=exclude)
        return schedule, session, start, end_time
    except ApiError:
        if time:
            raise bad_request("Selected follow-up time is not available for the selected date.")
    schedule = slots.find_schedule(conn, tenant, source["doctorId"], source["branchId"])
    grid = slots.day_slots(
        conn, tenant, schedule, source["doctorId"], source["branchId"], day,
        source["visitType"], exclude
    ) if schedule["departmentId"] == source["departmentId"] else []
    free = next((s for s in grid if s["isAvailable"]), None)
    if not free:
        raise bad_request("No slot is available for the selected follow-up date.")
    session = next(s for s in schedule["sessions"] if s["id"] == free["scheduleSessionId"])
    return schedule, session, free["startTime"], free["endTime"]


def _follow_up_reason(source: dict) -> str:
    reason = (source["reason"] or "").strip()
    if not reason:
        return "Follow-up visit"
    return reason if "follow-up" in reason.lower() else f"Follow-up: {reason}"[:1000]


def _follow_up_notes(prescription: dict) -> str | None:
    own = (prescription["additionalNotes"] or "").strip()
    if own:
        return own
    tests, monitoring = prescription["followUpTests"], prescription["followUpMonitoring"]
    details = [f"Tests: {', '.join(tests)}" if tests else None,
               f"Monitoring: {', '.join(monitoring)}" if monitoring else None]
    return "\n".join(filter(None, details)) or None


def _live(conn, tenant: str, appointment_id) -> dict | None:
    row = appointment_id and repo.live_appointment_id(conn, tenant, appointment_id)
    return mapper.load(conn, [row["id"]])[0] if row else None


def _book_follow_up(conn, tenant: str, source: dict, prescription: dict) -> str:
    existing = _live(conn, tenant, prescription["followUpAppointmentId"])
    day = prescription["followUpDate"]
    schedule, session, start, end_time = _follow_up_slot(
        conn, tenant, source, day, prescription["followUpTime"], existing and existing["id"])
    values = {
        **{k: source[k] for k in ("patientId", "doctorId", "departmentId", "branchId")},
        "tenantId": tenant, "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
        "rescheduledFromAppointmentId": source["id"], "appointmentDate": day,
        "startTime": start, "endTime": end_time, "visitType": session["type"],
        "status": "scheduled", "reason": _follow_up_reason(source),
        "notes": _follow_up_notes(prescription),
        "tokenNumber": writes.allocate_token(conn, tenant, source["branchId"], day,
                                             session["type"], existing and existing["id"]),
    }
    if not existing:
        return repo.insert_appointment(conn, values)
    changed = {k: v for k, v in values.items() if v != existing[k]}
    if changed:
        _update(conn, existing["id"], changed)
    return existing["id"]


_SAVED = ("followUpDate", "followUpTime", "followUpStatus", "followUpAppointmentId")


def follow_up(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).begin() as conn:
        key = {"tenant": tenant, "id": appointment_id}
        prescription = (repo.prescription_by(conn, "followUpAppointmentId", key)
                        or repo.prescription_by(conn, "appointmentId", key))
        source = _live(conn, tenant, prescription and prescription["appointmentId"])
        if not source or not prescription["followUpDate"]:
            raise not_found("Appointment follow-up not found")
        before = dict(prescription)
        if "followUpDate" in dto:
            old_date, old_status = before["followUpDate"], before["followUpStatus"]
            new_date = dto["followUpDate"] and dto["followUpDate"][:10]
            prescription["followUpDate"] = new_date
            prescription["followUpStatus"] = (
                None if not new_date else "scheduled" if not old_date
                else "rescheduled" if old_date != dto["followUpDate"] else old_status or "scheduled")
            if not new_date:
                prescription["followUpTime"] = None
        if "followUpTime" in dto:
            prescription["followUpTime"] = dto["followUpTime"] or None
        if "status" in dto:
            if not prescription["followUpDate"]:
                raise bad_request("Follow-up date is not set.")
            prescription["followUpStatus"] = dto["status"]
        if not prescription["followUpDate"]:
            raise bad_request("Follow-up date is required.")
        if "followUpDate" in dto or "followUpTime" in dto:
            prescription["followUpAppointmentId"] = _book_follow_up(conn, tenant, source,
                                                                    prescription)
        booked = prescription["followUpAppointmentId"]
        if ("status" in dto and booked
                and prescription["followUpStatus"] in ("completed", "cancelled", "no_show")):
            repo.set_appointment_status(conn, {
                "status": prescription["followUpStatus"], "id": booked, "tenant": tenant})
        changed = {k: prescription[k] for k in _SAVED if prescription[k] != before[k]}
        if changed:
            repo.update_prescription(conn, changed, prescription["id"])
        source = _live(conn, tenant, source["id"])
        # NestJS saves with its empty relation still loaded, which blanks the id on the entity:
        # the reply to the first booking does not show the new visit.
        shown = _live(conn, tenant, booked) if before["followUpAppointmentId"] else None
        return mapper.follow_up_item(source, shown, prescription)
