"""List, export, dashboard, queue and the single-appointment reads."""

import base64
import json
import math
import re
from datetime import UTC, date, datetime, timedelta

from fastapi import Request
from app.common.guards.auth import User, is_uuid
from app.core.branches import allowed_branch_ids, assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_reads_repository as repo
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.entity.appointments_entity import ACTIVE, OPD_VISIT_TYPES, WAITING, number
from app.modules.appointments.entity.appointments_entity import LINKED_PATIENT  # noqa: F401  (used by realtime_streams)

def meta_patients(conn, user: User, dto: dict) -> list[dict]:
    limit = 10 if dto.get("limit") is None else dto["limit"]
    return repo.search_patients(conn, user.tenant_id, (dto.get("q") or "").strip().lower(), limit)


def doctor_scope(user: User) -> str | None:
    """A doctor sees only their own diary (the role claim of the token decides)."""
    role = (user.role or "").strip().lower()
    return user.id if "doctor" in role or role in db.CLINICIAN_ROLES else None


def active_branch(request: Request) -> str | None:
    return request.headers.get("x-active-branch-id")


def _first_filter(query: dict, key: str):
    value = (query["filter"] or {}).get(key)
    return value[0] if isinstance(value, list) else value


def list_appointments(conn, request, user, query: dict, consultation_type: str | None,
                      include_all_doctors: bool) -> tuple[list, dict, dict]:
    scope = None if include_all_doctors else doctor_scope(user)
    if scope and query["filter"] is not None:
        query = {**query, "filter": {k: v for k, v in query["filter"].items() if k != "doctorId"}}
    branches = allowed_branch_ids(conn, user, active_branch(request),
                                  _first_filter(query, "branchId"))
    params: dict = {"tenant": user.tenant_id}
    where = ['a."tenantId" = :tenant', 'a."deletedAt" IS NULL']

    def one_of(column: str, name: str, values) -> None:
        keys = []
        for index, value in enumerate(values):
            params[f"{name}{index}"] = value
            keys.append(f":{name}{index}")
        where.append(f"{column} IN ({', '.join(keys)})" if keys else "1 = 0")

    one_of('a."branchId"', "branch", branches)
    if not _first_filter(query, "visitType"):
        one_of('a."visitType"::text', "opd", OPD_VISIT_TYPES)
    if scope:
        params["scope"] = scope
        where.append('a."doctorId" = :scope')
    wanted = (consultation_type or "").strip()
    like = lambda *words: " OR ".join(
        f"LOWER(COALESCE(a.{column}, '')) LIKE '%{word}%'"
        for word in words for column in ("reason", "notes"))
    words = {"Follow-up": ("follow-up", "follow up"), "Walk-in": ("walk-in", "walk in"),
             "Emergency": ("emergency", "urgent")}
    if wanted in words:
        where.append(f"({like(*words[wanted])})")
    elif wanted == "New Visit":
        where.append("NOT (" + like(*(w for group in words.values() for w in group)) + ")")
    found, meta, links = repo.page_ids(conn, query, where, params)
    items = mapper.load(conn, [str(r["id"]) for r in found], departed_doctors=True)
    return _list_items(conn, user.tenant_id, items), meta, links


def _list_items(conn, tenant_id: str, items: list[dict]) -> list[dict]:
    billing = mapper.billing_summaries(conn, tenant_id, [a["id"] for a in items])
    sittings = mapper.linked_sittings(conn, tenant_id, items)
    return [mapper.list_item(a, billing.get(a["id"]), sittings.get(a["id"], ())) for a in items]


_CSV_HEADERS = ("Token", "Date", "Start Time", "Patient", "Patient Number", "Doctor",
                "Department", "Branch", "Visit Type", "Status", "Payment Status", "Fee")


def _cell(value) -> str:
    value = "" if value is None else str(value)
    return '"' + value.replace('"', '""') + '"' if re.search(r'[",\r\n]', value) else value


def export(conn, request, user, query: dict, consultation_type, include_all_doctors) -> dict:
    raw = request.query_params.get("limit")
    try:
        wanted = float(raw) if raw is not None else 10000
    except ValueError:
        wanted = math.nan
    if not wanted or math.isnan(wanted):
        wanted = 10000
    wanted = int(min(wanted, 10000))
    found: list = []
    page = 1
    while len(found) < wanted:
        items, meta, _ = list_appointments(
            conn, request, user, {**query, "page": page, "limit": 100}, consultation_type,
            include_all_doctors)
        found += items
        if page >= meta["totalPages"] or not items:
            break
        page += 1
    keys = ("tokenNumber", "appointmentDate", "startTime", "patientName", "patientNumber",
            "doctorName", "departmentName", "branchName", "visitType", "status",
            "paymentStatus", "fee")
    lines = [",".join(_CSV_HEADERS)]
    lines += [",".join(_cell(item[k]) for k in keys) for item in found[:wanted]]
    content = ("﻿" + "\r\n".join(lines)).encode()
    return {"fileName": f"consultations-{db.today_utc()}.csv", "mimeType": "text/csv",
            "contentBase64": base64.b64encode(content).decode()}


def _scoped(conn, user, ids: list[str] | None, column: str, params: dict) -> str:
    if ids is None:
        return ""
    if not ids:
        return " AND 1 = 0"
    params["branches"] = ids
    return f" AND {column} IN :branches"


def _day_appointments(conn, user, where: str, params: dict, order: str) -> list[dict]:
    found = repo.day_ids(conn, user.tenant_id, where, order, params)
    return mapper.load(conn, [r["id"] for r in found])


def wait_minutes(appointment: dict, day: str) -> int:
    if appointment["appointmentDate"] != day or appointment["status"] not in ACTIVE:
        return 0
    try:
        start = datetime.fromisoformat(f"{day}T{appointment['startTime'][:5]}:00+00:00")
    except ValueError:
        return 0
    return max(0, math.floor((datetime.now(UTC) - start).total_seconds() / 60))


def round_half_up(value: float) -> int:
    return math.floor(value + 0.5)


def _average(values: list) -> int:
    return round_half_up(sum(values) / len(values)) if values else 0


def queue(conn, request, user, dto: dict) -> dict:
    doctor_id = doctor_scope(user) or dto.get("doctorId")
    day = dto.get("appointmentDate") or db.today_utc()
    params: dict = {"day": day}
    where = ' AND a."appointmentDate" = :day' + _scoped(
        conn, user, branch_filter_ids(conn, user, active_branch(request), dto.get("branchId")),
        'a."branchId"', params)
    if doctor_id:
        params["doctor"] = doctor_id
        where += ' AND a."doctorId" = :doctor'
    search = (dto.get("search") or "").strip().lower()
    if search:
        params["search"] = f"%{search}%"
        where += (' AND (LOWER(p."fullName") LIKE :search OR LOWER(p."patientNumber") LIKE :search'
                  " OR LOWER(COALESCE(a.\"tokenNumber\", '')) LIKE :search"
                  " OR LOWER(COALESCE(a.reason, '')) LIKE :search)")
    appointments = _day_appointments(conn, user, where, params, 'a."startTime", a."createdAt"')
    billing = mapper.billing_summaries(conn, user.tenant_id, [a["id"] for a in appointments])
    items = []
    for a in appointments:
        summary = billing.get(a["id"]) or {}
        items.append(mapper.queue_item(
            a, wait_minutes(a, day), summary.get("awaitingOnlinePaymentUntil"),
            summary.get("paymentState") == "paid" and summary["amountPaid"] > 0))
    waiting = [i["waitMinutes"] for i in items if i["status"] in WAITING]
    doctors, branches = {}, {}
    for item, a in zip(items, appointments):
        branches.setdefault(item["branchId"], {"branchId": item["branchId"],
                                               "branchName": item["branchName"]})
        doctor = doctors.setdefault(item["doctorId"], {
            "doctorId": item["doctorId"], "doctorName": item["doctorName"],
            "specialization": mapper.profile_field(a["doctor"], "specialization"),
            "branchId": item["branchId"], "branchName": item["branchName"],
            "waitingCount": 0, "inConsultationCount": 0, "activeCount": 0})
        doctor["waitingCount"] += item["status"] in WAITING
        doctor["inConsultationCount"] += item["status"] == "in_consultation"
        doctor["activeCount"] += item["status"] not in ("completed", "cancelled", "no_show")
    count = lambda *statuses: sum(i["status"] in statuses for i in items)
    return {
        "appointmentDate": day,
        "summary": {
            "inQueue": len(waiting), "nowServing": count("in_consultation"),
            "completed": count("completed"), "cancelled": count("cancelled", "no_show"),
            "avgWaitMinutes": _average(waiting),
            "longestWaitMinutes": max(waiting, default=0), "doctorCount": len(doctors),
        },
        "doctors": sorted(doctors.values(), key=lambda d: d["doctorName"].casefold()),
        "branches": sorted(branches.values(), key=lambda b: b["branchName"].casefold()),
        "items": items,
    }


def queue_display(conn, request, user, dto: dict) -> dict:
    """The waiting-room board: tokens and doctor names only."""
    branch_id = dto.get("branchId")
    data = queue(conn, request, user, {"branchId": branch_id})
    limit = dto.get("nextLimit") or 4
    board: dict = {}
    for item in data["items"]:
        doctor = board.setdefault(item["doctorId"], {
            "doctorId": item["doctorId"], "doctorName": item["doctorName"],
            "specialization": next((d["specialization"] for d in data["doctors"]
                                    if d["doctorId"] == item["doctorId"]), None),
            "nowServing": [], "next": [], "waitingCount": 0})
        token = item["tokenNumber"]
        if item["status"] == "in_consultation" and token:
            doctor["nowServing"].append(token)
        elif item["status"] == "checked_in":
            doctor["waitingCount"] += 1
            if token and len(doctor["next"]) < limit:
                doctor["next"].append(token)
    name = next((b["branchName"] for b in data["branches"] if b["branchId"] == branch_id), None)
    return {
        "appointmentDate": data["appointmentDate"],
        "branchName": name if branch_id else None,
        "generatedAt": db.js(datetime.now(UTC)),
        "doctors": sorted((d for d in board.values() if d["nowServing"] or d["waitingCount"]),
                          key=lambda d: d["doctorName"].casefold()),
    }


_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
_DASHBOARD_STATUS = {"scheduled": "Waiting", "confirmed": "Waiting", **mapper.STATUS_LABELS}
_ACTIVITY = {"completed": "Consultation completed", "confirmed": "Appointment confirmed",
             "checked_in": "Patient checked in", "in_consultation": "Consultation in progress",
             "no_show": "No-show recorded", "cancelled": "Appointment cancelled"}
_TYPE_COLOURS = (("New Visit", "var(--brand-primary)"), ("Follow-up", "#10b981"),
                 ("Walk-in", "#f59e0b"), ("Emergency", "#ef4444"), ("Teleconsult", "#8b5cf6"))


def _classify(a: dict) -> str:
    """The dashboard's order: emergency before follow-up before walk-in."""
    value = f"{a['reason'] or ''} {a['notes'] or ''}".lower()
    if "emergency" in value or "urgent" in value:
        return "Emergency"
    if "follow-up" in value or "follow up" in value:
        return "Follow-up"
    if "walk-in" in value or "walk in" in value:
        return "Walk-in"
    return "New Visit"


def _ago(value: str) -> str:
    seconds = (datetime.now(UTC) - datetime.fromisoformat(value.replace("Z", "+00:00")))
    minutes = math.floor(seconds.total_seconds() / 60)
    if minutes < 1:
        return "Just now"
    if minutes < 60:
        return f"{minutes} min ago"
    if minutes < 1440:
        return f"{minutes // 60} hr ago"
    days = minutes // 1440
    return f"{days} day{'' if days == 1 else 's'} ago"


def dashboard(conn, request, user, dto: dict) -> dict:
    branches = allowed_branch_ids(conn, user, active_branch(request), dto.get("branchId"))
    day = dto.get("appointmentDate") or db.today_utc()
    end = date.fromisoformat(day[:10])
    days = [(end - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    params: dict = {"start": days[0], "day": day}
    where = ' AND a."appointmentDate" BETWEEN :start AND :day' + _scoped(
        conn, user, branches, 'a."branchId"', params)
    appointments = _day_appointments(conn, user, where, params,
                                     'a."appointmentDate" DESC, a."startTime", a."createdAt"')
    today = [a for a in appointments if a["appointmentDate"] == day]
    of = lambda *statuses: [a for a in today if a["status"] in statuses]
    fee = lambda a: number(mapper.profile_field(a["doctor"], "consultationFee"))
    follow_params: dict = {"tenant": user.tenant_id, "day": day}
    follow_where = _scoped(conn, user, branches, 'a."branchId"', follow_params)
    due = repo.follow_ups_due(conn, user.tenant_id, day, follow_where, follow_params)
    flow = []
    for value in days:
        of_day = [a for a in appointments if a["appointmentDate"] == value]
        flow.append({
            "date": f"{value[8:10]} {_MONTHS[int(value[5:7]) - 1]}",
            "appointments": len(of_day),
            "walkins": sum(_classify(a) == "Walk-in" for a in of_day),
            "teleconsult": sum(a["visitType"] == "Teleconsultation" for a in of_day)})
    kinds = [("Teleconsult" if a["visitType"] == "Teleconsultation" else _classify(a))
             for a in today]
    load: dict = {}
    for a in today:
        load[a["department"]["name"]] = load.get(a["department"]["name"], 0) + 1

    activity = []
    for a in sorted(appointments, key=lambda a: a["updatedAt"], reverse=True)[:6]:
        prescribed = a["prescriptionStatus"] == "prescribed"
        activity.append({
            "id": f"appointment:{a['id']}",
            "action": "Prescription generated" if prescribed
            else _ACTIVITY.get(a["status"], "Appointment updated"),
            "detail": f"{mapper.name_of(a['doctor'])} — {a['patient']['fullName']}"
                      f" ({a['department']['name']})",
            "time": _ago(a["prescribedAt"] if prescribed and a["prescribedAt"]
                         else a["updatedAt"]),
            "type": "prescribed" if prescribed
            else a["status"] if a["status"] in _ACTIVITY else "checked_in"})

    return {
        "appointmentDate": day,
        "kpis": {
            "totalToday": len(today), "inQueue": len(of(*WAITING)),
            "inProgress": len(of("in_consultation")),
            "avgWaitMinutes": _average([wait_minutes(a, day) for a in of(*WAITING)]),
            "todayRevenue": round_half_up(sum(fee(a) for a in of("completed"))),
        },
        "secondaryStats": {
            "completedToday": len(of("completed")), "followUpsDue": due,
            "noShows": len(of("no_show")),
            "teleconsultsToday": sum(a["visitType"] == "Teleconsultation" for a in today),
        },
        "patientFlow7Days": flow,
        "visitTypeBreakdown": [{"name": n, "value": kinds.count(n), "color": c}
                               for n, c in _TYPE_COLOURS],
        "departmentLoad": sorted(({"dept": d, "patients": n} for d, n in load.items()),
                                 key=lambda entry: -entry["patients"]),
        "recentActivity": activity,
        "todayConsultations": [{
            "id": a["id"], "tokenNo": a["tokenNumber"], "patientId": a["patientId"],
            "patientName": a["patient"]["fullName"],
            "patientAge": db.age(a["patient"]["dateOfBirth"]),
            "patientGender": a["patient"]["gender"], "doctorId": a["doctorId"],
            "doctorName": mapper.name_of(a["doctor"]), "department": a["department"]["name"],
            "type": _classify(a),
            "mode": "Video" if a["visitType"] == "Teleconsultation" else "In-Person",
            "status": _DASHBOARD_STATUS[a["status"]], "fee": round_half_up(fee(a)),
        } for a in today],
    }


def get(conn, user, appointment_id: str, *, check_branch: bool = True) -> dict:
    appointment = mapper.find(conn, user.tenant_id, appointment_id)
    if check_branch:
        assert_branch_allowed(conn, user, appointment["branchId"])
    return mapper.list_item(appointment, _billing(conn, user, appointment["id"]))


def _billing(conn, user, appointment_id: str) -> dict:
    """The single-appointment summary: the billing mapper leaves out the payment deadline."""
    invoice = mapper.invoice_of(conn, user.tenant_id, appointment_id)
    return mapper.billing_summary(appointment_id,
                                  invoice and {**invoice, "paymentDeadlineAt": None})


def billing(conn, user, appointment_id: str) -> dict:
    return _billing(conn, user, mapper.find(conn, user.tenant_id, appointment_id)["id"])


def status_history(conn, user, appointment_id: str) -> list[dict]:
    appointment = mapper.find(conn, user.tenant_id, appointment_id)
    entries = repo.appointment_log(conn, user.tenant_id, appointment["id"])
    events = []
    for entry in entries:
        new, old = entry["newData"] or {}, entry["oldData"] or {}
        kind = ("booked" if entry["action"] == "CREATE"
                else "status" if entry["action"] == "STATUS_CHANGE"
                else "rescheduled" if entry["action"] == "UPDATE"
                and new.get("operation") == "reschedule" else None)
        if kind:
            events.append((entry, kind, new, old))
    actors = db.users(conn, [e["actorUserId"] for e, *_ in events
                             if e["actorUserId"] != "00000000-0000-0000-0000-000000000000"])

    def actor(user_id):
        profile = (actors.get(user_id) or {}).get("profile") or {}
        return " ".join(filter(None, ((profile.get(k) or "").strip()
                                      for k in ("firstName", "lastName")))) or None

    word = lambda value: value.strip() or None if isinstance(value, str) else None
    return [{
        "at": entry["createdAt"], "kind": kind, "status": word(new.get("status")),
        "previousStatus": word(old.get("status")), "actorName": actor(entry["actorUserId"]),
        "actorNamespace": entry["actorNamespace"],
        "cancellationReason": word(new.get("cancellationReason")),
        "appointmentDate": word(new.get("appointmentDate")),
        "startTime": word(new.get("startTime")),
    } for entry, kind, new, old in events]


def prescription(conn, user, appointment_id: str) -> dict:
    return mapper.prescription_detail(mapper.find(conn, user.tenant_id, appointment_id))


def services(conn, user, appointment_id: str) -> list[dict]:
    mapper.find(conn, user.tenant_id, appointment_id)
    found = repo.service_lines(conn, user.tenant_id, appointment_id)
    return [service_line(row) for row in found]


def service_line(row: dict) -> dict:
    """The raw entity: decimals reach the client as text."""
    return {**row, "createdAt": db.wall_clock(row["createdAt"]),
            "updatedAt": db.wall_clock(row["updatedAt"]), "unitPrice": f"{row['unitPrice']:.2f}", "amount": f"{row['amount']:.2f}"}


def doctor_note(conn, user, appointment_id: str) -> dict | None:
    mapper.find(conn, user.tenant_id, appointment_id)
    note = repo.visible_doctor_note(conn, user.tenant_id, appointment_id, user.id,
                                    json.dumps([user.id]))
    return note and {**note, "createdAt": db.wall_clock(note["createdAt"]),
                     "updatedAt": db.wall_clock(note["updatedAt"])}


def board(conn, user, dto: dict) -> dict:
    day = dto.get("appointmentDate") or db.today_utc()
    search = (dto.get("search") or "").strip().lower()
    mine = repo.tenant_user(conn, user.tenant_id, user.id)
    if not mine:
        raise not_found("Doctor not found")
    doctor = db.users(conn, [mine["id"]])[mine["id"]]
    params: dict = {"day": day, "doctor": user.id}
    where = ' AND a."appointmentDate" = :day AND a."doctorId" = :doctor'
    if dto.get("branchId"):
        params["branch"] = dto["branchId"]
        where += ' AND a."branchId" = :branch'
    if search:
        params["search"] = f"%{search}%"
        where += (' AND (LOWER(p."fullName") LIKE :search OR LOWER(p."patientNumber") LIKE :search'
                  " OR LOWER(COALESCE(a.\"tokenNumber\", '')) LIKE :search"
                  " OR LOWER(COALESCE(a.reason, '')) LIKE :search)")
    appointments = _day_appointments(conn, user, where, params, 'a."startTime", a."createdAt"')
    items = [mapper.board_item(a) for a in appointments]
    profile = doctor["profile"] or {}
    name = mapper.doctor_name(profile)
    initials = "".join((profile.get(k) or "").strip()[:1]
                       for k in ("firstName", "lastName"))[:2].upper()
    branch = (appointments[0]["branch"]["name"] if appointments
              else (profile.get("branch_ref") or {}).get("name"))
    count = lambda *statuses: sum(a["status"] in statuses for a in appointments)
    return {
        "appointmentDate": day,
        "doctor": {"id": doctor["id"], "name": name,
                   "speciality": profile.get("specialization"), "branch": branch,
                   "avatar": initials or "DR", "status": "available"},
        "summary": {"total": len(items), "active": count(*ACTIVE), "completed": count("completed")},
        "items": items,
    }
