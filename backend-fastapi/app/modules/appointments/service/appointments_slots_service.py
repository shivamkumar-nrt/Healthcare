"""Doctor schedules: which sittings run on a date, their slots, and whether one can be booked."""

import math
from datetime import date

from sqlalchemy.engine import Connection

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, forbidden, not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_slots_repository as repo
from app.modules.appointments.entity.appointments_entity import ACTIVE, clock, minutes_of

_DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_FREQUENCY = {"first_third": "1st & 3rd", "second_fourth": "2nd & 4th", "alternate": "alternate"}
_NO_SCHEDULE = "No active schedule found for the selected doctor and branch."


def day_name(value: str) -> str:
    return _DAYS[date.fromisoformat(value[:10]).weekday()]


def _week(value: str) -> int:
    return (date.fromisoformat(value[:10]).toordinal() - date(1970, 1, 1).toordinal() + 3) // 7


def runs_on(frequency, iso: str, anchor: str | None) -> bool:
    occurrence = math.ceil(int(iso[8:10]) / 7)
    if frequency == "first_third":
        return occurrence in (1, 3)
    if frequency == "second_fourth":
        return occurrence in (2, 4)
    if frequency == "alternate" and anchor:
        return abs(_week(iso) - _week(anchor)) % 2 == 0
    return True


def _doctor_is_assigned(conn, tenant_id: str, doctor_id: str, branch_id: str) -> None:
    """assertDoctorAssignedToBranch."""
    user = repo.staff_with_role(conn, tenant_id, doctor_id)
    if not user:
        raise not_found("Doctor not found")
    role = (user["role"] or "").strip().lower()
    if not ("doctor" in role or role in db.CLINICIAN_ROLES):
        return
    assigned = repo.branch_assignment(conn, doctor_id, branch_id)
    if not assigned:
        profile = repo.profile_branch(conn, doctor_id)
        if not profile or profile["branchId"] != branch_id:
            raise forbidden("Doctor is not assigned to this branch")


def assert_doctor_assigned(conn, tenant_id: str, doctor_id: str, branch_id: str) -> None:
    _doctor_is_assigned(conn, tenant_id, doctor_id, branch_id)


def resolve_doctor(conn, tenant_id: str, doctor_id: str) -> dict:
    """An active member of staff who can receive appointments."""
    found = repo.active_staff(conn, tenant_id, doctor_id)
    if not found:
        raise not_found("Doctor not found")
    doctor = db.users(conn, [doctor_id])[doctor_id]
    role = repo.role_name(conn, doctor["roleId"]) if doctor["roleId"] else None
    name = ((role or {}).get("name") or "").lower()
    profile = doctor["profile"] or {}
    clinician = bool(profile.get("departmentId") and (
        (profile.get("specialization") or "").strip() or (profile.get("licenseNo") or "").strip()
        or profile.get("consultationFee") is not None))
    if not ("doctor" in name or "admin" in name or name.strip() in db.CLINICIAN_ROLES
            or clinician):
        raise bad_request("Only doctor or admin staff can receive appointments.")
    return doctor


def resolve_active(conn, tenant_id: str, table: str, row_id: str, label: str) -> dict:
    row = repo.active_row(conn, tenant_id, table, row_id)
    if not row:
        raise not_found(f"{label} not found")
    return row


def find_schedule(conn, tenant_id: str, doctor_id: str, branch_id: str) -> dict:
    schedule = repo.schedule_of(conn, tenant_id, doctor_id, branch_id)
    if not schedule:
        raise not_found(_NO_SCHEDULE)
    sessions = repo.schedule_sessions(conn, schedule["id"])
    breaks = db.grouped(conn, "schedule_session_breaks", "sessionId", [s["id"] for s in sessions],
                        ' ORDER BY "createdAt", id')
    for session in sessions:
        session["breaks"] = breaks.get(session["id"], [])
    schedule["sessions"] = sessions
    return schedule


def on_leave(conn, tenant_id: str, doctor_id: str, day: str) -> bool:
    return bool(repo.leave_hit(conn, tenant_id, doctor_id, day))


def clinic_closed(conn, tenant_id: str, branch_id: str, day: str) -> bool:
    """A holiday covering the date; a yearly one is projected onto this year and last."""
    return bool(repo.holiday_hit(conn, tenant_id, branch_id, day))


def _break_hit(start: int, end: int, breaks: list) -> dict | None:
    return next((b for b in breaks if start < minutes_of(b["endTime"])
                 and end > minutes_of(b["startTime"])), None)


def _elapsed(day: str, start: int, now: tuple[str, int]) -> bool:
    today, minutes = now
    return day < today or (day == today and start < minutes)


def elapsed(conn, tenant_id: str, day: str, start_time: str) -> bool:
    return _elapsed(day, minutes_of(start_time),
                    db.zoned_now(db.time_zone(conn, tenant_id)))


def select_session(sessions: list, day: str, visit_type: str, start_time: str, iso: str,
                   anchor: str | None) -> dict:
    start = minutes_of(start_time)
    today = [s for s in sessions if s["day"] == day and s["status"] == "active"]
    if not today:
        raise bad_request(f"Selected doctor does not consult on {day}.")
    running = [s for s in today if runs_on(s.get("frequency"), iso, anchor)]
    if not running:
        kinds = ", ".join(dict.fromkeys(_FREQUENCY.get(s.get("frequency"), "some")
                                        for s in today))
        raise bad_request(f"Selected doctor consults only on {kinds} {day}s, not on this one.")
    typed = [s for s in running if s["type"] == visit_type]
    if not typed:
        offered = ", ".join(dict.fromkeys(s["type"] for s in running))
        raise bad_request(f"Selected doctor runs no {visit_type} session on {day}"
                          f" (available: {offered}).")
    within = [s for s in typed if start >= minutes_of(s["startTime"])
              and start + s["slotDuration"] <= minutes_of(s["endTime"])]
    if not within:
        windows = ", ".join(f"{s['startTime']}-{s['endTime']}" for s in typed)
        raise bad_request(f"{start_time} is outside the doctor's {visit_type} hours on {day}"
                          f" ({windows}).")
    session = next((s for s in within
                    if (start - minutes_of(s["startTime"])) % s["slotDuration"] == 0), None)
    if not session:
        lengths = ", ".join(dict.fromkeys(str(s["slotDuration"]) for s in within))
        raise bad_request(f"{start_time} does not fall on a slot boundary for this session"
                          f" ({lengths}-minute slots).")
    hit = _break_hit(start, start + session["slotDuration"], session["breaks"])
    if hit:
        raise bad_request(f"{start_time} falls in the doctor's break"
                          f" ({hit['startTime']}-{hit['endTime']}).")
    return session


def resolve_slot(conn: Connection, tenant_id: str, *, day: str, start_time: str, doctor_id: str,
                 branch_id: str, visit_type: str, department_id: str, exclude: str | None = None,
                 upcoming: bool = True, clinic_open: bool = True,
                 duration: int | None = None) -> tuple[dict, dict, str]:
    """(schedule, session, end time). Takes the slot's lock when `conn` is a transaction."""
    if on_leave(conn, tenant_id, doctor_id, day):
        raise bad_request("Selected doctor is on leave for the selected date.")
    if clinic_open and clinic_closed(conn, tenant_id, branch_id, day):
        raise bad_request("The clinic is closed on the selected date.")
    schedule = find_schedule(conn, tenant_id, doctor_id, branch_id)
    if schedule["departmentId"] != department_id:
        raise bad_request("Selected department does not match the doctor schedule for this branch.")
    sessions = schedule["sessions"]
    if duration:  # The length chosen at the desk has to fit the sitting's own grid.
        sessions = [{**item, "slotDuration": duration} for item in sessions]
    chosen = select_session(sessions, day_name(day), visit_type, start_time, day,
                            (schedule["createdAt"] or "")[:10] or None)
    session = next(item for item in schedule["sessions"] if item["id"] == chosen["id"])
    end_time = clock(minutes_of(start_time) + (duration or session["slotDuration"]))
    if upcoming and elapsed(conn, tenant_id, day, start_time):
        raise bad_request("Requested slot has already passed. Select an upcoming slot.")
    repo.lock_slot(conn, f"appointment-slot:{tenant_id}:{doctor_id}:{day}")
    params = {"tenant": tenant_id, "day": day, "doctor": doctor_id, "start": start_time,
              "end": end_time, "active": list(ACTIVE)}
    excluded = ""
    if exclude:
        params["exclude"] = exclude
        excluded = " AND id != :exclude"
    count = repo.slot_count(conn, params, excluded)
    if count >= session["maxPatientsPerSlot"]:
        raise bad_request("Requested slot is already full for this doctor session.")
    return schedule, session, end_time


def booked_windows(conn, tenant_id: str, doctor_id: str, day: str, exclude: str | None) -> list:
    params = {"tenant": tenant_id, "doctor": doctor_id, "day": day, "active": list(ACTIVE)}
    excluded = ""
    if exclude:
        params["exclude"] = exclude
        excluded = " AND id != :exclude"
    windows = [(minutes_of(r["startTime"]), minutes_of(r["endTime"]))
               for r in repo.booked_appointments(conn, params, excluded)]
    for row in repo.booked_procedures(conn, params):
        start = minutes_of(row["start"])
        windows.append((start, start + int(row["minutes"] or 0)))
    return [(a, b) for a, b in windows if b > a]


def availability(conn, user: User, dto: dict) -> dict:
    tenant, doctor, branch = user.tenant_id, dto["doctorId"], dto["branchId"]
    day = dto["appointmentDate"][:10]
    assert_branch_allowed(conn, user, branch)
    _doctor_is_assigned(conn, tenant, doctor, branch)
    resolve_doctor(conn, tenant, doctor)
    resolve_active(conn, tenant, "branches", branch, "Branch")
    schedule = find_schedule(conn, tenant, doctor, branch)
    visit_type = dto.get("visitType") or "OPD"
    slots = day_slots(conn, tenant, schedule, doctor, branch, day, visit_type,
                      dto.get("excludeAppointmentId"), dto.get("durationMinutes"))
    for slot in slots:
        slot["appointmentDate"] = dto["appointmentDate"]
    return {"doctorId": doctor, "branchId": branch,
            "appointmentDate": dto["appointmentDate"], "visitType": visit_type, "slots": slots}


def day_slots(conn, tenant: str, schedule: dict, doctor: str, branch: str, day: str,
              visit_type: str, exclude: str | None = None, length: int | None = None) -> list:
    """The slot grid of the sittings that run on the date."""
    sessions = []
    if not on_leave(conn, tenant, doctor, day) and not clinic_closed(conn, tenant, branch, day):
        anchor = (schedule["createdAt"] or "")[:10] or None
        sessions = [s for s in schedule["sessions"]
                    if s["day"] == day_name(day) and s["type"] == visit_type
                    and s["status"] == "active" and runs_on(s.get("frequency"), day, anchor)]
    booked = booked_windows(conn, tenant, doctor, day, exclude) if sessions else []
    now = db.zoned_now(db.time_zone(conn, tenant))
    slots = []
    for session in sessions:
        step = length or session["slotDuration"]
        current, end = minutes_of(session["startTime"]), minutes_of(session["endTime"])
        while step > 0 and current + step <= end:
            finish = current + step
            if not _break_hit(current, finish, session["breaks"]):
                count = sum(current < b and finish > a for a, b in booked)
                free = max(session["maxPatientsPerSlot"] - count, 0)
                slots.append({
                    "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
                    "appointmentDate": day, "startTime": clock(current),
                    "endTime": clock(finish), "visitType": session["type"], "bookedCount": count,
                    "maxPatientsPerSlot": session["maxPatientsPerSlot"], "availableCount": free,
                    "isAvailable": free > 0 and not _elapsed(day, current, now)})
            current += step
    return sorted(slots, key=lambda s: s["startTime"])
