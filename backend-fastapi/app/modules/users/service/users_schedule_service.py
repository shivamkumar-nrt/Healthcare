"""Weekly timings, stored in the Schedules module's own tables. Port of staff-schedule.ts."""

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.modules.users.repository import users_schedule_repository as repo
from app.modules.users.entity.users_entity import DAYS, SITTING_NAMES


def _minutes(value: str) -> int:
    hours, minutes = value.split(":")
    return int(hours) * 60 + int(minutes)


def plan(dto: dict) -> list[dict]:
    """Checks a week of timings and turns it into sessions."""
    seen, planned = set(), []
    for day in dto["days"]:
        name = day["day"]
        if name in seen:
            raise bad_request(f"{name} appears twice in the timings.")
        seen.add(name)
        if not day["isWorking"] or not day["sessions"]:
            continue
        sittings = sorted(
            ({**sitting, "name": SITTING_NAMES[i] if i < len(SITTING_NAMES) else f"sitting {i + 1}",
              "start": _minutes(sitting["startTime"]), "end": _minutes(sitting["endTime"]),
              "breaks": []} for i, sitting in enumerate(day["sessions"])),
            key=lambda s: s["start"])
        for s in sittings:
            if s["end"] <= s["start"]:
                raise bad_request(f"{name}: the {s['name']} sitting must end after it starts.")
            if s["end"] - s["start"] < dto["slotMinutes"]:
                raise bad_request(
                    f"{name}: the {s['name']} sitting ({s['startTime']}–{s['endTime']}) is"
                    f" shorter than one {int(dto['slotMinutes'])}-minute slot.")
        for earlier, later in zip(sittings, sittings[1:]):
            if later["start"] < earlier["end"]:
                raise bad_request(f"{name}: the morning and evening sittings overlap.")
        breaks = sorted(
            ({**item, "start": _minutes(item["startTime"]), "end": _minutes(item["endTime"])}
             for item in day.get("breaks") or []), key=lambda b: b["start"])
        for index, item in enumerate(breaks):
            if item["end"] <= item["start"]:
                raise bad_request(f"{name}: the break must end after it starts.")
            if index and item["start"] < breaks[index - 1]["end"]:
                raise bad_request(f"{name}: two breaks overlap.")
        for item in breaks:
            owner = next((s for s in sittings
                          if item["start"] >= s["start"] and item["end"] <= s["end"]), None)
            if not owner:
                raise bad_request(
                    f"{name}: the break {item['startTime']}–{item['endTime']} must sit"
                    " inside a sitting.")
            owner["breaks"].append({
                "type": item.get("type") or "lunch", "startTime": item["startTime"],
                "endTime": item["endTime"], "note": (item.get("note") or "").strip() or None,
            })
        for s in sittings:
            types = {"Both": ["OPD", "Procedure"], "Procedure": ["Procedure"]}.get(
                s.get("type"), ["OPD"])
            planned.append({
                "day": name, "startTime": s["startTime"], "endTime": s["endTime"],
                "types": types, "frequency": day.get("frequency") or "every_week",
                "breaks": s["breaks"],
            })
    return planned


def sync(conn: Connection, *, tenant_id: str, user_id: str, dto: dict, department_id,
         branch_ids: list[str], primary_branch_id, require_department: bool) -> None:
    branch_id = dto.get("branchId") or primary_branch_id or (branch_ids[0] if branch_ids else None)
    if not branch_id or branch_id not in branch_ids:
        raise bad_request("The schedule branch must be one this staff member works at.")
    planned = plan(dto)
    existing = repo.active_schedule_id(conn, tenant_id, user_id, branch_id)
    if not planned:
        if existing:
            repo.archive_schedule(conn, existing)
        return
    if not department_id:
        if require_department:
            raise bad_request(
                "Choose a department on Role & posting before saving the weekly timings"
                " — the booking schedule is kept under it.")
        return
    if existing:
        repo.set_department(conn, existing, str(department_id))
        schedule_id = existing
    else:
        schedule_id = repo.insert_schedule(conn, tenant_id, user_id, str(department_id), branch_id)
    repo.delete_sessions(conn, schedule_id)
    rows = [(session, kind) for session in planned for kind in session["types"]]
    for index, (session, kind) in enumerate(rows):
        session_id = repo.insert_session(conn, {
            "s": schedule_id, "day": session["day"], "start": session["startTime"],
            "end": session["endTime"], "type": kind, "slot": dto["slotMinutes"],
            "patients": dto["patientsPerSlot"], "frequency": session["frequency"],
            "sort": index})
        for position, item in enumerate(session["breaks"]):
            repo.insert_break(conn, {**item, "s": session_id, "sort": position})


def load(conn: Connection, tenant_id: str, user_id: str, branch_id) -> dict | None:
    schedules = repo.list_schedules(conn, tenant_id, user_id)
    if not schedules:
        return None
    chosen = next((s for s in schedules if str(s.branchId) == str(branch_id)), schedules[0])
    sessions = repo.list_sessions(conn, chosen.id)
    days = []
    for day in DAYS:
        of_day = sorted(
            (s for s in sessions if s["day"] == day and s["status"] == "active"),
            key=lambda s: _minutes(s["startTime"]))
        sittings: dict = {}
        for session in of_day:
            key = (session["startTime"], session["endTime"])
            sittings.setdefault(key, {"types": [], "source": session})["types"].append(
                session["type"])
        breaks = []
        for sitting in sittings.values():
            breaks += repo.list_breaks(conn, sitting["source"]["id"])
        days.append({
            "day": day,
            "isWorking": bool(sittings),
            "frequency": of_day[0]["frequency"] if of_day else "every_week",
            "sessions": [{
                "startTime": start, "endTime": end,
                "type": "Both" if len(set(s["types"])) > 1 else s["types"][0],
            } for (start, end), s in sittings.items()],
            "breaks": breaks,
        })
    return {
        "branchId": str(chosen.branchId),
        "slotMinutes": sessions[0]["slotDuration"] if sessions else 15,
        "patientsPerSlot": sessions[0]["maxPatientsPerSlot"] if sessions else 1,
        "days": days,
    }
