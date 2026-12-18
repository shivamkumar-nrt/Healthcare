"""Port of ipd-nursing.service.ts."""

import math
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden, not_found
from app.core.iso_dates import parse
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_beds.service.ipd_beds_allotment_service import load_active_isolation
from app.modules.ipd_clinical.service import ipd_clinical_chart_service as chart
from app.modules.ipd_clinical.service import ipd_clinical_vitals_service as vitals
from app.modules.ipd_clinical.service.ipd_clinical_drafts_service import claim_ai_draft
from app.modules.ipd_nursing.repository import ipd_nursing_repository as repo
from app.modules.ipd_nursing.entity.ipd_nursing_entity import (
    CLOSED, DUE_SOON, HANDOVERS, HOUR, INTAKE_TYPES, IO_BACKDATE_LIMIT, IO_LIST_LIMIT, IO_WINDOW,
    NURSING_NOTES, OUTPUT_TYPES, SHIFTS)



# -- Shared --

def _admission(conn, request: Request, user: User, admission_id: str, active: bool) -> dict:
    return chart.writable_admission(conn, request, user, admission_id, CLOSED if active else None)


def _shift_of(at: datetime, zone: ZoneInfo) -> str:
    hour = chart.local(at, zone).hour
    return "Morning" if 6 <= hour < 14 else "Evening" if 14 <= hour < 22 else "Night"


# -- Intake and output --

def _io_dto(row: dict, names: dict, zone: ZoneInfo) -> dict:
    return {
        "id": row["id"], "kind": row["kind"], "type": row["type"], "amountMl": row["amountMl"],
        "recordedAt": common.iso(row["recordedAt"]),
        "shift": _shift_of(row["recordedAt"], zone),
        "recordedByName": names.get(row["recordedByUserId"], "Staff"), "note": row["note"],
    }


def _balance(rows: list[dict], now: datetime) -> dict:
    """Totals of the last 24 hours."""
    totals = {"Intake": 0, "Output": 0}
    for row in rows:
        if now - 24 * HOUR <= row["recordedAt"] <= now:
            totals[row["kind"]] += row["amountMl"]
    return {"intakeMl": totals["Intake"], "outputMl": totals["Output"],
            "balanceMl": totals["Intake"] - totals["Output"]}


def record_io(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        allowed = INTAKE_TYPES if dto["kind"] == "Intake" else OUTPUT_TYPES
        if dto["type"] not in allowed:
            raise ApiError(422, f"{dto['type']} is not a type of {dto['kind'].lower()}")
        now = common.now()
        at = common.naive_utc(parse(dto["recordedAt"])) if dto.get("recordedAt") else now
        if at > now + timedelta(minutes=5):
            raise ApiError(422, "The time cannot be in the future")
        if at < now - IO_BACKDATE_LIMIT:
            raise ApiError(422, "Entries can be backdated by 12 hours at most")
        row = repo.insert_io(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "kind": dto["kind"], "type": dto["type"], "amountMl": int(dto["amountMl"]),
            "recordedAt": at, "recordedByUserId": user.id,
            "note": common.trimmed(dto.get("note")), "createdAt": now})
        common.audit(conn, request, user, "CREATE", "ipd_intake_output", row["id"], new={
            "admissionId": admission["id"], "kind": row["kind"], "type": row["type"],
            "amountMl": row["amountMl"]})
        return _io_dto(row, people.names(conn, [user.id]), chart.clinic_zone(conn, user.tenant_id))


def _io_chart(conn, user: User, admission_id: str) -> dict:
    now = common.now()
    rows = repo.find_io(conn, user.tenant_id, admission_id, IO_LIST_LIMIT)
    recent = [r for r in rows if r["recordedAt"] >= now - IO_WINDOW]
    names = people.names(conn, [r["recordedByUserId"] for r in recent])
    zone = chart.clinic_zone(conn, user.tenant_id)
    last_day = [r for r in rows if r["recordedAt"] >= now - 24 * HOUR]
    return {
        "entries": [_io_dto(r, names, zone) for r in recent],
        "last24h": _balance(rows, now),
        "byShift": [{"shift": shift, **_balance(
            [r for r in last_day if _shift_of(r["recordedAt"], zone) == shift], now)}
            for shift in SHIFTS],
    }


def list_io(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, False)
        return _io_chart(conn, user, admission["id"])


# -- Care plans --

def _plan_dtos(conn, user: User, plans: list[dict]) -> list[dict]:
    names = people.names(conn, [p[k] for p in plans for k in ("createdByUserId", "resolvedByUserId")])
    today = chart.local(common.now(), chart.clinic_zone(conn, user.tenant_id)).date().isoformat()
    found = []
    for plan in plans:
        due = plan["reviewDue"] and str(plan["reviewDue"])
        found.append({
            "id": plan["id"], "admissionId": plan["admissionId"], "problem": plan["problem"],
            "goal": plan["goal"], "interventions": plan["interventions"],
            "status": plan["status"], "reviewDue": due,
            "isReviewOverdue": plan["status"] == "Active" and bool(due) and due < today,
            "createdByName": names.get(plan["createdByUserId"], "Staff"),
            "createdAt": common.iso(plan["createdAt"]),
            "resolvedByName": names.get(plan["resolvedByUserId"])
            if plan["resolvedByUserId"] else None,
            "resolvedAt": common.iso(plan["resolvedAt"]),
            "resolutionNote": plan["resolutionNote"],
        })
    return found


def _plans(conn, user: User, admission_id: str, where: str = "", limit: int = 200) -> list[dict]:
    return repo.find_plans(conn, user.tenant_id, admission_id, where, limit)


def list_care_plans(request: Request, user: User, admission_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, False)
        return _plan_dtos(conn, user, _plans(conn, user, admission["id"]))


def create_care_plan(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        row = repo.insert_plan(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "problem": dto["problem"].strip(), "goal": dto["goal"].strip(),
            "interventions": dto["interventions"].strip(), "status": "Active",
            "reviewDue": dto.get("reviewDue"), "createdByUserId": user.id,
            "createdAt": common.now()})
        common.audit(conn, request, user, "CREATE", "ipd_care_plan", row["id"],
                     new={"admissionId": admission["id"]})
        return _plan_dtos(conn, user, [row])[0]


def _open_plan(conn, request: Request, user: User, plan_id: str) -> dict:
    plan = repo.lock_plan(conn, user.tenant_id, plan_id)
    if not plan:
        raise not_found("Care plan not found")
    _admission(conn, request, user, plan["admissionId"], True)
    return {**plan, "reviewDue": plan["reviewDue"] and str(plan["reviewDue"])}


def update_care_plan(request: Request, user: User, plan_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        plan = _open_plan(conn, request, user, plan_id)
        if plan["status"] != "Active":
            raise common.conflict("A resolved care plan cannot be edited")
        changes = {k: dto[k].strip() for k in ("problem", "goal", "interventions") if k in dto}
        if "reviewDue" in dto:
            changes["reviewDue"] = dto["reviewDue"]
        saved = repo.update_plan(conn, plan, changes)
        common.audit(conn, request, user, "UPDATE", "ipd_care_plan", plan["id"],
                     new={"edited": True})
        return _plan_dtos(conn, user, [saved])[0]


def resolve_care_plan(request: Request, user: User, plan_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        plan = _open_plan(conn, request, user, plan_id)
        if plan["status"] != "Active":
            raise common.conflict("This care plan is already resolved")
        saved = repo.update_plan(conn, plan, {
            "status": "Resolved", "resolvedByUserId": user.id, "resolvedAt": common.now(),
            "resolutionNote": common.trimmed(dto.get("resolutionNote"))})
        common.audit(conn, request, user, "STATUS_CHANGE", "ipd_care_plan", plan["id"],
                     old={"status": "Active"}, new={"status": "Resolved"})
        return _plan_dtos(conn, user, [saved])[0]


# -- Handover --

def _handover_dto(row: dict, names: dict) -> dict:
    seen = row["acknowledgedByUserId"]
    return {
        "id": row["id"], "admissionId": row["admissionId"], "shift": row["shift"],
        "fromName": names.get(row["fromUserId"], "Staff"), "situation": row["situation"],
        "background": row["background"], "assessment": row["assessment"],
        "recommendation": row["recommendation"],
        "handedOverAt": common.iso(row["handedOverAt"]),
        "acknowledgedByName": names.get(seen) if seen else None,
        "acknowledgedAt": common.iso(row["acknowledgedAt"]),
    }


def _handovers(conn, user: User, admission_id: str) -> list[dict]:
    rows = repo.find_handovers(conn, user.tenant_id, admission_id)
    names = people.names(conn, [r[k] for r in rows for k in ("fromUserId", "acknowledgedByUserId")])
    return [_handover_dto(r, names) for r in rows]


def list_handovers(request: Request, user: User, admission_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, False)
        return _handovers(conn, user, admission["id"])


def handover_draft(request: Request, user: User, admission_id: str) -> dict:
    """Pre-filled from the chart; only facts the chart holds. The recommendation is the nurse's."""
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, False)
        placed = chart.placed(admission)
        zone = chart.clinic_zone(conn, user.tenant_id)
        now = common.now()
        vital = repo.latest_vital(conn, user.tenant_id, admission["id"])
        orders = repo.active_orders(conn, user.tenant_id, admission["id"])
        plans = _plans(conn, user, admission["id"], " AND status = 'Active'", 5)
        io = _io_chart(conn, user, admission["id"])["last24h"]
        overdue = repo.count_overdue_doses(conn, user.tenant_id, admission["id"],
                                           now.replace(microsecond=0))
        alerts = repo.count_high_notes(conn, user.tenant_id, admission["id"])
        patient = repo.patient_allergies(conn, admission["patientId"])
    days = (now - admission["admittedOn"]) // timedelta(days=1) + 1
    allergies = [a for a in (patient["allergies"] or []) if a]
    if vital:
        minutes = max(0, math.floor((now - vital["recordedAt"]).total_seconds() / 60 + 0.5))
        bp = vitals.format_bp(vital["systolic"], vital["diastolic"])
        taken = [f"BP {bp}" if bp else None,
                 None if vital["pulse"] is None else f"pulse {vital['pulse']}",
                 None if vital["spo2"] is None else f"SpO2 {vital['spo2']}%",
                 None if vital["temperature"] is None else f"temp {vital['temperature']} F"]
        seen = (f"Last vitals {minutes} min ago: "
                + (", ".join(filter(None, taken))
                   or "no BP, pulse, SpO2 or temperature taken"))
        if vital["newsScore"] is not None:
            seen += f". Early warning score {vital['newsScore']} ({vital['newsBand']})"
    else:
        seen = "No vitals recorded yet"
    balance = io["balanceMl"]
    diagnosis = admission["provisionalDiagnosis"]
    return {
        "shift": _shift_of(now, zone),
        "situation": "\n".join((
            f"{placed['patientName']}, {placed['ward']} {placed['bedNumber']}. Day {days}"
            " of admission.",
            f"Admitted for: {'null' if diagnosis is None else diagnosis}")),
        "background": "\n".join(filter(None, (
            f"Allergies: {', '.join(allergies) if allergies else 'none recorded'}",
            "Active medicines: " + "; ".join(f"{o['name']} {o['detail']}" for o in orders)
            if orders else "No active medicine orders",
            "Care plan problems: " + "; ".join(p["problem"] for p in plans) if plans else None))),
        "assessment": "\n".join(filter(None, (
            seen,
            f"Fluid balance, last 24 h: in {io['intakeMl']} ml, out {io['outputMl']} ml"
            f" ({'+' if balance >= 0 else ''}{balance} ml)",
            f"{overdue} dose(s) overdue" if overdue > 0 else None,
            f"{alerts} high-priority nursing note(s) on the chart" if alerts > 0 else None))),
        "recommendation": "",
    }


def create_handover(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        now = common.now()
        shift = _shift_of(now, chart.clinic_zone(conn, user.tenant_id))
        draft_id = claim_ai_draft(conn, user, dto.get("aiDraftId"), admission["id"],
                                  ("ipd_handover",))
        row = repo.insert_handover(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "shift": shift, "fromUserId": user.id, "situation": dto["situation"].strip(),
            **{k: common.trimmed(dto.get(k))
               for k in ("background", "assessment", "recommendation")},
            "entryMode": "ai" if draft_id else "manual", "aiDraftId": draft_id,
            "handedOverAt": now, "createdAt": now})
        common.audit(conn, request, user, "CREATE", "ipd_handover", row["id"],
                     new={"admissionId": admission["id"], "shift": row["shift"]})
        return _handover_dto(row, people.names(conn, [user.id]))


def _chart_row(conn, user: User, table: str, row_id: str, missing: str) -> dict:
    row = repo.find_chart_row(conn, table, user.tenant_id, row_id)
    if not row:
        raise not_found(missing)
    return row


def _mark_acknowledged(conn, table: str, row_id: str, user: User, at: datetime,
                       already: str) -> None:
    done = repo.mark_acknowledged(conn, table, row_id, user.id, at)
    if not done:
        raise common.conflict(already)


def acknowledge_handover(request: Request, user: User, handover_id: str) -> dict | None:
    with request.app.state.engine.begin() as conn:
        handover = _chart_row(conn, user, HANDOVERS, handover_id, "Handover not found")
        _admission(conn, request, user, handover["admissionId"], False)
        if handover["fromUserId"] == user.id:
            raise forbidden("The nurse who handed over cannot acknowledge their own handover")
        _mark_acknowledged(conn, HANDOVERS, handover["id"], user, common.now(),
                           "This handover has already been acknowledged")
        common.audit(conn, request, user, "UPDATE", "ipd_handover", handover["id"],
                     new={"acknowledged": True})
        return next((h for h in _handovers(conn, user, handover["admissionId"])
                     if h["id"] == handover["id"]), None)


# -- High-priority notes --

def acknowledge_note(request: Request, user: User, note_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        note = _chart_row(conn, user, NURSING_NOTES, note_id, "Note not found")
        _admission(conn, request, user, note["admissionId"], False)
        if note["priority"] != "High":
            raise common.conflict("Only high-priority notes are acknowledged")
        if note["nurseUserId"] == user.id:
            raise forbidden("Someone other than the author must acknowledge a high-priority note")
        at = common.now()
        _mark_acknowledged(conn, NURSING_NOTES, note["id"], user, at,
                           "This note has already been acknowledged")
        common.audit(conn, request, user, "UPDATE", "ipd_nursing_note", note["id"],
                     new={"acknowledged": True})
        # NestJS echoes the id exactly as the URL gave it.
        return {"id": note_id, "acknowledgedAt": common.iso(at)}


# -- Vitals frequency --

def set_vitals_frequency(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    every = dto["everyMinutes"]
    every = None if every is None else int(every)
    with request.app.state.engine.begin() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        repo.set_vitals_frequency(conn, admission["id"], every)
        common.audit(conn, request, user, "UPDATE", "ipd_admission", admission["id"],
                     old={"vitalsEveryMinutes": admission["vitalsEveryMinutes"]},
                     new={"vitalsEveryMinutes": every})
    return {"vitalsEveryMinutes": every}


# -- Worklist --

def worklist(request: Request, user: User) -> list[dict]:
    """One row per admitted patient in scope, with what needs the nurse's attention."""
    with request.app.state.engine.connect() as conn:
        where = ['admission."tenantId" = :tenant', 'admission."deletedAt" IS NULL',
                 "admission.status = 'Active'"]
        params = {"tenant": user.tenant_id}
        common.branch_condition(conn, request, user, 'admission."branchId"', where, params)
        admissions = repo.worklist_admissions(conn, where, params)
        if not admissions:
            return []
        ids = [a["id"] for a in admissions]
        now = common.now()
        now_text = now.replace(microsecond=0)
        soon = (now + DUE_SOON).replace(microsecond=0)
        today = chart.local(now, chart.clinic_zone(conn, user.tenant_id)).date()
        latest_vitals = repo.latest_vitals_by_admission(conn, user.tenant_id, ids)
        doses = repo.doses_by_admission(conn, user.tenant_id, ids, now_text, soon)
        alerts = repo.alerts_by_admission(conn, user.tenant_id, ids)
        handovers = repo.handovers_by_admission(conn, user.tenant_id, ids)
        plans = repo.overdue_plans_by_admission(conn, user.tenant_id, ids, today)
        isolation = load_active_isolation(conn, user.tenant_id, ids)

    found = []
    for admission in admissions:
        key_id = admission["id"]
        vital = latest_vitals.get(key_id) or {}
        last = vital.get("recordedAt")
        due = vitals.due_at(last, vital.get("newsScore"), vital.get("newsBand"),
                            admission["vitalsEveryMinutes"])
        status = ("none" if due is None else "overdue" if due < now
                  else "due-soon" if due - now <= DUE_SOON else "ok")
        placed = chart.placed(admission)
        found.append({
            "admissionId": key_id, "patientName": placed["patientName"],
            "patientUhid": admission["patient_number"], "ward": placed["ward"],
            "bedNumber": placed["bedNumber"], "newsScore": vital.get("newsScore"),
            "newsBand": vital.get("newsBand"), "lastVitalsAt": common.iso(last),
            "vitalsDueAt": common.iso(due), "vitalsStatus": status,
            "vitalsEveryMinutes": admission["vitalsEveryMinutes"],
            "overdueDoses": doses.get(key_id, {}).get("overdue", 0),
            "dueSoonDoses": doses.get(key_id, {}).get("soon", 0),
            "unacknowledgedAlerts": alerts.get(key_id, {}).get("n", 0),
            "handoverPending": handovers.get(key_id, {}).get("acknowledged") is False,
            "carePlansOverdue": plans.get(key_id, {}).get("n", 0),
            "isolation": isolation.get(key_id, []),
        })
    found.sort(key=lambda r: (-(r["newsScore"] if r["newsScore"] is not None else -1),
                              -r["overdueDoses"], r["bedNumber"].casefold(), r["bedNumber"]))
    return found
