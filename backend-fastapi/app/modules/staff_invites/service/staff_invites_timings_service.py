"""The onboarding form's weekly timings, written as the consultation schedule.
Port of staff-schedule.ts (planStaffSchedule, syncStaffSchedule)."""

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.modules.staff_invites.repository import staff_invites_timings_repository as repo

_NAMES = ("morning", "evening")


def _minutes(value: str) -> int:
    hours, minutes = value.split(":")
    return int(hours) * 60 + int(minutes)


def _types(kind) -> tuple:
    if kind == "Both":
        return ("OPD", "Procedure")
    return ("Procedure",) if kind == "Procedure" else ("OPD",)


def plan(schedule: dict) -> list[dict]:
    """Checks a week of timings and turns it into sessions, or names the day at fault."""
    seen, planned = set(), []
    slot = int(schedule["slotMinutes"])
    for day in schedule["days"]:
        name = day["day"]
        if name in seen:
            raise bad_request(f"{name} appears twice in the timings.")
        seen.add(name)
        if not day["isWorking"] or not day["sessions"]:
            continue
        sittings = sorted((
            {"name": _NAMES[i] if i < len(_NAMES) else f"sitting {i + 1}",
             "startTime": s["startTime"], "endTime": s["endTime"], "types": _types(s.get("type")),
             "start": _minutes(s["startTime"]), "end": _minutes(s["endTime"]), "breaks": []}
            for i, s in enumerate(day["sessions"])), key=lambda s: s["start"])
        for s in sittings:
            if s["end"] <= s["start"]:
                raise bad_request(f"{name}: the {s['name']} sitting must end after it starts.")
            if s["end"] - s["start"] < slot:
                raise bad_request(
                    f"{name}: the {s['name']} sitting ({s['startTime']}–{s['endTime']}) is"
                    f" shorter than one {slot}-minute slot.")
        if any(b["start"] < a["end"] for a, b in zip(sittings, sittings[1:])):
            raise bad_request(f"{name}: the morning and evening sittings overlap.")
        breaks = sorted(
            ({**b, "start": _minutes(b["startTime"]), "end": _minutes(b["endTime"])}
             for b in day.get("breaks") or []), key=lambda b: b["start"])
        for index, item in enumerate(breaks):
            if item["end"] <= item["start"]:
                raise bad_request(f"{name}: the break must end after it starts.")
            if index and item["start"] < breaks[index - 1]["end"]:
                raise bad_request(f"{name}: two breaks overlap.")
        for item in breaks:
            owner = next((s for s in sittings
                          if item["start"] >= s["start"] and item["end"] <= s["end"]), None)
            if not owner:
                raise bad_request(f"{name}: the break {item['startTime']}–{item['endTime']}"
                                  " must sit inside a sitting.")
            owner["breaks"].append({
                "type": item.get("type") or "lunch", "startTime": item["startTime"],
                "endTime": item["endTime"], "note": (item.get("note") or "").strip() or None})
        planned += [{"day": name, "startTime": s["startTime"], "endTime": s["endTime"],
                     "types": s["types"], "frequency": day.get("frequency") or "every_week",
                     "breaks": s["breaks"]} for s in sittings]
    return planned


def sync(conn: Connection, tenant_id: str, user_id: str, schedule: dict,
         department_id, branch_ids: list, primary_branch_id, require_department: bool) -> None:
    """Updates or creates the active schedule at the branch and replaces its
    OPD and Procedure sessions; a week with no working day archives it."""
    branch_id = (schedule.get("branchId") or primary_branch_id
                 or (branch_ids[0] if branch_ids else None))
    if not branch_id or branch_id not in branch_ids:
        raise bad_request("The schedule branch must be one this staff member works at.")
    planned = plan(schedule)
    existing = repo.find_active_schedule(conn, tenant_id, user_id, branch_id)
    if not planned:
        if existing:
            repo.archive_schedule(conn, existing["id"])
        return
    if not department_id:
        if require_department:
            raise bad_request(
                "Choose a department on Role & posting before saving the weekly timings —"
                " the booking schedule is kept under it.")
        return
    if existing:
        schedule_id = existing["id"]
        repo.set_department(conn, schedule_id, department_id)
    else:
        schedule_id = repo.insert_schedule(conn, tenant_id, user_id, department_id, branch_id)
    repo.clear_sessions(conn, schedule_id)
    rows = [(session, kind) for session in planned for kind in session["types"]]
    for index, (session, kind) in enumerate(rows):
        session_id = repo.insert_session(conn, {
            "schedule": schedule_id, "day": session["day"], "start": session["startTime"],
            "end": session["endTime"], "type": kind, "slot": schedule["slotMinutes"],
            "patients": schedule["patientsPerSlot"], "frequency": session["frequency"],
            "order": index})
        for order, item in enumerate(session["breaks"]):
            repo.insert_break(conn, {**item, "session": session_id, "order": order})
