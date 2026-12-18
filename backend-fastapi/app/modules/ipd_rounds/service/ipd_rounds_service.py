"""Port of ipd-rounds.service.ts and ipd-rounds.ts.

A visit and a new note need an active admission; ending a visit, finishing a draft, signing
and adding an addendum stay possible after discharge, so documentation can be completed.
"""

import math
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_clinical.service import ipd_clinical_chart_service as chart
from app.modules.ipd_clinical.service.ipd_clinical_drafts_service import claim_ai_draft
from app.modules.ipd_rounds.repository import ipd_rounds_repository as repo
from app.modules.ipd_rounds.entity.ipd_rounds_entity import ALREADY_OPEN, CLOSED, NOTHING_WRITTEN, SOAP


def _admission(conn, request: Request, user: User, admission_id: str,
               active: bool = False) -> dict:
    where = ["a.id = :id", 'a."tenantId" = :tenant', 'a."deletedAt" IS NULL']
    params = {"id": admission_id, "tenant": user.tenant_id}
    common.branch_condition(conn, request, user, 'a."branchId"', where, params)
    row = repo.find_admission(conn, where, params)
    if not row:
        raise not_found("Admission not found")
    if active and row["status"] != "Active":
        raise common.conflict(CLOSED)
    return row


def _minutes(visit: dict) -> int | None:
    if not visit["endedAt"]:
        return None
    seconds = (visit["endedAt"] - visit["startedAt"]).total_seconds()
    return max(0, math.floor(seconds / 60 + 0.5))


def _visit_dto(visit: dict, name: str) -> dict:
    return {
        "id": visit["id"], "admissionId": visit["admissionId"], "doctorId": visit["doctorId"],
        "doctorName": name, "visitType": visit["visitType"],
        "startedAt": common.iso(visit["startedAt"]), "endedAt": common.iso(visit["endedAt"]),
        "durationMinutes": _minutes(visit), "remarks": visit["remarks"],
        "source": visit["source"],
    }


def _addendum_dto(row: dict, names: dict) -> dict:
    return {"id": row["id"], "authorId": row["authorId"],
            "authorName": names.get(row["authorId"], "Staff"), "text": row["text"],
            "createdAt": common.iso(row["createdAt"])}


def _note_dto(note: dict, addenda: list, names: dict) -> dict:
    return {
        "id": note["id"], "admissionId": note["admissionId"], "visitId": note["visitId"],
        "authorId": note["authorId"], "authorName": names.get(note["authorId"], "Staff"),
        "noteType": note["noteType"], **{k: note[k] for k in SOAP}, "status": note["status"],
        "signedAt": common.iso(note["signedAt"]), "isPrivate": note["isPrivate"],
        "entryMode": note["entryMode"], "createdAt": common.iso(note["createdAt"]),
        "addenda": [_addendum_dto(a, names) for a in addenda],
    }


def _soap(values: dict) -> dict:
    """Trimmed, with empty sections as None so blanks are not stored."""
    return {k: common.trimmed(values.get(k)) for k in SOAP}


def _can_read(note: dict, user: User) -> bool:
    """Its author always; anyone else only once it is signed and not private."""
    return note["authorId"] == user.id or (note["status"] == "Signed" and not note["isPrivate"])


# -- Visits --

def _visits(conn, user: User, admission_id: str, direction: str) -> list[dict]:
    return repo.visits(conn, user.tenant_id, admission_id, direction)


def _open_visit(conn, user: User, admission_id: str) -> dict | None:
    return repo.open_visit(conn, user.tenant_id, admission_id, user.id)


def start_visit(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    try:
        with request.app.state.engine.begin() as conn:
            admission = _admission(conn, request, user, admission_id, True)
            if _open_visit(conn, user, admission["id"]):
                raise common.conflict(ALREADY_OPEN)
            row = repo.insert_visit(conn, {
                "tenantId": user.tenant_id, "branchId": admission["branchId"],
                "admissionId": admission["id"], "patientId": admission["patientId"],
                "doctorId": user.id, "visitType": dto["visitType"], "startedAt": common.now(),
                "remarks": common.trimmed(dto.get("remarks")), "source": "manual"})
            common.audit(conn, request, user, "CREATE", "ipd_doctor_visit", row["id"], new={
                "admissionId": row["admissionId"], "visitType": row["visitType"]})
            return _visit_dto(row, people.names(conn, [user.id])[user.id])
    except IntegrityError as error:
        # Two taps at once: the partial unique index lets only one through.
        if getattr(error.orig, "pgcode", None) == "23505":
            raise common.conflict(ALREADY_OPEN) from None
        raise


def end_visit(request: Request, user: User, visit_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        visit = repo.lock_visit(conn, visit_id, user.tenant_id)
        if not visit:
            raise not_found("Visit not found")
        _admission(conn, request, user, visit["admissionId"])
        if visit["doctorId"] != user.id:
            raise forbidden("Only the visiting doctor can end a visit")
        if visit["endedAt"]:
            raise common.conflict("This visit has already ended")
        row = repo.update_visit(conn, visit, {"endedAt": common.now()})
        common.audit(conn, request, user, "UPDATE", "ipd_doctor_visit", row["id"],
                     new={"ended": True})
        return _visit_dto(row, people.names(conn, [user.id])[user.id])


def list_visits(request: Request, user: User, admission_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id)
        visits = _visits(conn, user, admission["id"], "DESC")
        names = people.names(conn, [v["doctorId"] for v in visits])
        return [_visit_dto(v, names[v["doctorId"]]) for v in visits]


def _summary(visits: list[dict], names: dict, zone: ZoneInfo) -> dict:
    """`visits` oldest first. Days are clinic-local dates, newest first."""
    days: dict = {}
    for visit in visits:
        date = chart.local(visit["startedAt"], zone).date().isoformat()
        day = days.setdefault(date, {"date": date, "count": 0, "visits": []})
        day["count"] += 1
        day["visits"].append({
            "id": visit["id"], "doctorId": visit["doctorId"],
            "doctorName": names[visit["doctorId"]], "visitType": visit["visitType"],
            "startedAt": common.iso(visit["startedAt"])})
    today = chart.local(common.now(), zone).date().isoformat()
    last = visits[-1] if visits else None
    return {
        "totalVisits": len(visits),
        "visitsToday": days[today]["count"] if today in days else 0,
        "distinctDoctors": len({v["doctorId"] for v in visits}),
        "lastVisit": {
            "doctorId": last["doctorId"], "doctorName": names[last["doctorId"]],
            "visitType": last["visitType"], "startedAt": common.iso(last["startedAt"]),
        } if last else None,
        "days": [days[key] for key in sorted(days, reverse=True)],
    }


def visit_summary(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id)
        visits = _visits(conn, user, admission["id"], "ASC")
        names = people.names(conn, [v["doctorId"] for v in visits])
        summary = _summary(visits, names, chart.clinic_zone(conn, user.tenant_id))
    mine = next((v for v in visits if v["doctorId"] == user.id and not v["endedAt"]), None)
    return {**summary,
            "myOpenVisit": _visit_dto(mine, names[mine["doctorId"]]) if mine else None}


# -- Clinical notes --

def list_notes(request: Request, user: User, admission_id: str, limit) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id)
        # Others' drafts and private notes never leave the database.
        notes = repo.list_notes(conn, user.tenant_id, admission["id"], user.id,
                                common.clamp_limit(limit, 200, 1000))
        addenda = repo.addenda_for(conn, user.tenant_id, [n["id"] for n in notes])
        names = people.names(conn, [r["authorId"] for r in [*notes, *addenda]])
        return [_note_dto(n, [a for a in addenda if a["noteId"] == n["id"]], names)
                for n in notes]


def _visit_for_note(conn, user: User, admission_id: str, requested) -> str | None:
    """The visit named, else the author's open one."""
    if requested:
        visit = repo.visit_on_admission(conn, user.tenant_id, admission_id, requested)
        if not visit:
            raise not_found("Visit not found on this admission")
        return visit["id"]
    visit = _open_visit(conn, user, admission_id)
    return visit["id"] if visit else None


def create_note(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        soap = _soap(dto)
        if not any(soap.values()):
            raise ApiError(422, NOTHING_WRITTEN)
        visit_id = _visit_for_note(conn, user, admission["id"], dto.get("visitId"))
        draft_id = claim_ai_draft(conn, user, dto.get("aiDraftId"), admission["id"],
                                  ("ipd_round_note",))
        private = dto.get("isPrivate")
        row = repo.insert_note(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "visitId": visit_id, "authorId": user.id, "noteType": dto["noteType"], **soap,
            "status": "Draft", "createdAt": common.now(),
            "isPrivate": False if private is None else private,
            "entryMode": "ai" if draft_id else "manual", "aiDraftId": draft_id})
        common.audit(conn, request, user, "CREATE", "ipd_clinical_note", row["id"], new={
            k: row[k] for k in ("admissionId", "noteType", "visitId", "isPrivate")})
        return _note_dto(row, [], people.names(conn, [user.id]))


def _note(conn, request: Request, user: User, note_id: str, lock: bool = True) -> dict:
    """A note the caller may read. Another's draft or private note does not exist to them."""
    note = repo.find_note(conn, user.tenant_id, note_id, lock)
    if not note or not _can_read(note, user):
        raise not_found("Note not found")
    _admission(conn, request, user, note["admissionId"])
    return note


def _own_note(conn, request: Request, user: User, note_id: str) -> dict:
    note = _note(conn, request, user, note_id)
    if note["authorId"] != user.id:
        raise forbidden("Only the author can change this note")
    return note


def update_note(request: Request, user: User, note_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        note = _own_note(conn, request, user, note_id)
        if note["status"] == "Signed":
            raise common.conflict("A signed note cannot be edited. Add an addendum instead.")
        soap = _soap({k: note[k] if dto.get(k) is None else dto[k] for k in SOAP})
        if not any(soap.values()):
            raise ApiError(422, NOTHING_WRITTEN)
        changes = dict(soap)
        if "isPrivate" in dto:
            changes["isPrivate"] = dto["isPrivate"]
        row = repo.update_note(conn, note, changes)
        common.audit(conn, request, user, "UPDATE", "ipd_clinical_note", row["id"],
                     new={"edited": True, "isPrivate": row["isPrivate"]})
        return _note_dto(row, [], people.names(conn, [user.id]))


def delete_draft(request: Request, user: User, note_id: str) -> None:
    with request.app.state.engine.begin() as conn:
        note = _own_note(conn, request, user, note_id)
        if note["status"] == "Signed":
            raise common.conflict("A signed note is part of the record")
        repo.update_note(conn, note, {"deletedAt": common.now()})
        common.audit(conn, request, user, "DELETE", "ipd_clinical_note", note["id"],
                     old={"admissionId": note["admissionId"], "status": "Draft"})


def sign_note(request: Request, user: User, note_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        note = _own_note(conn, request, user, note_id)
        if note["status"] == "Signed":
            raise common.conflict("This note is already signed")
        if not any(_soap(note).values()):
            raise ApiError(422, "An empty note cannot be signed")
        row = repo.update_note(conn, note, {"status": "Signed", "signedAt": common.now()})
        common.audit(conn, request, user, "UPDATE", "ipd_clinical_note", row["id"],
                     new={"signed": True, "noteType": row["noteType"]})
        return _note_dto(row, [], people.names(conn, [user.id]))


def add_addendum(request: Request, user: User, note_id: str, dto: dict) -> dict:
    written = dto["text"].strip()
    if len(written) < 3:
        raise ApiError(422, "Write the correction or addition")
    with request.app.state.engine.begin() as conn:
        note = _note(conn, request, user, note_id, lock=False)
        if note["status"] != "Signed":
            raise common.conflict("Only a signed note takes an addendum. Edit the draft instead.")
        row = repo.insert_addendum(conn, {
            "tenantId": user.tenant_id, "noteId": note["id"], "authorId": user.id,
            "text": written, "createdAt": common.now()})
        common.audit(conn, request, user, "CREATE", "ipd_note_addendum", row["id"],
                     new={"noteId": note["id"]})
        return _addendum_dto(row, people.names(conn, [user.id]))
