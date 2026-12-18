"""Bookings, free slots and the save-time slot checks of procedure-rooms.service.ts."""

import math
import re
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.modules.procedure_rooms.repository import procedure_rooms_slots_repository as repo

BUSY_APPOINTMENT_STATUSES = ("scheduled", "confirmed", "checked_in", "in_consultation")
DEFAULT_TIME_ZONE = "Asia/Kolkata"
PAST_BOOKING_MESSAGE = "This time has already passed. Choose a time from now on."
NOT_FREE = "This slot is not available."


def today_utc() -> str:
    return datetime.now(UTC).date().isoformat()


def to_minutes(value: str) -> int | None:
    value = value.strip()
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", value, re.ASCII)
    if match and int(match[1]) < 24 and int(match[2]) < 60:
        return int(match[1]) * 60 + int(match[2])
    match = re.fullmatch(r"(\d{1,2}):(\d{2})\s*(AM|PM)", value, re.ASCII | re.IGNORECASE)
    if not match:
        return None
    hours, minutes, suffix = int(match[1]), int(match[2]), match[3].upper()
    if not 1 <= hours <= 12 or minutes >= 60:
        return None
    return (hours % 12 + (12 if suffix == "PM" else 0)) * 60 + minutes


def format_minutes(total: int) -> str:
    hours, minutes = divmod(total % 1440, 60)
    return f"{hours:02d}:{minutes:02d}"


def overlaps(windows, start: int, end: int) -> bool:
    return any(start < busy_end and end > busy_start for busy_start, busy_end in windows)


def clinic_now(conn: Connection, tenant_id: str) -> tuple[str, int]:
    """Today and the minute of the day in the clinic's own timezone."""
    zone = repo.clinic_timezone(conn, tenant_id)
    try:
        info = ZoneInfo((zone or "").strip() or DEFAULT_TIME_ZONE)
    except Exception:  # noqa: BLE001 - an unknown zone falls back to the default
        info = ZoneInfo(DEFAULT_TIME_ZONE)
    now = datetime.now(info)
    return now.date().isoformat(), now.hour * 60 + now.minute


def elapsed(day: str, start: int, now: tuple[str, int]) -> bool:
    day = day[:10]
    return day < now[0] or (day == now[0] and start < now[1])


def clinic_closed(conn: Connection, tenant_id: str, branch_id: str, day: str) -> bool:
    """The clinic-holiday rule, annual recurrence included (holiday-recurrence.sql.ts)."""
    return repo.is_clinic_closed(conn, tenant_id, branch_id, day)


# ── Bookings of rooms on a date ─────────────────────────────────────────────

def bookings_by_room(conn: Connection, tenant_id: str, rooms: list, day: str) -> dict:
    """`rooms` hold id and name. A case without a room id is matched by its label."""
    found = {str(r["id"]): [] for r in rooms}
    if not rooms:
        return found
    names = {r["name"].lower(): str(r["id"]) for r in rooms}
    rows = repo.room_cases(conn, tenant_id, day, list(found), [r["name"] for r in rooms])
    for row in rows:
        room_id = str(row["roomId"]) if row["roomId"] and str(row["roomId"]) in found else (
            names.get(row["roomLabel"].lower()) if row["roomLabel"] else None)
        if room_id:
            found[room_id].append(_booking(row))
    return found


def _booking(row) -> dict:
    start = to_minutes(row["scheduledTime"])
    end = None if start is None else start + max(row["duration"] or 0, 0)
    doctor = (f"{row['firstName']} {row['lastName']}".strip() if row["profile"]
              else row["email"] or "")
    return {
        "id": str(row["id"]),
        "roomId": str(row["roomId"]) if row["roomId"] else None,
        "roomLabel": row["roomName"] if row["roomName"] is not None else row["roomLabel"],
        "procedureId": str(row["procedureId"]),
        "procedureName": row["procedureName"] or "",
        "patientId": str(row["patientId"]),
        "patientName": row["patientName"] or "",
        "doctorId": str(row["doctorId"]),
        "doctorName": doctor,
        "date": row["scheduledDate"].isoformat(),
        "startTime": row["scheduledTime"] if start is None else format_minutes(start),
        "endTime": row["scheduledTime"] if end is None else format_minutes(end),
        "status": row["status"],
    }


# ── When people work and when they are taken ────────────────────────────────

def _epoch_day(day: str) -> int:
    return (date.fromisoformat(day[:10]) - date(1970, 1, 1)).days


def _runs_on(frequency: str | None, day: str, anchor: str | None) -> bool:
    try:
        occurrence = math.ceil(int(day[8:10]) / 7)
    except ValueError:
        occurrence = 0
    if frequency == "first_third":
        return occurrence in (1, 3)
    if frequency == "second_fourth":
        return occurrence in (2, 4)
    if frequency == "alternate" and anchor:
        return abs((_epoch_day(day) + 3) // 7 - (_epoch_day(anchor) + 3) // 7) % 2 == 0
    return True


def _weekday(day: str) -> str:
    try:
        return date.fromisoformat(day[:10]).strftime("%A")
    except ValueError:
        return "Invalid Date"


def timings(conn: Connection, tenant_id: str, staff_id: str, branch_id: str | None, day: str,
            session_types: tuple = ("Procedure",)) -> dict:
    """`windows` is None for someone who has set no sittings of these types at all."""
    on_leave = repo.is_on_leave(conn, tenant_id, staff_id, day)
    rows = repo.schedule_sessions(conn, tenant_id, staff_id, branch_id)
    weekday, has_timings = _weekday(day), False
    windows, breaks, taken = [], [], {}
    for row in rows:
        if row["session"] not in taken:
            taken[row["session"]] = False
            if row["type"] not in session_types or row["status"] != "active":
                continue
            has_timings = True
            anchor = row["anchor"].date().isoformat() if row["anchor"] else None
            if row["day"] != weekday or not _runs_on(row["frequency"], day, anchor):
                continue
            start, end = to_minutes(row["startTime"]), to_minutes(row["endTime"])
            if start is None or end is None or end <= start:
                continue
            windows.append((start, end))
            taken[row["session"]] = True
        if taken[row["session"]] and row["breakStart"] is not None:
            start, end = to_minutes(row["breakStart"]), to_minutes(row["breakEnd"])
            if start is not None and end is not None and end > start:
                breaks.append((start, end))
    return {"onLeave": on_leave, "windows": windows if has_timings else None, "breaks": breaks}


def busy_windows(conn: Connection, tenant_id: str, staff_id: str, day: str,
                 exclude_case: str | None = None, exclude_appointment: str | None = None) -> list:
    windows = []
    for row in repo.appointment_times(conn, tenant_id, staff_id, day,
                                      list(BUSY_APPOINTMENT_STATUSES)):
        start, end = to_minutes(row[1]), to_minutes(row[2])
        if str(row[0]) != exclude_appointment and start is not None and end is not None \
                and end > start:
            windows.append((start, end))
    # Performer or consultant: an Aesthetic Consultation holds both people.
    for row in repo.case_times(conn, tenant_id, staff_id, day):
        start = to_minutes(row[1])
        if str(row[0]) == exclude_case or start is None:
            continue
        booked = row[2] if row[2] is not None else row[3]
        windows.append((start, start + max(booked or 0, 0)))
    return windows


# ── Free-slot grids ─────────────────────────────────────────────────────────

def _slot(start: int, duration: int, reason: str | None) -> dict:
    return {
        "startTime": format_minutes(start), "endTime": format_minutes(start + duration),
        "durationMinutes": duration, "isAvailable": reason is None,
        "availableCount": 1 if reason is None else 0, "blockedReason": reason,
    }


def _steps(query: dict) -> tuple[int, int]:
    duration = max(int(query["durationMinutes"]), 5)
    interval = query.get("slotIntervalMinutes")
    return duration, max(int(duration if interval is None else interval), 5)


def find_room(conn: Connection, tenant_id: str, room_id: str):
    """By tenant alone, for checks that run without a caller's branch scope."""
    row = repo.find_room(conn, tenant_id, room_id)
    if not row:
        raise not_found("Procedure room not found")
    return row


def room_availability(conn: Connection, tenant_id: str, room, query: dict) -> dict:
    day = query["date"]
    duration, interval = _steps(query)
    turnaround = max(room["turnaroundTime"] or 0, 0)
    opening = to_minutes(room["operatingHours"]["start"])
    closing = to_minutes(room["operatingHours"]["end"])
    room_id = str(room["id"])
    branch_id = str(room["branchId"]) if room["branchId"] else None
    therapist = query.get("therapistId")

    room_busy = []
    for booking in bookings_by_room(conn, tenant_id, [room], day)[room_id]:
        if booking["id"] == query.get("excludeScheduledCaseId"):
            continue
        start, end = to_minutes(booking["startTime"]), to_minutes(booking["endTime"])
        if start is not None and end is not None and end > start:
            room_busy.append((start - turnaround, end + turnaround))

    therapist_busy, working = [], {"onLeave": False, "windows": None, "breaks": []}
    if therapist:
        therapist_busy = busy_windows(conn, tenant_id, therapist, day,
                                      query.get("excludeScheduledCaseId"),
                                      query.get("excludeAppointmentId"))
        working = timings(conn, tenant_id, therapist, branch_id or query.get("branchId"), day)
    closed = bool(branch_id) and clinic_closed(conn, tenant_id, branch_id, day)

    ranges = []
    if opening is not None and closing is not None:
        if not therapist:
            ranges.append((opening, closing))
        else:
            for first, last in working["windows"] or []:
                start, end = max(first, opening), min(last, closing)
                if end > start:
                    ranges.append((start, end))

    now = clinic_now(conn, tenant_id)
    slots = []
    for first, last in ranges:
        for start in range(first, last - duration + 1, interval):
            end = start + duration
            outside = working["windows"] is not None and (
                not any(start >= a and end <= b for a, b in working["windows"])
                or overlaps(working["breaks"], start, end))
            reason = (
                "clinic-closed" if closed
                else "elapsed" if elapsed(day, start, now)
                else "therapist-on-leave" if working["onLeave"]
                else "reserved" if overlaps(room_busy, start, end)
                else "therapist-off" if outside
                else "therapist-busy" if overlaps(therapist_busy, start, end)
                else None)
            slots.append(_slot(start, duration, reason))
    return {
        "roomId": room_id, "roomLabel": room["name"], "branchId": branch_id, "date": day,
        "durationMinutes": duration, "slotIntervalMinutes": interval,
        "turnaroundTime": turnaround, "therapistId": therapist,
        "therapistHasTimings": working["windows"] is not None if therapist else None,
        "operatingHours": {"start": room["operatingHours"]["start"],
                           "end": room["operatingHours"]["end"]},
        "slots": slots,
    }


def staff_availability(conn: Connection, tenant_id: str, query: dict) -> dict:
    """Slots for one person; a consultation's optional therapist must be free too."""
    day, role, staff, branch = query["date"], query["role"], query["staffId"], query["branchId"]
    duration, interval = _steps(query)
    therapist = query.get("therapistId")
    if role != "consultant" or therapist == staff:
        therapist = None
    case, appointment = query.get("excludeScheduledCaseId"), query.get("excludeAppointmentId")

    own = timings(conn, tenant_id, staff, branch, day,
                  ("OPD", "Procedure") if role == "consultant" else ("Procedure",))
    busy = busy_windows(conn, tenant_id, staff, day, case, appointment)
    other = timings(conn, tenant_id, therapist, branch, day) if therapist else None
    other_busy = (busy_windows(conn, tenant_id, therapist, day, case, appointment)
                  if therapist else [])
    closed = clinic_closed(conn, tenant_id, branch, day)

    prefix = "consultant" if role == "consultant" else "therapist"
    now = clinic_now(conn, tenant_id)
    slots = []
    for first, last in own["windows"] or []:
        for start in range(first, last - duration + 1, interval):
            end = start + duration
            # A therapist without timings of their own is not held to any.
            other_off = bool(other) and other["windows"] is not None and (
                not any(start >= a and end <= b for a, b in other["windows"])
                or overlaps(other["breaks"], start, end))
            reason = (
                "clinic-closed" if closed
                else "elapsed" if elapsed(day, start, now)
                else f"{prefix}-on-leave" if own["onLeave"]
                else f"{prefix}-off" if overlaps(own["breaks"], start, end)
                else f"{prefix}-busy" if overlaps(busy, start, end)
                else "therapist-on-leave" if other and other["onLeave"]
                else "therapist-off" if other_off
                else "therapist-busy" if overlaps(other_busy, start, end)
                else None)
            slots.append(_slot(start, duration, reason))
    return {
        "staffId": staff, "role": role, "therapistId": therapist, "branchId": branch,
        "date": day, "durationMinutes": duration, "slotIntervalMinutes": interval,
        "staffHasTimings": own["windows"] is not None, "slots": slots,
    }


# ── Save-time checks (used by procedure-workflow) ───────────────────────────

def assert_procedure_slot_bookable(
        engine: Engine, tenant_id: str, *, room_id: str, day: str, start_time: str,
        duration_minutes: int, branch_id: str | None = None, therapist_id: str | None = None,
        exclude_case_id: str | None = None, exclude_appointment_id: str | None = None) -> None:
    with engine.connect() as conn:
        room = find_room(conn, tenant_id, room_id)
        grid = room_availability(conn, tenant_id, room, {
            "branchId": branch_id, "therapistId": therapist_id, "date": day,
            "durationMinutes": duration_minutes, "slotIntervalMinutes": 5,
            "excludeScheduledCaseId": exclude_case_id,
            "excludeAppointmentId": exclude_appointment_id,
        })
    start = start_time[:5]
    label = grid["roomLabel"]
    if grid["therapistHasTimings"] is False:
        raise bad_request("The therapist has no procedure timings. Set them in their staff"
                          " record (Edit Staff › Booking setup).")
    slot = next((s for s in grid["slots"] if s["startTime"] == start), None)
    if not slot and therapist_id:
        raise bad_request(
            f"{start} is outside the therapist's procedure timings or {label}'s hours.")
    if not slot:
        hours = grid["operatingHours"]
        raise bad_request(f"{start} is outside {label}'s hours ({hours['start']}–"
                          f"{hours['end']}) for a {grid['durationMinutes']}-minute procedure.")
    if slot["isAvailable"]:
        return
    raise bad_request({
        "clinic-closed": "The clinic is closed on the selected date.",
        "therapist-on-leave": "The therapist is on leave on the selected date.",
        "reserved": f"{label} is already booked at {start}.",
        "therapist-off": f"{start} is outside the therapist's procedure timings.",
        "therapist-busy": f"The therapist is already booked at {start}.",
        "elapsed": PAST_BOOKING_MESSAGE,
    }.get(slot["blockedReason"], NOT_FREE))


def assert_staff_slot_bookable(
        engine: Engine, tenant_id: str, *, staff_id: str, role: str, branch_id: str, day: str,
        start_time: str, duration_minutes: int, therapist_id: str | None = None,
        exclude_case_id: str | None = None, exclude_appointment_id: str | None = None) -> None:
    with engine.connect() as conn:
        grid = staff_availability(conn, tenant_id, {
            "staffId": staff_id, "role": role, "therapistId": therapist_id,
            "branchId": branch_id, "date": day, "durationMinutes": duration_minutes,
            "slotIntervalMinutes": 5, "excludeScheduledCaseId": exclude_case_id,
            "excludeAppointmentId": exclude_appointment_id,
        })
    who = "consultant" if role == "consultant" else "therapist"
    start = start_time[:5]
    if not grid["staffHasTimings"]:
        raise bad_request(f"The {who} has no timings. Set them in their staff record"
                          " (Edit Staff › Booking setup).")
    slot = next((s for s in grid["slots"] if s["startTime"] == start), None)
    if not slot:
        raise bad_request(f"{start} is outside the {who}'s timings for a"
                          f" {grid['durationMinutes']}-minute sitting.")
    if slot["isAvailable"]:
        return
    raise bad_request({
        "clinic-closed": "The clinic is closed on the selected date.",
        "elapsed": PAST_BOOKING_MESSAGE,
        "consultant-on-leave": "The consultant is on leave on the selected date.",
        "consultant-off": f"{start} is outside the consultant's timings.",
        "consultant-busy": f"The consultant is already booked at {start}.",
        "therapist-on-leave": "The therapist is on leave on the selected date.",
        "therapist-off": f"{start} is outside the therapist's procedure timings.",
        "therapist-busy": f"The therapist is already booked at {start}.",
    }.get(slot["blockedReason"], NOT_FREE))
