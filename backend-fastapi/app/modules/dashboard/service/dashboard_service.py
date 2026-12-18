"""The dashboard overview. Port of dashboard.service.ts and dashboard.repository.ts."""

import datetime as dt
import math
import re
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core.iso_dates import local_naive
from app.modules.dashboard.repository import dashboard_repository as repo
from app.modules.dashboard.entity.dashboard_entity import ACTIVITY, CANCELLED, COLORS, SCHEDULE_STATUS


def _day(value: str) -> dt.date:
    """Anything but a plain date fails in NestJS too (500)."""
    if len(value) != 10:
        raise ValueError("appointmentDate is not a calendar day")
    return dt.date.fromisoformat(value)


def _month(first: dt.date, offset: int) -> dt.date:
    index = first.year * 12 + first.month - 1 + offset
    return dt.date(index // 12, index % 12 + 1, 1)


def _midnight(day: dt.date) -> dt.datetime:
    return dt.datetime.combine(day, dt.time(), dt.UTC)


def _round(value) -> int:
    return math.floor(float(value) + 0.5)


def _one_decimal(value: float) -> float:
    found = float(Decimal(value).quantize(Decimal("0.1"), ROUND_HALF_UP))
    return int(found) if found.is_integer() else found


def _rupees(value) -> str:
    """`INR 1,23,457`."""
    amount = _round(value or 0)
    sign, digits = ("-", str(-amount)) if amount < 0 else ("", str(amount))
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return f"INR {sign}{','.join([*groups, tail])}"


def _clock(value: str) -> str:
    parts = [re.match(r"\s*[+-]?[0-9]+", p) for p in value.split(":")[:2]]
    if len(parts) < 2 or not all(parts):
        return value
    hour, minute = (int(p[0]) for p in parts)
    return f"{hour % 12 or 12:02d}:{minute:02d} {'PM' if hour >= 12 else 'AM'}"


def _ago(at: dt.datetime) -> str:
    minutes = max(int((dt.datetime.now(dt.UTC) - at).total_seconds() // 60), 0)
    if minutes < 1:
        return "Just now"
    if minutes < 60:
        return f"{minutes} min ago"
    if minutes < 1440:
        return f"{minutes // 60} hr ago"
    days = minutes // 1440
    return f"{days} day{'' if days == 1 else 's'} ago"


def _doctor_name(row) -> str:
    return f"{row['firstName'] or ''} {row['lastName'] or ''}".strip() or "Doctor"


def _visit_type(row) -> str:
    if row["visitType"] == "Teleconsultation":
        return "Teleconsult"
    words = f"{row['reason'] or ''} {row['notes'] or ''}".strip().lower()
    for label, needles in (("Follow-up", ("follow-up", "follow up")), ("Procedure", ("procedure",)),
                           ("Vaccination", ("vaccin",)), ("Check-up", ("check-up", "check up"))):
        if any(needle in words for needle in needles):
            return label
    return "Consultation"


def _required(value):
    """A removed patient or department makes NestJS fail (500) where it reads the name."""
    if value is None:
        raise RuntimeError("the appointment refers to a removed record")
    return value


def _departments(appointments: list) -> list:
    counts: dict = {}
    for row in appointments:
        name = row["department"] if row["department"] is not None else "General"
        counts[name] = counts.get(name, 0) + 1
    ordered = sorted(counts.items(), key=lambda item: -item[1])
    return [{"name": name, "value": _round(count / len(appointments) * 100),
             "color": COLORS[index % len(COLORS)]}
            for index, (name, count) in enumerate(ordered)]


def _top_doctors(appointments: list) -> list:
    doctors: dict = {}
    for row in appointments:
        if not row["doctorId"]:
            continue
        department = row["department"] if row["department"] is not None \
            else row["doctorDepartment"]
        found = doctors.setdefault(row["doctorId"], {
            "name": _doctor_name(row),
            "department": department if department is not None else "Department",
            "patients": set(), "completed": 0, "total": 0, "revenue": 0.0})
        found["total"] += 1
        found["patients"].add(row["patientId"])
        if row["status"] == "completed":
            found["completed"] += 1
            found["revenue"] += float(row["consultationFee"] or 0)
    ranked = [{
        "userId": str(user_id), "name": d["name"], "department": d["department"],
        "patients": len(d["patients"]),
        "rating": _one_decimal(3 + d["completed"] / d["total"] * 2),
        "revenue": _round(d["revenue"]),
    } for user_id, d in doctors.items()]
    return sorted(ranked, key=lambda d: -d["revenue"])[:5]


def _recent(appointments: list, payments: list, registrations: list) -> list:
    items = []
    for row in appointments:
        action, kind = ACTIVITY.get(row["status"], ("New appointment booked", "appointment"))
        items.append((row["updatedAt"].replace(tzinfo=dt.UTC), f"appointment:{row['id']}", action,
                      f"{_required(row['patient'])} with {_doctor_name(row)}", kind))
    items += [(row["paidAt"], f"payment:{row['id']}", "Payment received",
               f"{_rupees(row['amount'])} - {row['invoiceNumber']} - {row['patient']}", "payment")
              for row in payments]
    items += [(row["createdAt"].replace(tzinfo=dt.UTC), f"patient:{row['patientId']}",
               "New patient registered", row["patient"], "new") for row in registrations]
    items.sort(key=lambda item: item[0], reverse=True)
    return [{"id": key, "action": action, "detail": detail, "time": _ago(at), "type": kind}
            for at, key, action, detail, kind in items[:7]]


def overview(engine: Engine, user: User, query: dict) -> dict:
    branch_id = query.get("branchId")
    params = {"tenant": user.tenant_id, "branch": branch_id}
    with engine.connect() as conn:
        if branch_id and not repo.branch_exists(conn, params):
            raise bad_request("Invalid branch filter")
        given = query.get("appointmentDate")
        today = _day(given if given is not None else dt.datetime.now(dt.UTC).date().isoformat())
        month_start = today.replace(day=1)
        week = [today - dt.timedelta(days=6 - n) for n in range(7)]
        monthly = repo.appointments(conn, params, branch_id, month_start, today)
        weekly = repo.appointments(conn, params, branch_id, week[0], today)
        total_patients = repo.count_appointment_patients(conn, params, branch_id) if branch_id \
            else repo.count_links(conn, params)
        month_total = repo.invoices(conn, params, branch_id, _midnight(month_start),
                                _midnight(_month(month_start, 1)))[0]
        outstanding = repo.invoices(conn, params, branch_id)[1]
        new_patients = repo.count_appointment_patients(conn, params, branch_id, week[0], today) \
            if branch_id else repo.count_links(
                conn, params, local_naive(_midnight(week[0])),
                local_naive(_midnight(today + dt.timedelta(days=1))))
        trend = []
        for offset in range(5, -1, -1):
            start = _month(month_start, -offset)
            end = _month(start, 1)
            trend.append({
                "month": f"{start:%b}",
                "revenue": _round(repo.invoices(conn, params, branch_id, _midnight(start),
                                            _midnight(end))[0]),
                "patients": repo.count_appointment_patients(
                    conn, params, branch_id, start, end - dt.timedelta(days=1)),
            })
        doctors = repo.count_staff(conn, params, branch_id, True)
        staff = repo.count_staff(conn, params, branch_id, False)
        payments = repo.payments(conn, params, branch_id)
        registrations = repo.registrations(conn, params, branch_id)

    todays = [a for a in weekly if a["appointmentDate"] == today]
    top = _top_doctors(monthly)
    cancelled = sum(a["status"] in CANCELLED for a in monthly)
    return {
        "summary": {
            "todayAppointments": len(todays), "totalPatients": total_patients,
            "monthlyRevenue": _round(month_total), "activeDoctors": doctors, "totalStaff": staff,
        },
        "banner": {
            "completedToday": sum(a["status"] == "completed" for a in todays),
            "inProgressToday": sum(a["status"] == "in_consultation" for a in todays),
            "upcomingToday": sum(a["status"] in ("scheduled", "confirmed", "checked_in")
                                 for a in todays),
        },
        "revenueTrend": trend,
        "weeklyAppointments": [{
            "day": f"{day:%a}",
            "booked": sum(a["appointmentDate"] == day for a in weekly),
            "completed": sum(a["appointmentDate"] == day and a["status"] == "completed"
                             for a in weekly),
            "cancelled": sum(a["appointmentDate"] == day and a["status"] in CANCELLED
                             for a in weekly),
        } for day in week],
        "departmentDistribution": _departments(monthly),
        "todaySchedule": [{
            "id": str(a["id"]), "time": _clock(a["startTime"]), "patient": _required(a["patient"]),
            "doctor": _doctor_name(a), "department": _required(a["department"]),
            "type": _visit_type(a),
            "status": SCHEDULE_STATUS.get(a["status"], "Upcoming"),
        } for a in sorted(todays, key=lambda a: a["startTime"])],
        "recentActivity": _recent(
            [*weekly, *(a for a in monthly if a["appointmentDate"] < week[0])],
            payments, registrations),
        "topDoctors": top,
        "footerStats": {
            "outstandingAmount": _round(outstanding),
            "newPatientsThisWeek": new_patients,
            "cancellationRate": _one_decimal(cancelled / len(monthly) * 100) if monthly else 0,
            "averageDoctorRating":
                _one_decimal(sum(d["rating"] for d in top) / len(top)) if top else 0,
        },
    }
