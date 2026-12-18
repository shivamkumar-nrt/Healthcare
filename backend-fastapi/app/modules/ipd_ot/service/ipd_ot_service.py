"""Theatre cases for admitted patients. Port of ipd-ot.service.ts."""

import re
from datetime import UTC, datetime, timedelta

from fastapi import Request

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.ipd_days import day_start
from app.core.iso_dates import parse
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger
from app.modules.ipd_billing.service.ipd_billing_money_service import line_amounts
from app.modules.ipd_ot.entity import ipd_ot_entity as entity
from app.modules.ipd_ot.service import ipd_ot_rules_service as rules
from app.modules.ipd_ot.repository import ipd_ot_repository as repo
from app.modules.ipd_ot.entity.ipd_ot_entity import CLOSED, UPDATE_KEYS


def _engine(request: Request):
    return request.app.state.engine


def _update(conn, record_id: str, values: dict) -> None:
    repo.update_case(conn, record_id, values)


def _find(conn, request: Request, user: User, case_id: str, lock: bool = False) -> dict:
    params = {"id": case_id, "tenant": user.tenant_id}
    scope = db.scope_where(conn, request, user, 'o."branchId"', params)
    found = repo.find_case(conn, params, scope, lock)
    if not found:
        raise not_found("OT case not found")
    for key, value in found.items():
        if key == "id" or key.endswith("Id"):
            found[key] = str(value) if value else None
    return found


def _team(conn, case_ids: list) -> list[dict]:
    return [{"caseId": str(m["caseId"]), "userId": str(m["userId"]), "role": m["role"]}
            for m in repo.find_team(conn, case_ids)]


def _dtos(conn, found: list[dict]) -> list:
    if not found:
        return []
    team = _team(conn, [str(r["id"]) for r in found])
    admissions = {str(a["id"]): a for a in repo.find_admissions(
        conn, [str(r["admissionId"]) for r in found])}
    rooms = {str(r["id"]): r["name"] for r in repo.find_room_names(
        conn, [str(r["roomId"]) for r in found])}
    names = db.staff_names(conn, [m["userId"] for m in team])
    result = []
    for row in found:
        admission = admissions.get(str(row["admissionId"])) or {}
        members = [m for m in team if m["caseId"] == str(row["id"])]
        status, checklists = row["status"], row["checklists"]
        result.append({
            "id": str(row["id"]), "admissionId": str(row["admissionId"]),
            "admissionNumber": admission.get("admissionNumber") or "",
            "patientName": admission.get("fullName") or "",
            "patientUhid": admission.get("patientNumber"),
            "ward": admission.get("ward") or "", "bedNumber": admission.get("bedNumber") or "",
            "roomId": str(row["roomId"]), "roomName": rooms.get(str(row["roomId"]), ""),
            "procedureName": row["procedureName"], "priority": row["priority"], "status": status,
            "scheduledStart": iso_utc(row["scheduledStart"]),
            "scheduledEnd": iso_utc(row["scheduledEnd"]),
            "anaesthesiaType": row["anaesthesiaType"], "notes": row["notes"],
            "team": [{"userId": m["userId"], "name": names.get(m["userId"], "Staff"),
                      "role": m["role"]} for m in members],
            "checklists": checklists, "anaesthesiaRecord": row["anaesthesiaRecord"],
            "intraOpRecord": row["intraOpRecord"],
            "postOpInstructions": row["postOpInstructions"],
            "startedAt": iso_utc(row["startedAt"]), "endedAt": iso_utc(row["endedAt"]),
            "cancelReason": row["cancelReason"],
            "startProblem": rules.start_problem(
                row["anaesthesiaType"], [m["role"] for m in members], checklists)
            if status == "Scheduled" else None,
            "completionProblem": rules.completion_problem(checklists, row["intraOpRecord"])
            if status == "InProgress" else None,
            "chargesPosted": bool(row["chargesPostedAt"]),
        })
    return result


def rooms(request: Request, user: User) -> list:
    params = {"tenant": user.tenant_id, "types": entity.ROOM_TYPES}
    with _engine(request).connect() as conn:
        scope = db.scope_where(conn, request, user, 'r."branchId"', params)
        found = repo.find_rooms(conn, params, scope)
    return [{"id": str(r["id"]), "name": r["name"], "type": r["type"],
             "branchId": str(r["branchId"])} for r in found]


def staff(request: Request, user: User, branch_id: str | None) -> list:
    with _engine(request).connect() as conn:
        found = repo.find_staff(conn, user.tenant_id, branch_id)
    return [{"id": str(r["id"]),
             "name": f"{r['firstName'] or ''} {r['lastName'] or ''}".strip() or "Staff",
             "role": r["role"] or ""} for r in found]


def board(request: Request, user: User, date: str | None, room_id: str | None,
          status: str | None) -> list:
    params: dict = {"tenant": user.tenant_id}
    with _engine(request).connect() as conn:
        zone = records.time_zone(conn, user.tenant_id)
        day = date if date and re.fullmatch(r"\d{4}-\d{2}-\d{2}", date, re.ASCII) else (
            records.zoned_now(zone)[0])
        start = day_start(day, zone)
        params |= {"from": start, "to": start + timedelta(hours=24)}
        where = ""
        if room_id:
            where, params["room"] = ' AND o."roomId" = :room', room_id
        if status:
            where += " AND o.status = :status"
            params["status"] = status
        where += db.scope_where(conn, request, user, 'o."branchId"', params)
        found = repo.find_board(conn, params, where)
        return _dtos(conn, found)


def for_admission(request: Request, user: User, admission_id: str) -> list:
    with _engine(request).connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        return _dtos(conn, repo.find_for_admission(conn, user.tenant_id, admission["id"]))


def get(request: Request, user: User, case_id: str) -> dict:
    with _engine(request).connect() as conn:
        return _dtos(conn, [_find(conn, request, user, case_id)])[0]


def _instant(value: str) -> datetime | None:
    try:
        moment = parse(value).astimezone(UTC).replace(tzinfo=None)
    except ValueError:
        return None
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


def _assert_times(start: datetime | None, end: datetime | None) -> None:
    if start is None or end is None:
        raise db.unprocessable("Enter a valid start and end time")
    if end <= start:
        raise db.unprocessable("The end time must be after the start time")
    if end - start > timedelta(hours=24):
        raise db.unprocessable("A case cannot be longer than 24 hours")


def _lock_admission(conn, admission_id: str) -> None:
    repo.lock_admission(conn, admission_id)


def _assert_open(conn, admission_id: str) -> None:
    status = repo.admission_status(conn, admission_id)
    if status != "Active":
        raise db.conflict(CLOSED)


def _assert_status(row: dict, allowed: tuple, message: str) -> None:
    status = row["status"]
    if status not in allowed:
        final = status in ("Completed", "Cancelled")
        raise db.conflict(f"This case is {status.lower()} and final" if final else message)


def _assert_room(conn, tenant: str, room_id: str, branch_id: str) -> None:
    room = repo.find_room(conn, tenant, room_id)
    if not room or not room["isActive"] or room["type"] not in entity.ROOM_TYPES:
        raise bad_request("Choose an operating theatre")
    if str(room["branchId"]) != branch_id:
        raise bad_request("That theatre belongs to a different branch")


def _assert_people(conn, tenant: str, user_ids: list) -> None:
    unique = list(set(user_ids))
    if not unique:
        return
    found = repo.find_active_users(conn, tenant, unique)
    if len(found) != len(unique):
        raise bad_request("One of the team members is not an active user of this clinic")


def _assert_no_clash(conn, tenant: str, room_id: str, admission_id: str, user_ids: list,
                     start: datetime, end: datetime, except_case: str | None) -> None:
    repo.lock_room(conn, room_id)
    people = sorted({u.lower() for u in user_ids})
    if people:
        repo.lock_users(conn, people)
    found = repo.find_overlapping(conn, tenant, start.replace(microsecond=0),
                                  end.replace(microsecond=0), except_case)
    if not found:
        return
    same = next((c for c in found if str(c["roomId"]) == room_id.lower()), None)
    if same:
        raise db.conflict(f"The theatre is already booked {same['scheduledStart']:%H:%M} to"
                          f" {same['scheduledEnd']:%H:%M} (UTC) for {same['procedureName']}")
    if any(str(c["admissionId"]) == admission_id for c in found):
        raise db.conflict("This patient already has a surgery at that time")
    if people:
        busy = [m for m in _team(conn, [str(c["id"]) for c in found]) if m["userId"] in people]
        if busy:
            name = db.staff_names(conn, [busy[0]["userId"]])[busy[0]["userId"]]
            raise db.conflict(f"{name} is already in another surgery at that time")


def _replace_team(conn, tenant: str, case_id: str, team: list) -> None:
    repo.delete_team(conn, case_id)
    for member in team:
        repo.insert_team_member(conn, {"tenantId": tenant, "caseId": case_id,
                                        "userId": member["userId"], "role": member["role"]})


def schedule(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
    if admission["status"] != "Active":
        raise db.conflict(CLOSED)
    start, end = _instant(dto["scheduledStart"]), _instant(dto["scheduledEnd"])
    _assert_times(start, end)
    if start < admission["admittedOn"]:
        raise db.unprocessable("The surgery cannot be before the admission")
    team = dto.get("team") or []
    problem = rules.team_problem(team)
    if problem:
        raise db.unprocessable(problem)
    room = dto["roomId"]
    with _engine(request).begin() as conn:
        _lock_admission(conn, admission["id"])
        _assert_room(conn, tenant, room, admission["branchId"])
        people = [m["userId"] for m in team]
        _assert_people(conn, tenant, people)
        _assert_no_clash(conn, tenant, room, admission["id"], people, start, end, None)
        priority = dto.get("priority") or "Elective"
        created = repo.insert_case(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"], "roomId": room,
            "procedureName": dto["procedureName"].strip(), "priority": priority,
            "status": "Scheduled", "scheduledStart": start, "scheduledEnd": end,
            "anaesthesiaType": dto.get("anaesthesiaType"),
            "notes": (dto.get("notes") or "").strip() or None, "checklists": {},
            "anaesthesiaRecord": {}, "intraOpRecord": {}, "createdByUserId": user.id})
        _replace_team(conn, tenant, created, team)
        db.audit(conn, request, user, "CREATE", "ipd_ot_case", created,
                 {"admissionId": admission["id"], "roomId": room, "priority": priority,
                  "scheduledStart": iso_utc(start)})
    return get(request, user, created)


def update(request: Request, user: User, case_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("Scheduled",), "Only a scheduled case can be changed")
        _lock_admission(conn, row["admissionId"])
        start = _instant(dto["scheduledStart"]) if dto.get("scheduledStart") else (
            row["scheduledStart"])
        end = _instant(dto["scheduledEnd"]) if dto.get("scheduledEnd") else row["scheduledEnd"]
        _assert_times(start, end)
        room = dto.get("roomId") or row["roomId"]
        team = dto.get("team")
        replaced = team is not None
        if not replaced:
            team = _team(conn, [row["id"]])
        problem = rules.team_problem(team)
        if problem:
            raise db.unprocessable(problem)
        if room != row["roomId"]:
            _assert_room(conn, tenant, room, row["branchId"])
        people = [m["userId"] for m in team]
        if replaced:
            _assert_people(conn, tenant, people)
        _assert_no_clash(conn, tenant, room, row["admissionId"], people, start, end, row["id"])
        values = {"roomId": room, "scheduledStart": start, "scheduledEnd": end}
        if "procedureName" in dto:
            values["procedureName"] = dto["procedureName"].strip()
        for key in ("priority", "anaesthesiaType"):
            if key in dto:
                values[key] = dto[key]
        if "notes" in dto:
            values["notes"] = dto["notes"].strip() or None
        _update(conn, row["id"], values)
        if replaced:
            _replace_team(conn, tenant, row["id"], team)
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"],
                 {"changed": list(UPDATE_KEYS)})
    return get(request, user, case_id)


def cancel(request: Request, user: User, case_id: str, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("Scheduled",), "Only a scheduled case can be cancelled")
        _update(conn, row["id"], {"status": "Cancelled", "cancelReason": dto["reason"].strip(),
                                  "cancelledByUserId": user.id})
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"], {"status": "Cancelled"})
    return get(request, user, case_id)


def save_checklist(request: Request, user: User, case_id: str, phase: str, items: dict) -> dict:
    if phase not in entity.CHECKLISTS:
        raise not_found("Unknown checklist")
    before_start = phase in ("preOp", "signIn")
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("Scheduled",) if before_start else ("InProgress",),
                       "This checklist is completed before the case starts" if before_start
                       else "This checklist is completed while the case is in progress")
        _assert_open(conn, row["admissionId"])
        if rules.phase_done(row["checklists"], phase):
            raise db.conflict("This checklist is complete and cannot be changed")
        clean = {d["key"]: items.get(d["key"]) is True
                 for d in entity.CHECKLISTS[phase]["items"]}
        complete = all(clean.values())
        state = {"items": clean, "completedByUserId": user.id if complete else None,
                 "completedAt": iso_utc(db.utc_now()) if complete else None}
        _update(conn, row["id"], {"checklists": {**row["checklists"], phase: state}})
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"],
                 {"checklist": phase, "ticked": sum(clean.values()), "completed": complete})
    return get(request, user, case_id)


def _trimmed(value: str | None) -> str | None:
    return (value or "").strip() or None


def save_anaesthesia(request: Request, user: User, case_id: str, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("Scheduled", "InProgress"), "The anaesthesia record is closed")
        _assert_open(conn, row["admissionId"])
        values: dict = {}
        if "anaesthesiaType" in dto:
            values["anaesthesiaType"] = dto["anaesthesiaType"]
        record = dict(row["anaesthesiaRecord"])
        for key in ("asaGrade", "startedAt", "endedAt"):
            if key in dto:
                record[key] = dto[key]
        for key in ("agents", "airwayNotes", "complications"):
            if key in dto:
                record[key] = _trimmed(dto[key])
        _update(conn, row["id"], {**values, "anaesthesiaRecord": record})
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"],
                 {"record": "anaesthesia"})
    return get(request, user, case_id)


def save_intra_op(request: Request, user: User, case_id: str, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("InProgress",),
                       "The theatre record is kept while the case is in progress")
        _assert_open(conn, row["admissionId"])
        record = dict(row["intraOpRecord"])
        for key in ("swabCountCorrect", "instrumentCountCorrect", "bloodLossMl"):
            if key in dto:
                record[key] = dto[key]
        for key in ("countDiscrepancyNote", "procedurePerformed", "findings", "specimens",
                    "complications"):
            if key in dto:
                record[key] = _trimmed(dto[key])
        if "implants" in dto:
            record["implants"] = [{"name": i["name"].strip(),
                                   "serialNumber": _trimmed(i.get("serialNumber"))}
                                  for i in dto["implants"]]
        _update(conn, row["id"], {"intraOpRecord": record})
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"], {"record": "theatre"})
    return get(request, user, case_id)


def start(request: Request, user: User, case_id: str) -> dict:
    with _engine(request).begin() as conn:
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("Scheduled",), "Only a scheduled case can be started")
        _assert_open(conn, row["admissionId"])
        problem = rules.start_problem(row["anaesthesiaType"],
                                      [m["role"] for m in _team(conn, [row["id"]])],
                                      row["checklists"])
        if problem:
            raise db.unprocessable(problem)
        _update(conn, row["id"], {"status": "InProgress", "startedAt": db.utc_now(),
                                  "startedByUserId": user.id})
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"],
                 {"status": "InProgress"})
    return get(request, user, case_id)


def complete(request: Request, user: User, case_id: str, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        zone = records.time_zone(conn, user.tenant_id)
        row = _find(conn, request, user, case_id, lock=True)
        _assert_status(row, ("InProgress",), "Only a case in progress can be completed")
        _lock_admission(conn, row["admissionId"])
        _assert_open(conn, row["admissionId"])
        problem = rules.completion_problem(row["checklists"], row["intraOpRecord"])
        if problem:
            raise db.unprocessable(problem)
        now = db.utc_now()
        lines = dto.get("charges") or []
        values = {"status": "Completed", "endedAt": now, "endedByUserId": user.id}
        if lines:
            if ledger.final_bills(conn, row["admissionId"]):
                raise db.conflict("The final bill has been issued. Cancel it to add more charges.")
            for line in lines:
                gst = line.get("gstPercent") or 0
                amount, tax, _ = line_amounts(line["qty"], line["rate"], gst)
                ledger.add_charge_row(conn, {
                    "tenantId": row["tenantId"], "branchId": row["branchId"],
                    "admissionId": row["admissionId"], "patientId": row["patientId"],
                    "chargeType": "Procedure",
                    "description": f"OT: {line['description'].strip()}"[:255],
                    "qty": line["qty"], "rate": line["rate"], "gstPercent": gst,
                    "amount": amount, "taxAmount": tax,
                    "serviceDate": db.clinic_day(now, zone), "postedByUserId": user.id,
                    "postedAt": now, "createdAt": now,
                    "note": f"{row['procedureName']} (OT case {row['id'][:8]})"[:300]})
            values["chargesPostedAt"] = now
        if "postOpInstructions" in dto:
            values["postOpInstructions"] = dto["postOpInstructions"].strip() or None
        _update(conn, row["id"], values)
        db.audit(conn, request, user, "UPDATE", "ipd_ot_case", row["id"],
                 {"status": "Completed", "chargeLines": len(lines)})
    return get(request, user, case_id)
