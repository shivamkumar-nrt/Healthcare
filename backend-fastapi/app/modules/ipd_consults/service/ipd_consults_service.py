"""Port of ipd-consults.service.ts, ipd-consults.ts and the two consult notices."""

from datetime import timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids
from app.common.filters.errors import bad_request, not_found
from app.core.staff_notify import notify_staff
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_beds.service.ipd_beds_allotment_service import load_bed_locations
from app.modules.ipd_consults.repository import ipd_consults_repository as repo
from app.modules.ipd_consults.entity.ipd_consults_entity import (
    ANSWER_VERB, MAX_RECIPIENTS, OPEN, RANK, RESPONSE_MINUTES, TRANSITIONS, VERB)


def _due_at(row: dict):
    return row["requestedAt"] + timedelta(minutes=RESPONSE_MINUTES[row["urgency"]])


def _overdue(row: dict, now) -> bool:
    return row["status"] in OPEN and now > _due_at(row)


def _reason(value: str) -> str:
    trimmed = (value or "").strip()
    if len(trimmed) < 5:
        raise bad_request("Say what you want the consultant to answer.")
    return trimmed


def _responder(conn, user: User) -> dict:
    """The departments a doctor works in: on the profile, and every OPD schedule they run."""
    profile = people.profile(conn, user.id)
    departments = [profile["departmentId"]] if profile and profile["departmentId"] else []
    departments += [r["departmentId"] for r in repo.schedule_departments(
        conn, user.tenant_id, user.id) if r["departmentId"]]
    return {"userId": user.id, "departmentIds": {str(d) for d in departments}}


def _is_for(row: dict, doctor: dict) -> bool:
    if row["doctorId"]:
        return row["doctorId"] == doctor["userId"]
    return row["departmentId"] is not None and row["departmentId"] in doctor["departmentIds"]


def _may_respond(row: dict, doctor: dict) -> None:
    if not _is_for(row, doctor):
        raise bad_request("This consult was asked of another doctor by name." if row["doctorId"]
                          else "This consult was sent to a department you are not in.")


def _admission(conn, user: User, admission_id: str) -> dict:
    row = repo.find_admission(conn, admission_id, user.tenant_id)
    if not row:
        raise not_found("Admission not found")
    common.check_branch(conn, user, row["branchId"])
    return row


def _request(conn, user: User, consult_id: str, lock: bool = False) -> dict:
    row = repo.find_request(conn, consult_id, user.tenant_id, lock)
    if not row:
        raise not_found("Consult request not found")
    common.check_branch(conn, user, row["branchId"])
    return row


def _by_id(conn, table: str, ids, where: str = "", **params) -> dict:
    ids = list({str(i) for i in ids if i})
    if not ids:
        return {}
    return {r["id"]: r for r in repo.rows_by_id(conn, table, ids, where, **params)}


def _profile_names(conn, ids) -> dict:
    """Only people with a profile: the doctor's name is null without one."""
    ids = list({str(i) for i in ids if i})
    if not ids:
        return {}
    return {r["userId"]: people.full_name(r) or "Staff" for r in repo.profiles_of(conn, ids)}


def _responses(conn, user: User, rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    mine = ' AND "tenantId" = :t'
    admissions = _by_id(conn, "ipd_admissions", [r["admissionId"] for r in rows], mine,
                        t=user.tenant_id)
    patients = _by_id(conn, "patients", [r["patientId"] for r in rows])
    departments = _by_id(conn, "departments", [r["departmentId"] for r in rows], mine,
                         t=user.tenant_id)
    names = _profile_names(conn, [r[k] for r in rows for k in
                                  ("doctorId", "requestedByUserId", "respondedByUserId")])
    me = _responder(conn, user)
    beds = load_bed_locations(conn, user.tenant_id, [a["bedId"] for a in admissions.values()])
    now = common.now()
    found = []
    for row in rows:
        admission = admissions.get(row["admissionId"])
        bed = beds.get(admission["bedId"]) if admission else None
        patient = patients.get(row["patientId"])
        department = departments.get(row["departmentId"])
        # The clock stops when somebody answers, or when the ward withdraws.
        end = now if row["status"] in OPEN else row["respondedAt"] or row["updatedAt"] or now
        waited = int((end - row["requestedAt"]).total_seconds() // 60)
        found.append({
            "id": row["id"], "admissionId": row["admissionId"],
            "admissionNumber": (admission and admission["admissionNumber"]) or "",
            "patientId": row["patientId"],
            "patientName": patient["fullName"] if patient else "Patient",
            "wardName": bed["wardName"] if bed else None,
            "bedNumber": bed["bedNumber"] if bed else None,
            "departmentId": row["departmentId"],
            "departmentName": department["name"] if department else None,
            "doctorId": row["doctorId"],
            "doctorName": names.get(row["doctorId"]) if row["doctorId"] else None,
            "urgency": row["urgency"], "reason": row["reason"], "status": row["status"],
            "requestedByUserId": row["requestedByUserId"],
            "requestedByName": names.get(row["requestedByUserId"], "Staff"),
            "requestedAt": common.iso(row["requestedAt"]), "dueAt": common.iso(_due_at(row)),
            "waitingMinutes": max(0, waited), "isOverdue": _overdue(row, now),
            "respondedByUserId": row["respondedByUserId"],
            "respondedByName": names.get(row["respondedByUserId"])
            if row["respondedByUserId"] else None,
            "acceptedAt": common.iso(row["acceptedAt"]),
            "respondedAt": common.iso(row["respondedAt"]),
            "responseNote": row["responseNote"], "visitId": row["visitId"],
            "clinicalNoteId": row["clinicalNoteId"], "canRespond": _is_for(row, me),
            "isMine": row["requestedByUserId"] == user.id,
        })
    return found


def _one(engine, user: User, consult_id: str) -> dict:
    with engine.connect() as conn:
        return _responses(conn, user, [_request(conn, user, consult_id)])[0]


# -- Notices (section 7: in the bell) --

def _colleague(conn, user_id) -> str:
    return (people.full_name(people.profile(conn, user_id)) if user_id else "") or "A colleague"


def _send(engine, request_row: dict, event_id: str, title: str, message: str, kind: str,
          recipients: list, actor) -> None:
    notify_staff(
        engine, request_row["tenantId"], event_id, title=title, message=message, kind=kind,
        entity_type="ipd_consult_request", entity_id=request_row["id"], user_ids=recipients,
        actor_user_id=actor, action_label="Open consult",
        action_url=f"/ipd/admissions/{request_row['admissionId']}?tab=consults")


def _facts(conn, row: dict) -> tuple[dict | None, dict | None]:
    admission = repo.admission_facts(conn, row["admissionId"])
    patient = repo.patient_name(conn, row["patientId"])
    return admission, patient


def _tell_asked(engine, row: dict) -> None:
    with engine.connect() as conn:
        if row["doctorId"]:
            recipients = [row["doctorId"]]
        else:
            members = repo.department_members(conn, row["departmentId"], row["tenantId"])
            recipients = [str(m["id"]) for m in members if m["id"]][:MAX_RECIPIENTS]
        if not recipients:
            return
        admission, patient = _facts(conn, row)
        requester = _colleague(conn, row["requestedByUserId"])
    admission = admission or {}
    name = patient["fullName"] if patient else "A patient"
    bed = admission.get("bedNumber")
    place = ", ".join(filter(None, (admission.get("ward"), f"bed {bed}" if bed else "")))
    urgent = row["urgency"] != "Routine"
    reason = row["reason"]
    reason = f"{reason[:137]}..." if len(reason) > 140 else reason
    number = admission.get("admissionNumber") or ""
    _send(engine, row, "staff_ipd_consult_requested",
          f"{row['urgency'] + ' consult' if urgent else 'Consult'} requested: {name}",
          f"{requester} asks you to see {name} ({number}{f', {place}' if place else ''}):"
          f" {reason}", "warning" if urgent else "info", recipients, row["requestedByUserId"])


def _tell_requester(engine, row: dict) -> None:
    verb = ANSWER_VERB[row["status"]]
    with engine.connect() as conn:
        admission, patient = _facts(conn, row)
        responder = _colleague(conn, row["respondedByUserId"])
    name = patient["fullName"] if patient else "your patient"
    number = (admission or {}).get("admissionNumber") or ""
    message = f"{responder} {verb} your consult request for {name} ({number})."
    if row["status"] == "Completed":
        message += " The opinion is in the chart."
    note = (row["responseNote"] or "").strip()
    if note:
        message += f" {note}"
    _send(engine, row, "staff_ipd_consult_answered", f"Consult {verb}: {name}", message,
          "warning" if row["status"] == "Declined" else "success",
          [row["requestedByUserId"]], row["respondedByUserId"])


# -- Asking --

def raise_consult(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    department_id, doctor_id = dto.get("departmentId"), dto.get("doctorId")
    with engine.begin() as conn:
        admission = _admission(conn, user, admission_id)
        if admission["status"] != "Active":
            raise bad_request("A consult can only be asked for a patient who is still admitted.")
        if not department_id and not doctor_id:
            raise bad_request("Choose the department or the doctor you are asking.")
        if doctor_id and doctor_id == user.id:
            raise bad_request("You cannot ask yourself for a consult.")
        reason = _reason(dto["reason"])
        if doctor_id:
            doctor = people.find_user(conn, user.tenant_id, doctor_id)
            if not doctor or not doctor["isActive"] or not people.is_doctor_role(doctor["roleName"]):
                raise not_found("Doctor not found")
        if department_id and not repo.find_department(conn, department_id, user.tenant_id):
            raise not_found("Department not found")
        # The same question asked twice of the same people would split the answer.
        if repo.open_duplicate(conn, user.tenant_id, admission["id"], department_id, doctor_id):
            raise common.conflict(
                "There is already an open consult asked of them for this patient.")
        row = repo.insert_request(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "departmentId": department_id, "doctorId": doctor_id, "urgency": dto["urgency"],
            "reason": reason, "status": "Pending", "requestedByUserId": user.id,
            "requestedAt": common.now()})
        common.audit(conn, request, user, "CREATE", "ipd_consult_request", row["id"], new={
            "admissionId": admission["id"], "departmentId": row["departmentId"],
            "doctorId": row["doctorId"], "urgency": row["urgency"]})
    _tell_asked(engine, row)
    return _one(engine, user, row["id"])


def _move(conn, request: Request, user: User, row: dict, to: str, changes: dict) -> dict:
    before = row["status"]
    if to not in TRANSITIONS.get(before, ()):
        raise bad_request(f"A consult that is {before.lower()} cannot be {VERB[to]}.")
    at = common.now()
    values = {"status": to, **changes}
    if to != "Cancelled":  # the ward withdrawing it is not a response from the specialty
        values |= {"respondedByUserId": user.id, "respondedAt": at}
    if to in ("Accepted", "Completed") and not row["acceptedAt"]:
        values["acceptedAt"] = at
    saved = repo.update_request(conn, row, values)
    common.audit(conn, request, user, "UPDATE", "ipd_consult_request", row["id"],
                 old={"status": before}, new={"status": to, **changes})
    return saved


def _answer(request: Request, user: User, consult_id: str, to: str, prepare) -> dict:
    """`prepare(conn, row)` refuses, or returns the columns the answer also sets."""
    engine = request.app.state.engine
    with engine.begin() as conn:
        row = _request(conn, user, consult_id, lock=True)
        saved = _move(conn, request, user, row, to, prepare(conn, row))
    if to != "Cancelled":
        _tell_requester(engine, saved)
    return _one(engine, user, saved["id"])


def cancel(request: Request, user: User, consult_id: str, dto: dict) -> dict:
    def prepare(conn, row):
        if row["requestedByUserId"] != user.id:
            raise bad_request("Only the doctor who asked for a consult can withdraw it.")
        return {"responseNote": _reason(dto["reason"])}

    return _answer(request, user, consult_id, "Cancelled", prepare)


def accept(request: Request, user: User, consult_id: str) -> dict:
    def prepare(conn, row):
        _may_respond(row, _responder(conn, user))
        return {}

    return _answer(request, user, consult_id, "Accepted", prepare)


def decline(request: Request, user: User, consult_id: str, dto: dict) -> dict:
    def prepare(conn, row):
        _may_respond(row, _responder(conn, user))
        return {"responseNote": _reason(dto["reason"])}

    return _answer(request, user, consult_id, "Declined", prepare)


def complete(request: Request, user: User, consult_id: str, dto: dict) -> dict:
    """The opinion has to be in the chart first: the answerer's signed Consult note."""
    def prepare(conn, row):
        _may_respond(row, _responder(conn, user))
        key = {"t": user.tenant_id, "a": row["admissionId"]}
        note = repo.find_note(conn, dto["clinicalNoteId"], key["t"], key["a"])
        if not note:
            raise bad_request("That note is not on this admission.")
        if note["authorId"] != user.id:
            raise bad_request("The opinion has to be your own note: you are the one answering.")
        if note["noteType"] != "Consult":
            raise bad_request("Answer a consult with a Consult note.")
        if note["status"] != "Signed":
            raise bad_request("Sign the note before closing the consult.")
        visit_id = None
        if dto.get("visitId"):
            visit = repo.find_visit(conn, dto["visitId"], key["t"], key["a"])
            if not visit or visit["doctorId"] != user.id:
                raise bad_request("That visit is not one of yours on this admission.")
            visit_id = visit["id"]
        return {"clinicalNoteId": note["id"], "visitId": visit_id or note["visitId"]}

    return _answer(request, user, consult_id, "Completed", prepare)


# -- Reading --

def list_for_admission(request: Request, user: User, admission_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, user, admission_id)
        rows = repo.requests_for_admission(conn, user.tenant_id, admission["id"])
        return _responses(conn, user, rows)


def queue(request: Request, user: User, query: dict) -> list[dict]:
    """What I was asked, what I asked, or everything in my branches: late first, then
    urgency, then oldest."""
    with request.app.state.engine.connect() as conn:
        branches = allowed_branch_ids(conn, user, common.active_branch(request),
                                      query.get("branchId"))
        if not branches:
            return []
        scope = query.get("scope") or "mine"
        statuses = [query["status"]] if query.get("status") else list(OPEN)
        rows = repo.queue_rows(conn, user.tenant_id, branches, statuses, scope, user.id)
        if scope == "mine":
            me = _responder(conn, user)
            rows = [r for r in rows if _is_for(r, me)]
        now = common.now()
        rows.sort(key=lambda r: (not _overdue(r, now), RANK[r["urgency"]], r["requestedAt"]))
        return _responses(conn, user, rows)
