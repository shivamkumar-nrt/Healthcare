"""Doctor schedules and leave. Port of schedules.service.ts."""

import datetime as dt

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User, is_uuid
from app.core.branches import (TENANT_ADMIN_ROLES, allowed_branch_ids, assert_branch_allowed,
                               resolve_scope)
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.core.staff_notify import notify_staff
from app.core.setup_guide_live import publish_for_tenant
from app.modules.schedules.repository import schedules_repository as repo
from app.modules.schedules.entity.schedules_entity import APPROVERS, BRANCH_ADMIN_ROLES, CLINICIAN_ROLES, DAYS


def _full_name(person: dict | None) -> str:
    person = person or {}
    first = (person.get("firstName") or "").strip()
    last = (person.get("lastName") or "").strip()
    return f"{first} {last}".strip() or person.get("email") or "Unknown Doctor"


def _avatar(name: str) -> str:
    return "".join(part[0].upper() for part in name.split()[:2])


def _minutes(value: str) -> int:
    hours, minutes = value.split(":")[:2]
    return int(hours) * 60 + int(minutes)


def _sorted_sessions(sessions: list) -> list:
    return sorted(sessions, key=lambda s: (DAYS.index(s["day"]) if s["day"] in DAYS else -1,
                                           s["startTime"]))


def _number(value: float):
    return int(value) if value == int(value) else value


def _sessions(conn: Connection, schedule_ids: list[str]) -> dict[str, list]:
    found: dict[str, list] = {}
    if not schedule_ids:
        return found
    rows = repo.sessions_of(conn, schedule_ids)
    breaks: dict[str, list] = {}
    if rows:
        for item in repo.breaks_of(conn, [str(r["id"]) for r in rows]):
            breaks.setdefault(str(item["sessionId"]), []).append(
                {"startTime": item["startTime"], "endTime": item["endTime"]})
    for row in rows:
        found.setdefault(str(row["scheduleId"]), []).append(
            {**row, "breaks": breaks.get(str(row["id"]), [])})
    return found


def _schedule_response(row, sessions: list, person: dict | None) -> dict:
    name = _full_name(person)
    sessions = _sorted_sessions(sessions)
    active = [s for s in sessions if s["status"] == "active"]

    def slots(s):
        return (_minutes(s["endTime"]) - _minutes(s["startTime"])) / s["slotDuration"]

    days = dict.fromkeys(s["day"] for s in active)
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "doctor": {"id": str(row["doctorId"]), "fullName": name, "avatar": _avatar(name),
                   "specialization": (person or {}).get("specialization")},
        "department": {"id": str(row["departmentId"]), "name": row["departmentName"] or ""},
        "branch": {"id": str(row["branchId"]), "name": row["branchName"] or "",
                   "isPrimary": bool(row["branchPrimary"])},
        "workingDays": ", ".join(day[:3] if day in DAYS else day for day in days),
        "activeSessionCount": len(active),
        "totalSessionCount": len(sessions),
        "totalBookableSlots": _number(sum(slots(s) for s in active)),
        "totalCapacity": _number(sum(slots(s) * s["maxPatientsPerSlot"] for s in active)),
        "sessionTypes": list(dict.fromkeys(s["type"] for s in active)),
        "isArchived": row["isArchived"],
        "sessions": [
            {"id": str(s["id"]), "day": s["day"], "startTime": s["startTime"],
             "endTime": s["endTime"], "type": s["type"], "slotDuration": s["slotDuration"],
             "maxPatientsPerSlot": s["maxPatientsPerSlot"], "status": s["status"],
             "frequency": s["frequency"] or "every_week", "breaks": s["breaks"]}
            for s in sessions
        ],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _departed(conn: Connection, user_id) -> dict | None:
    """A doctor who has since been deleted still has a name in the list."""
    row = repo.departed_user(conn, user_id)
    return dict(row) if row else None


def list_schedules(request: Request, user: User, query: dict):
    filters = query["filter"] or {}
    requested = filters.get("branchId")
    if isinstance(requested, list):
        requested = requested[0]
    with request.app.state.engine.connect() as conn:
        allowed = allowed_branch_ids(conn, user, request.headers.get("x-active-branch-id"),
                                     requested)
        rows, meta, links = repo.paginate_schedules(
            conn, query, user.tenant_id, allowed, bool(filters.get("isArchived")))
        sessions = _sessions(conn, [str(r["id"]) for r in rows])
        data = [
            _schedule_response(row, sessions.get(str(row["id"]), []),
                               dict(row) if row["userId"] else _departed(conn, row["doctorId"]))
            for row in rows
        ]
    return data, meta, links


def _find_schedule(conn: Connection, tenant_id: str, schedule_id: str):
    row = repo.find_schedule(conn, tenant_id, schedule_id)
    if not row:
        raise not_found("Schedule not found")
    return row


def get_schedule(engine: Engine, user: User, schedule_id: str) -> dict:
    with engine.connect() as conn:
        row = _find_schedule(conn, user.tenant_id, schedule_id)
        assert_branch_allowed(conn, user, str(row["branchId"]))
        sessions = _sessions(conn, [schedule_id])
        return _schedule_response(row, sessions.get(str(row["id"]), []),
                                  dict(row) if row["userId"] else None)


def _assert_doctor_at_branch(conn: Connection, tenant_id: str, doctor_id: str, branch_id: str):
    doctor = repo.find_staff(conn, tenant_id, doctor_id)
    if not doctor:
        raise not_found("Doctor not found")
    role = (doctor["roleName"] or "").strip().lower()
    if "doctor" not in role and role not in CLINICIAN_ROLES:
        return
    assigned = repo.branch_assignment(conn, tenant_id, doctor_id, branch_id)
    if not assigned and str(doctor["branchId"]) != branch_id:
        raise forbidden("Doctor is not assigned to this branch")


def _resolve_doctor(conn: Connection, tenant_id: str, doctor_id: str) -> None:
    doctor = repo.find_staff(conn, tenant_id, doctor_id, active_tenant_user=True)
    if not doctor:
        raise not_found("Doctor not found")
    role = (doctor["roleName"] or "").lower()
    schedulable = "doctor" in role or "admin" in role or role.strip() in CLINICIAN_ROLES
    clinician = bool(doctor["departmentId"]) and bool(
        (doctor["specialization"] or "").strip() or (doctor["licenseNo"] or "").strip()
        or doctor["consultationFee"] is not None)
    if not schedulable and not clinician:
        raise bad_request("Only doctor or admin staff can have schedules.")


def _active_row(conn: Connection, table: str, tenant_id: str, row_id: str):
    return repo.active_row(conn, table, tenant_id, row_id)


def _validate_sessions(sessions: list) -> None:
    ranges: dict[tuple, list] = {}
    for session in sessions:
        start, end = _minutes(session["startTime"]), _minutes(session["endTime"])
        day, kind, slot = session["day"], session["type"], int(session["slotDuration"])
        if end <= start:
            raise bad_request(f"Session end time must be after start time for {day}.")
        if end - start < slot:
            raise bad_request(f"A session on {day} is shorter than one {slot}-minute slot.")
        for other_start, other_end in ranges.get((day, kind), []):
            if start < other_end and end > other_start:
                raise bad_request(f"{kind} session times overlap on {day}.")
        ranges.setdefault((day, kind), []).append((start, end))


def _check_write(conn: Connection, user: User, body: dict, exclude: str | None = None) -> None:
    tenant, doctor, branch = user.tenant_id, body["doctorId"], body["branchId"]
    _assert_doctor_at_branch(conn, tenant, doctor, branch)
    _resolve_doctor(conn, tenant, doctor)
    if not _active_row(conn, "departments", tenant, body["departmentId"]):
        raise not_found("Department not found")
    if not _active_row(conn, "branches", tenant, branch):
        raise not_found("Branch not found")
    _validate_sessions(body["sessions"])
    existing = repo.active_schedule_id(conn, tenant, doctor, branch)
    if existing and str(existing) != exclude:
        raise bad_request("An active schedule already exists for this doctor and branch.")


def _replace_sessions(conn: Connection, schedule_id: str, sessions: list) -> None:
    repo.delete_sessions(conn, schedule_id)
    for session in sessions:
        repo.insert_session(conn, schedule_id, session)


def create_schedule(engine: Engine, user: User, body: dict) -> dict:
    with engine.begin() as conn:
        assert_branch_allowed(conn, user, body["branchId"])
        _check_write(conn, user, body)
        schedule_id = str(repo.insert_schedule(conn, user.tenant_id, body))
        _replace_sessions(conn, schedule_id, body["sessions"])
    publish_for_tenant(user.tenant_id)
    return get_schedule(engine, user, schedule_id)


def update_schedule(engine: Engine, user: User, schedule_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _find_schedule(conn, user.tenant_id, schedule_id)
        assert_branch_allowed(conn, user, str(row["branchId"]))
        assert_branch_allowed(conn, user, body["branchId"])
        _check_write(conn, user, body, str(row["id"]))
        # NestJS saves with the old relations still loaded, and a loaded relation wins over
        # its changed id: doctor, department and branch stay what they were.
        _replace_sessions(conn, str(row["id"]), body["sessions"])
    publish_for_tenant(user.tenant_id)
    return get_schedule(engine, user, str(row["id"]))


def archive_schedule(engine: Engine, user: User, schedule_id: str) -> dict:
    with engine.begin() as conn:
        row = _find_schedule(conn, user.tenant_id, schedule_id)
        assert_branch_allowed(conn, user, str(row["branchId"]))
        repo.archive_schedule(conn, user.tenant_id, schedule_id)
    publish_for_tenant(user.tenant_id)
    return get_schedule(engine, user, schedule_id)


# Leave


def _related(row, alias: str) -> dict | None:
    if not row[f"{alias}_id"]:
        return None
    keys = ("id", "email", "firstName", "lastName", "specialization")
    return {key: row[f"{alias}_{key}"] for key in keys}


def _summary(person: dict) -> dict:
    name = _full_name(person)
    return {"id": str(person["id"]), "fullName": name, "avatar": _avatar(name),
            "specialization": person["specialization"]}


def _utc_date(value: dt.datetime | None) -> str | None:
    """An app-written (local wall-clock) timestamp, as its UTC calendar date."""
    return value.astimezone(dt.UTC).date().isoformat() if value else None


def _leave_response(row) -> dict:
    covering, reviewer = _related(row, "coveringDoctor"), _related(row, "reviewedBy")
    doctor = _related(row, "doctor")
    if not doctor:  # NestJS reads `doctor.id` of null here
        raise ApiError(500, "Internal server error")
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "doctor": _summary(doctor),
        "startDate": row["startDate"].isoformat(),
        "endDate": row["endDate"].isoformat(),
        "leaveType": row["leaveType"],
        "reason": row["reason"],
        "status": row["status"],
        "appliedOn": _utc_date(row["appliedOn"]),
        "coveringDoctor": _summary(covering) if covering else None,
        "notifyPatients": row["notifyPatients"],
        "notes": row["notes"],
        "reviewedBy": _full_name(reviewer) if reviewer else None,
        "reviewedOn": _utc_date(row["reviewedOn"]),
    }


def list_leaves(engine: Engine, tenant_id: str, doctor_id: str | None, status: str | None) -> list:
    with engine.connect() as conn:
        rows = repo.list_leaves(conn, tenant_id, doctor_id, status)
    return [_leave_response(row) for row in rows if row["doctor_id"]]


def _find_leave(conn: Connection, tenant_id: str, leave_id: str):
    row = repo.find_leave(conn, tenant_id, leave_id)
    if not row:
        raise not_found("Leave request not found")
    return row


def get_leave(engine: Engine, tenant_id: str, leave_id: str) -> dict:
    with engine.connect() as conn:
        return _leave_response(_find_leave(conn, tenant_id, leave_id))


def _is_schedule_admin(user: User) -> bool:
    role = (user.role or "").lower()
    name = role.strip()
    return ("admin" in role or name in TENANT_ADMIN_ROLES or "branch admin" in name
            or name in BRANCH_ADMIN_ROLES)


def _assert_can_manage(user: User, doctor_id: str) -> None:
    if user.id != doctor_id and not _is_schedule_admin(user):
        raise forbidden("Permission denied for this leave request.")


def _js_date(value: str) -> dt.date:
    """`new Date(...)` accepts day 1-31 in any month and rolls over."""
    year, month, day = (int(part) for part in value.split("-"))
    if not (1 <= month <= 12 and 1 <= day <= 31):
        raise bad_request("Leave dates must be valid.")
    return dt.date(max(year, 1), month, 1) + dt.timedelta(days=day - 1)


def _validate_dates(body: dict) -> None:
    if _js_date(body["endDate"]) < _js_date(body["startDate"]):
        raise bad_request("Leave end date must be on or after start date.")


def _check_leave(conn: Connection, tenant_id: str, body: dict) -> None:
    _resolve_doctor(conn, tenant_id, body["doctorId"])
    covering = body.get("coveringDoctorId")
    if covering:
        if covering == body["doctorId"]:
            raise bad_request("Covering doctor must be different.")
        _resolve_doctor(conn, tenant_id, covering)


def _leave_values(body: dict) -> dict:
    notify = body.get("notifyPatients")
    return {
        "doctor": body["doctorId"], "start": body["startDate"], "end": body["endDate"],
        "kind": body["leaveType"], "reason": body["reason"].strip(),
        "covering": body.get("coveringDoctorId") or None,
        "notify": True if notify is None else notify,
        "notes": (body.get("notes") or "").strip() or None,
    }


def create_leave(engine: Engine, user: User, body: dict) -> dict:
    _assert_can_manage(user, body["doctorId"])
    _validate_dates(body)
    with engine.begin() as conn:
        _check_leave(conn, user.tenant_id, body)
        leave_id = str(repo.insert_leave(
            conn, {**_leave_values(body), "tenant": user.tenant_id, "now": dt.datetime.now()}))
    created = get_leave(engine, user.tenant_id, leave_id)
    _notify_requested(engine, user, created)
    return created


def update_leave(engine: Engine, user: User, leave_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _find_leave(conn, user.tenant_id, leave_id)
        current = str(row["doctorId"])
        _assert_can_manage(user, current)
        _assert_can_manage(user, body["doctorId"])
        status = body.get("status")
        decided = bool(status) and status != row["status"]
        if decided:
            if user.id and user.id in (current, body["doctorId"]):
                raise forbidden("You cannot approve or reject your own leave request.")
            if not _is_schedule_admin(user):
                raise forbidden(
                    "Only a Director or schedule administrator can approve or reject leave.")
        _validate_dates(body)
        _check_leave(conn, user.tenant_id, body)

        previous = str(row["coveringDoctorId"]) if row["coveringDoctorId"] else None
        values = _leave_values(body)
        # A loaded relation wins over its changed id on save.
        if row["doctor_id"]:
            values["doctor"] = current
        if row["coveringDoctor_id"]:
            values["covering"] = previous
        values |= {"status": row["status"], "reviewer": row["reviewedById"],
                   "reviewed": row["reviewedOn"]}
        if decided:
            values |= {"status": status, "reviewed": dt.datetime.now(),
                       "reviewer": row["reviewedById"] if row["reviewedBy_id"] else user.id or None}
        repo.update_leave(conn, {**values, "id": leave_id, "tenant": user.tenant_id})
    updated = get_leave(engine, user.tenant_id, leave_id)
    if decided:
        _notify_decision(engine, user, updated)
    covering = (updated["coveringDoctor"] or {}).get("id")
    if covering and covering != previous:
        _notify_covering(engine, user, updated)
    return updated


def cancel_leave(engine: Engine, user: User, leave_id: str) -> dict:
    with engine.begin() as conn:
        row = _find_leave(conn, user.tenant_id, leave_id)
        _assert_can_manage(user, str(row["doctorId"]))
        if row["status"] != "Pending":
            raise bad_request("Only pending leave requests can be cancelled.")
        repo.soft_delete_leave(conn, user.tenant_id, leave_id)
        cancelled = _leave_response(row)
    _notify_cancelled(engine, user, cancelled)
    return cancelled


# Notices


def _describe(leave: dict) -> str:
    span = leave["startDate"]
    if leave["endDate"] != span:
        span = f"{span} to {leave['endDate']}"
    return f"{leave['leaveType']} leave on {span}"


def _notice(engine: Engine, user: User, event: str, leave: dict, *, cover: bool = False, **fields):
    notify_staff(
        engine, user.tenant_id, event, actor_user_id=user.id or None,
        entity_type="schedule_leave_cover" if cover else "schedule_leave", entity_id=leave["id"],
        action_label="Open my schedule" if cover else "Open my leaves",
        action_url="/my-schedule/weekly" if cover else "/my-schedule/leaves",
        **fields,
    )


def _to_approvers(user: User, leave: dict) -> dict:
    doctor = leave["doctor"]["id"]
    return {"directors": True, "permission_slugs": APPROVERS,
            "user_ids": [doctor] if user.id != doctor else []}


def _notify_requested(engine: Engine, user: User, leave: dict) -> None:
    doctor = leave["doctor"]
    notify_staff(
        engine, user.tenant_id, "staff_leave_requested", actor_user_id=user.id or None,
        title="Leave request to review",
        message=f"{doctor['fullName']} applied for {_describe(leave)}. Approve or reject it.",
        entity_type="schedule_leave", entity_id=leave["id"], action_label="Review leave",
        action_url=f"/administration/staff/{doctor['id']}/edit", kind="warning",
        **_to_approvers(user, leave),
    )
    _notify_covering(engine, user, leave)


def _notify_covering(engine: Engine, user: User, leave: dict) -> None:
    if not leave["coveringDoctor"]:
        return
    _notice(
        engine, user, "staff_leave_requested", leave, cover=True,
        user_ids=[leave["coveringDoctor"]["id"]], title="You are named as covering doctor",
        message=(f"{leave['doctor']['fullName']} named you to cover their {_describe(leave)}"
                 f" (status: {leave['status']})."),
    )


def _notify_decision(engine: Engine, user: User, leave: dict) -> None:
    what, approved, verb = _describe(leave), leave["status"] == "Approved", leave["status"].lower()
    reviewer = f" by {leave['reviewedBy']}" if leave["reviewedBy"] else ""
    _notice(engine, user, "staff_leave_decision", leave, user_ids=[leave["doctor"]["id"]],
            title=f"Leave {verb}", message=f"Your {what} was {verb}{reviewer}.",
            kind="success" if approved else "warning")
    if not leave["coveringDoctor"]:
        return
    name = leave["doctor"]["fullName"]
    _notice(
        engine, user, "staff_leave_decision", leave, cover=True,
        user_ids=[leave["coveringDoctor"]["id"]],
        title="Cover confirmed" if approved else "Cover not needed",
        message=(f"{name}'s {what} was approved. You are covering." if approved
                 else f"{name}'s {what} was {verb}. You are not needed to cover."),
    )


def _notify_cancelled(engine: Engine, user: User, leave: dict) -> None:
    what, name = _describe(leave), leave["doctor"]["fullName"]
    _notice(engine, user, "staff_leave_decision", leave, title="Leave request cancelled",
            message=f"{name}'s request for {what} was cancelled. Nothing to review.",
            **_to_approvers(user, leave))
    if leave["coveringDoctor"]:
        _notice(
            engine, user, "staff_leave_decision", leave, cover=True,
            user_ids=[leave["coveringDoctor"]["id"]], title="Cover not needed",
            message=f"{name}'s request for {what} was cancelled. You are not needed to cover.",
        )


# Pickers


def list_doctors(request: Request, user: User, branch_id: str | None) -> list:
    with request.app.state.engine.connect() as conn:
        scope = resolve_scope(conn, user)
        branch_ids = None if scope.tenant_wide else (scope.branch_ids or [])
        rows = repo.list_doctors(conn, user.tenant_id, branch_ids)
        active: dict[str, str] = {}
        if branch_id and rows:
            if not is_uuid(branch_id):  # NestJS lets the database refuse it
                raise ApiError(500, "Internal server error")
            for schedule in repo.branch_schedules(conn, user.tenant_id, branch_id):
                active[str(schedule["doctorId"])] = str(schedule["id"])
    result = []
    for row in rows:
        name = _full_name(dict(row))
        result.append({
            "id": str(row["id"]), "fullName": name, "avatar": _avatar(name),
            "specialization": row["specialization"],
            "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
            "departmentName": row["departmentName"],
            "branchId": str(row["branchId"]) if row["branchId"] else None,
            "branchName": row["branchName"], "activeScheduleId": active.get(str(row["id"])),
        })
    return result


def list_departments(engine: Engine, tenant_id: str) -> list:
    with engine.connect() as conn:
        rows = repo.list_departments(conn, tenant_id)
    return [{"id": str(r["id"]), "name": r["name"], "code": r["code"]} for r in rows]


def list_branches(engine: Engine, user: User) -> list:
    with engine.connect() as conn:
        scope = resolve_scope(conn, user)
        if not scope.branch_ids:
            return []
        rows = repo.list_branches(conn, user.tenant_id, scope.branch_ids)
    return [{"id": str(r["id"]), "name": r["name"], "code": r["code"], "isPrimary": r["isPrimary"]}
            for r in rows]
