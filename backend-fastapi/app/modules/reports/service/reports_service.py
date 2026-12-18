"""TenantReportsService: the catalog, analytics, detail rows and exports."""

import json
import math
import re
import threading
import time
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from functools import cmp_to_key

from app.core import pdf
from app.common.filters.errors import bad_request
from app.core.ipd_second import locale_key
from app.modules.reports.repository import reports_repository as repo
from app.modules.reports.entity.reports_entity import COLORS, DEFINITIONS, PERIODS, REPORT_TYPES

def _columns(*pairs: str) -> list[dict]:
    return [dict(zip(("key", "label"), pair.split("=", 1), strict=True)) for pair in pairs]


COLUMNS = {
    "overview": _columns("source=Source", "date=Date", "reference=Reference", "status=Status",
                         "amount=Amount"),
    "revenue": _columns("date=Date", "invoiceNumber=Invoice", "patient=Patient",
                        "department=Department", "doctor=Doctor", "status=Status",
                        "paymentMethod=Payment", "total=Total", "paid=Paid", "due=Due"),
    "patients": _columns("date=Registered", "patientNumber=Patient No.", "patient=Patient",
                         "gender=Gender", "status=Status", "totalVisits=Visits",
                         "lastVisit=Last Visit"),
    "appointments": _columns("date=Date", "time=Time", "patient=Patient", "doctor=Doctor",
                             "department=Department", "branch=Branch", "visitType=Visit Type",
                             "status=Status"),
    "lab": _columns("date=Order Date", "orderId=Order", "patient=Patient", "doctor=Doctor",
                    "priority=Priority", "status=Status", "paymentStatus=Payment",
                    "amount=Amount"),
    "pharmacy": _columns("date=Date", "code=Sale", "customer=Customer", "branch=Branch",
                         "kind=Kind", "paymentMethod=Payment", "paymentStatus=Status",
                         "amount=Amount"),
    "procedures": _columns("date=Scheduled", "time=Time", "patient=Patient", "doctor=Doctor",
                           "procedure=Procedure", "branch=Branch", "room=Room", "status=Status",
                           "cost=Cost"),
    "communications": _columns("date=Date", "type=Type", "reference=Reference", "contact=Contact",
                               "owner=Owner", "status=Status", "duration=Duration"),
    "audit": _columns("date=Date", "action=Action", "entityType=Entity", "entityId=Entity ID",
                      "actor=Actor", "ip=IP"),
}
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

_TTL = 300
_MAX_ENTRIES = 250
_cache: dict[str, tuple[float, object]] = {}
_lock = threading.Lock()


def _cached(key: list, loader):
    name = json.dumps(key)
    found = _cache.get(name)
    if found and found[0] > time.monotonic():
        return found[1]
    value = loader()
    with _lock:
        now = time.monotonic()
        for stale in [k for k, (until, _) in _cache.items() if until <= now]:
            del _cache[stale]
        while len(_cache) >= _MAX_ENTRIES:
            del _cache[next(iter(_cache))]
        _cache[name] = (now + _TTL, value)
    return value


# Number and text formats

def num(value) -> float:
    """toNumber: parseFloat, else 0."""
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return 0.0
    return parsed if math.isfinite(parsed) else 0.0


def plain(value: float):
    """JSON writes an integral number without a fraction."""
    return int(value) if float(value).is_integer() else value


def _total(values) -> float:
    total = 0.0
    for value in values:
        total += value
    return total


def _sum(rows: list, key: str) -> float:
    return _total(num(row[key]) for row in rows)


def _round(value: float) -> int:
    return math.floor(value + 0.5)


def _fixed1(value: float) -> str:
    """Number.prototype.toFixed(1)."""
    return str(Decimal(value).quantize(Decimal("0.1"), ROUND_HALF_UP))


def _grouped(digits: str) -> str:
    """en-IN grouping: thousands, then lakhs and crores in pairs."""
    head, tail = digits[:-3], digits[-3:]
    if not head:
        return tail
    return re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head) + "," + tail


def format_inr(value: float) -> str:
    rounded = _round(value)
    sign = "-" if rounded < 0 or (rounded == 0 and value < 0) else ""
    return f"INR {sign}{_grouped(str(abs(rounded)))}"


def _currency(value: float) -> str:
    whole, fraction = str(Decimal(abs(value)).quantize(Decimal("0.01"), ROUND_HALF_UP)).split(".")
    return f"{'-' if value < 0 else ''}₹{_grouped(whole)}.{fraction}"


def date_label(value: datetime) -> str:
    """toLocaleDateString('en-IN') in the server's zone."""
    local = value.astimezone()
    month = "Sept" if local.month == 9 else _MONTHS[local.month - 1]
    return f"{local.day:02d} {month} {local.year}"


def _safe(value) -> str:
    return re.sub(r"\s+", " ", str(value)).strip() if value is not None else ""


def _or(value, fallback):
    """JavaScript's ??."""
    return fallback if value is None else value


def user_name(row: dict, prefix: str) -> str:
    name = " ".join(p for p in (row[f"{prefix}First"], row[f"{prefix}Last"]) if p)
    return name or row[f"{prefix}Email"] or "Unassigned"


def _percent(part: float, total: float) -> int:
    return 0 if total <= 0 else _round(part / total * 100)


def _average(values: list) -> float:
    return _total(values) / len(values) if values else 0.0


# Range and filters

def _day(value: str) -> datetime:
    """new Date(value.slice(0, 10) + 'T00:00:00.000Z'); a day past the month rolls over."""
    found = re.fullmatch(r"(?:\+00)?(\d{4})(?:-(\d\d)(?:-(\d\d))?)?", value[:10])
    if found:
        year, month, day = int(found[1]), int(found[2] or 1), int(found[3] or 1)
        if year and 1 <= month <= 12 and 1 <= day <= 31:
            return datetime(year, month, 1, tzinfo=UTC) + timedelta(days=day - 1)
    raise bad_request("Invalid custom report date range.")


def resolve_range(query: dict) -> tuple[datetime, datetime, str]:
    now = datetime.now(UTC)
    today = datetime(now.year, now.month, now.day, tzinfo=UTC)
    tomorrow = today + timedelta(days=1)
    period = query.get("period")
    if period == "daily":
        return today, tomorrow, "Last 1 day"
    if period == "weekly":
        return today - timedelta(days=6), tomorrow, "Last 7 days"
    if period == "custom":
        if not query.get("dateFrom") or not query.get("dateTo"):
            raise bad_request("dateFrom and dateTo are required for custom reports.")
        start = _day(query["dateFrom"])
        end = _day(query["dateTo"]) + timedelta(days=1)
        if start >= end:
            raise bad_request("Invalid custom report date range.")
        return start, end, f"{query['dateFrom']} to {query['dateTo']}"
    return today - timedelta(days=29), tomorrow, "Last 30 days"


def validate_filters(engine, tenant_id: str, query: dict) -> None:
    with engine.connect() as conn:
        for key in repo.FILTER_KEYS:
            if query.get(key) and not repo.filter_exists(conn, key, query[key], tenant_id):
                raise bad_request(f"Invalid or unauthorized {key} filter.")


def _contains(value, search: str) -> bool:
    return search.lower() in ("" if value is None else str(value)).lower()


def _in_range(value, start: datetime, end: datetime) -> bool:
    if not value:
        return False
    if not isinstance(value, datetime):
        value = datetime(value.year, value.month, value.day, tzinfo=UTC)
    return start <= value < end


# Per source: the date column, the (query key, row column) equality filters, the searched columns.
_FILTERS = {
    "invoices": ("invoiceDate", (("status", "status"), ("paymentMethod", "paymentMethod"),
                                 ("departmentId", "departmentId"), ("doctorId", "doctorId"),
                                 ("patientId", "patientId")),
                 ("invoiceNumber", "patientName", "status")),
    "patientLinks": ("createdAt", (("patientId", "patientId"), ("status", "status")),
                     ("patientName", "patientNumber", "status")),
    "appointments": ("appointmentDate", (("status", "status"), ("branchId", "branchId"),
                                         ("departmentId", "departmentId"),
                                         ("doctorId", "doctorId"), ("patientId", "patientId")),
                     ("patientName", "doctorEmail", "visitType", "status")),
    "labOrders": ("orderDate", (("status", "status"), ("doctorId", "doctorId"),
                                ("patientId", "patientId")),
                  ("id", "patientName", "status", "priority")),
    "pharmacySales": ("createdAt", (("status", "paymentStatus"),
                                    ("paymentMethod", "paymentMethod"),
                                    ("branchId", "branchId"), ("patientId", "patientId")),
                      ("code", "customerName", "patientName", "paymentStatus")),
    "procedureCases": ("scheduledDate", (("status", "status"), ("branchId", "branchId"),
                                         ("doctorId", "doctorId"), ("patientId", "patientId")),
                       ("patientName", "procedureName", "status", "roomLabel")),
    "callLogs": ("startedAt", (("status", "status"), ("patientId", "patientId")),
                 ("callNumber", "contactName", "agentName", "status", "outcome")),
    "supportTickets": ("createdAt", (("status", "status"),),
                       ("ticketNumber", "subject", "requesterName", "status", "category")),
    "activityLogs": ("createdAt", (("status", "action"),),
                     ("action", "entityType", "entityId", "actorUserId")),
}


def _filtered(data: dict, name: str, query: dict, start: datetime, end: datetime) -> list:
    column, equals, searched = _FILTERS[name]
    wanted = [(row_key, query[key]) for key, row_key in equals if query.get(key)]
    search = query.get("search")
    return [row for row in data[name]
            if _in_range(row[column], start, end)
            and all(row[key] == value for key, value in wanted)
            and (not search or any(_contains(row[key], search) for key in searched))]


# Catalog

def catalog(engine, tenant_id: str) -> dict:
    return _cached([tenant_id, "catalog"], lambda: _catalog(engine, tenant_id))


def _catalog(engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        branches = [{"id": str(r["id"]), "label": r["name"]}
                    for r in repo.named_rows(conn, "branches", tenant_id)]
        departments = [{"id": str(r["id"]), "label": r["name"]}
                       for r in repo.named_rows(conn, "departments", tenant_id)]
        doctors = repo.catalog_doctors(conn, tenant_id)
        patients = repo.catalog_patients(conn, tenant_id)
    return {
        "reports": DEFINITIONS,
        "periods": list(PERIODS),
        "exportFormats": ["csv", "pdf"],
        "filterOptions": {
            "branches": branches,
            "departments": departments,
            "doctors": [{"id": str(d["id"]), "label": " ".join(
                p for p in (d["First"], d["Last"]) if p) or d["email"] or "Unassigned"}
                for d in doctors],
            "patients": [{"id": str(p["patientId"]), "label": _safe(p["fullName"])
                          or _safe(p["patientNumber"]) or str(p["patientId"])} for p in patients],
        },
    }


# Analytics

def resolve_report(query: dict) -> str:
    report = _or(query.get("report"), _or(query.get("tab"), "overview"))
    return report if report in REPORT_TYPES else "overview"


def _sort_by(report: str, query: dict) -> str:
    requested = _or(query.get("sortBy"), "date")
    return requested if any(c["key"] == requested for c in COLUMNS[report]) else "date"


_KEY_FIELDS = ("period", "dateFrom", "dateTo", "branchId", "departmentId", "doctorId",
               "patientId", "status", "paymentMethod", "search")


def _cache_key(tenant_id: str, scope: str, query: dict) -> list:
    key = [tenant_id, scope, resolve_report(query)]
    key += [_or(query.get(name), "monthly" if name == "period" else None) for name in _KEY_FIELDS]
    if scope == "details":
        key += [_or(query.get("page"), 1), _or(query.get("limit"), 25),
                _sort_by(resolve_report(query), query), _or(query.get("sortOrder"), "DESC")]
    return key


def _data(engine, tenant_id: str, start: datetime, end: datetime, bypass: bool = False) -> dict:
    if bypass:
        return repo.load(engine, tenant_id, start, end)
    return _cached([tenant_id, "data", start.isoformat(), end.isoformat()],
                   lambda: repo.load(engine, tenant_id, start, end))


def analytics(engine, tenant_id: str, query: dict) -> dict:
    validate_filters(engine, tenant_id, query)
    return _cached(_cache_key(tenant_id, "analytics", query),
                   lambda: _analytics(engine, tenant_id, query))


def _stat(label: str, value, color: str | None = None) -> dict:
    stat = {"label": label, "value": str(value), "trend": "neutral", "trendValue": "Live data"}
    if color:
        stat["color"] = color
    return stat


def _count(rows: list, key: str, *values) -> int:
    return sum(1 for row in rows if row[key] in values)


def _months(start: datetime) -> list[tuple[datetime, datetime]]:
    """The six calendar months ending with the month the range starts in."""
    def month(offset: int) -> datetime:
        index = start.year * 12 + start.month - 1 + offset
        return datetime(index // 12, index % 12 + 1, 1, tzinfo=UTC)

    return [(month(i - 5), month(i - 4)) for i in range(6)]


def _tally(names) -> dict:
    counts: dict = {}
    for name in names:
        counts[name] = counts.get(name, 0) + 1
    return counts


def _ranked(counts: dict, limit: int) -> list:
    return sorted(counts.items(), key=lambda item: -item[1])[:limit]


def _by_department(invoices: list) -> list:
    total = _sum(invoices, "total")
    amounts: dict = {}
    for invoice in invoices:
        name = _or(invoice["departmentName"], "Others")
        amounts[name] = amounts.get(name, 0.0) + num(invoice["total"])
    return [{"name": name, "value": _percent(amount, total), "amount": plain(amount),
             "color": COLORS[i]} for i, (name, amount) in enumerate(_ranked(amounts, 6))]


def _demographics(links: list) -> list:
    buckets = {name: {"male": 0, "female": 0}
               for name in ("0-18", "19-30", "31-45", "46-60", "60+")}
    year = datetime.now(UTC).year
    for link in links:
        born = link["dateOfBirth"]
        age = max(0, year - born.year) if born else 0
        name = ("0-18" if age <= 18 else "19-30" if age <= 30 else "31-45" if age <= 45
                else "46-60" if age <= 60 else "60+")
        female = str(link["gender"] or "").lower().startswith("f")
        buckets[name]["female" if female else "male"] += 1
    return [{"name": name, **row} for name, row in buckets.items()]


def _doctors(appointments: list, invoices: list) -> list:
    doctors: dict = {}
    for appointment in appointments:
        row = doctors.setdefault(appointment["doctorId"], {
            "name": user_name(appointment, "doctor"), "patients": 0, "revenue": 0.0})
        row["patients"] += 1
        row["revenue"] += _sum(
            [i for i in invoices if i["appointmentId"] == appointment["id"]], "total")
    ranked = sorted(doctors.values(), key=lambda row: -row["patients"])[:6]
    return [{**row, "revenue": plain(row["revenue"]), "avgTime": 0, "satisfaction": 0}
            for row in ranked]


def _schedule(cases: list) -> list:
    buckets: dict = {}
    for case in cases:
        bucket = buckets.setdefault(case["scheduledDate"].isoformat(), {
            "scheduled": 0, "completed": 0, "cancelled": 0, "inProgress": 0, "totalCost": 0.0,
            "durations": []})
        bucket["scheduled"] += 1
        bucket["totalCost"] += num(case["totalCost"])
        if case["status"] == "Checked Out":
            bucket["completed"] += 1
        elif case["status"] in ("Cancelled", "Not Available"):
            bucket["cancelled"] += 1
        elif case["status"] == "Engaged":
            bucket["inProgress"] += 1
        duration = num(case["actualDurationMinutes"])
        if duration > 0:
            bucket["durations"].append(duration)
    result = []
    for day, bucket in sorted(buckets.items()):
        durations = bucket.pop("durations")
        result.append({"date": day, **bucket, "totalCost": plain(bucket["totalCost"]),
                       "avgDurationMinutes": _round(_average(durations)) if durations else 0})
    return result


def _analytics(engine, tenant_id: str, query: dict) -> dict:
    start, end, _ = resolve_range(query)
    data = _data(engine, tenant_id, start, end)
    rows = {name: _filtered(data, name, query, start, end) for name in _FILTERS}
    invoices, links = rows["invoices"], rows["patientLinks"]
    appointments, orders = rows["appointments"], rows["labOrders"]
    sales, cases = rows["pharmacySales"], rows["procedureCases"]
    calls, tickets = rows["callLogs"], rows["supportTickets"]
    logs, items = rows["activityLogs"], data["labItems"]

    revenue = _sum(invoices, "total")
    collected = _sum(invoices, "amountPaid")
    completed = _count(appointments, "status", "completed")
    visits = [num(link["totalVisits"]) for link in links]
    order_ids = {order["id"] for order in orders}
    brand, green, amber, red = COLORS[0], "#10b981", "#f59e0b", "#ef4444"

    def action(word: str) -> int:
        return sum(1 for log in logs if word in log["action"].lower())

    stats = {
        "overview": [
            _stat("Revenue", format_inr(revenue), brand),
            _stat("Patients", len(links)),
            _stat("Appointments", len(appointments)),
            _stat("Lab Orders", len(orders)),
            _stat("Pharmacy Sales", len(sales)),
            _stat("Audit Events", len(logs)),
        ],
        "revenue": [
            _stat("Gross Revenue", format_inr(revenue), brand),
            _stat("Collections", format_inr(collected), green),
            _stat("Outstanding", format_inr(_sum(invoices, "amountDue")), amber),
            _stat("Refunds", format_inr(_sum(data["refunds"], "amount"))),
            _stat("Avg Invoice", format_inr(revenue / len(invoices) if invoices else 0)),
            _stat("Collection Rate", f"{_percent(collected, revenue)}%", green),
        ],
        "patients": [
            _stat("Registered", len(links)),
            _stat("Active", _count(links, "status", "ACTIVE"), green),
            _stat("Inactive", _count(links, "status", "INACTIVE"), amber),
            _stat("Returning", sum(1 for v in visits if v > 1)),
            _stat("Avg Visits/Patient", _fixed1(_average(visits))),
            _stat("With Insurance", sum(1 for link in links if link["insuranceProvider"])),
        ],
        "appointments": [
            _stat("Booked", len(appointments)),
            _stat("Completed", completed, green),
            _stat("No-Shows", _count(appointments, "status", "no_show"), red),
            _stat("Cancelled", _count(appointments, "status", "cancelled"), amber),
            _stat("Completion Rate", f"{_percent(completed, len(appointments))}%", green),
            _stat("Doctors", len({a["doctorId"] for a in appointments})),
        ],
        "lab": [
            _stat("Lab Orders", len(orders)),
            _stat("Tests", sum(1 for item in items if item["orderId"] in order_ids)),
            _stat("Completed", _count(orders, "status", "Completed"), green),
            _stat("Cancelled", _count(orders, "status", "Cancelled"), red),
            _stat("STAT Orders", _count(orders, "priority", "STAT")),
            _stat("Lab Revenue", format_inr(_sum(orders, "totalAmount")), brand),
        ],
        "pharmacy": [
            _stat("Sales", len(sales)),
            _stat("Revenue", format_inr(_sum(sales, "totalAmount")), brand),
            _stat("Paid", _count(sales, "paymentStatus", "Paid"), green),
            _stat("Due", format_inr(_sum(sales, "dueAmount")), amber),
            _stat("Items Sold", plain(_sum(sales, "itemCount"))),
            _stat("Adjustments", _count(sales, "kind", "Adjustment")),
        ],
        "procedures": [
            _stat("Scheduled", len(cases)),
            _stat("Checked Out", _count(cases, "status", "Checked Out"), green),
            _stat("Cancelled", _count(cases, "status", "Cancelled", "Not Available"), red),
            _stat("Total Cost", format_inr(_sum(cases, "totalCost")), brand),
            _stat("Avg Duration",
                  f"{_round(_average([num(c['actualDurationMinutes']) for c in cases]))} min"),
            _stat("Rooms Used", len({c["roomId"] for c in cases if c["roomId"]})),
        ],
        "communications": [
            _stat("Interactions", len(calls) + len(tickets)),
            _stat("Calls", len(calls)),
            _stat("Tickets", len(tickets)),
            _stat("Open Tickets", sum(1 for t in tickets if t["status"] != "closed"), amber),
            _stat("Avg Call Time",
                  f"{_round(_average([num(c['durationSeconds']) for c in calls]) / 60)} min"),
            _stat("Failed Calls", sum(1 for c in calls if c["status"].lower() == "failed"), red),
        ],
        "audit": [
            _stat("Events", len(logs)),
            _stat("Creates", action("create")),
            _stat("Updates", action("update")),
            _stat("Deletes", action("delete"), red),
            _stat("Actors", len({log["actorUserId"] for log in logs})),
            _stat("Entities", len({log["entityType"] for log in logs})),
        ],
    }

    months = _months(start)

    def monthly(source: list, column: str, lower: datetime, upper: datetime) -> list:
        return [row for row in source if _in_range(row[column], lower, upper)]

    week = [end + timedelta(days=i - 7) for i in range(7)]
    monthly_revenue, trends, volume, rejection = [], [], [], []
    for lower, upper in months:
        label = _MONTHS[lower.month - 1]
        billed = monthly(invoices, "invoiceDate", lower, upper)
        monthly_revenue.append({"month": label, "revenue": plain(_sum(billed, "total")),
                                "expenses": 0, "collections": plain(_sum(billed, "amountPaid"))})
        joined = monthly(links, "createdAt", lower, upper)
        returning = sum(1 for link in joined if num(link["totalVisits"]) > 1)
        trends.append({"month": label, "newPatients": len(joined) - returning,
                       "returning": returning, "total": len(joined)})
        ordered = monthly(orders, "orderDate", lower, upper)
        ids = {order["id"] for order in ordered}
        volume.append({"month": label, "orders": len(ordered),
                       "tests": sum(1 for item in items if item["orderId"] in ids)})
        rejected = _count(ordered, "status", "Cancelled")
        rejection.append({"month": label, "total": len(ordered), "rejected": rejected,
                          "rate": plain(float(_fixed1(rejected / len(ordered) * 100)))
                          if ordered else 0})

    daily, appointment_days = [], []
    for day in week:
        billed = monthly(invoices, "invoiceDate", day, day + timedelta(days=1))
        daily.append({"day": _DAYS[day.weekday()], "revenue": plain(_sum(billed, "total")),
                      "target": 0})
        booked = [a for a in appointments if a["appointmentDate"] == day.date()]
        appointment_days.append({
            "day": _DAYS[day.weekday()], "booked": len(booked),
            "completed": _count(booked, "status", "completed"),
            "noShow": _count(booked, "status", "no_show"),
            "cancelled": _count(booked, "status", "cancelled")})

    by_type = _tally(a["visitType"] for a in appointments)
    categories = _tally(_or(item["category"], "Others") for item in items)
    return {
        "stats": stats,
        "monthlyRevenue": monthly_revenue,
        "revenueByDept": _by_department(invoices),
        "dailyRevenue": daily,
        "patientTrends": trends,
        "patientDemographics": _demographics(links),
        "topConditions": [],
        "appointmentData": appointment_days,
        "appointmentsByType": [
            {"name": name, "value": _percent(count, len(appointments)),
             "color": COLORS[i % len(COLORS)]} for i, (name, count) in enumerate(by_type.items())],
        "doctorPerformance": _doctors(appointments, invoices),
        "labTestVolume": volume,
        "labTAT": [{"test": test, "avgHours": 0, "target": 0, "volume": count}
                   for test, count in _ranked(_tally(i["testName"] or "Lab Test" for i in items), 8)],
        "labCategoryBreakdown": [
            {"name": name, "value": _percent(count, len(items)), "color": COLORS[i]}
            for i, (name, count) in enumerate(_ranked(categories, 6))],
        "sampleRejectionRate": rejection,
        "procedureScheduleByDate": _schedule(cases),
    }


# Detail rows

def _invoice_row(i: dict) -> dict:
    return {"date": date_label(i["invoiceDate"]), "invoiceNumber": i["invoiceNumber"],
            "patient": _safe(i["patientName"]) or i["patientId"],
            "department": _or(i["departmentName"], "Others"), "doctor": user_name(i, "doctor"),
            "status": i["status"], "paymentMethod": _or(i["paymentMethod"], "--"),
            "total": plain(num(i["total"])), "paid": plain(num(i["amountPaid"])),
            "due": plain(num(i["amountDue"]))}


def _patient_row(p: dict) -> dict:
    return {"date": date_label(p["createdAt"]), "patientNumber": _or(p["patientNumber"], "--"),
            "patient": _safe(p["patientName"]) or p["patientId"],
            "gender": _or(p["gender"], "--"), "status": _or(p["status"], "--"),
            "totalVisits": plain(num(p["totalVisits"])),
            "lastVisit": p["lastVisit"].isoformat() if p["lastVisit"] else "--"}


def _appointment_row(a: dict) -> dict:
    day = a["appointmentDate"].isoformat()
    return {"date": day, "time": f"{a['startTime']} - {a['endTime']}",
            "appointmentRef": _or(a["tokenNumber"], f"{day} {a['startTime']}"),
            "patientNumber": _or(a["patientNumber"], "--"),
            "patient": _safe(a["patientName"]) or a["patientId"],
            "doctor": user_name(a, "doctor"), "department": _or(a["departmentName"], "--"),
            "branch": _or(a["branchName"], "--"), "visitType": a["visitType"],
            "status": a["status"]}


def _lab_row(o: dict) -> dict:
    return {"date": o["orderDate"].isoformat(), "orderId": o["id"],
            "patient": _safe(o["patientName"]) or o["patientId"],
            "doctor": user_name(o, "doctor"), "priority": o["priority"], "status": o["status"],
            "paymentStatus": o["paymentStatus"], "amount": plain(num(o["totalAmount"]))}


def _pharmacy_row(s: dict) -> dict:
    return {"date": date_label(s["createdAt"]), "code": s["code"],
            "customer": _safe(s["patientName"]) or s["customerName"],
            "branch": _or(s["branchName"], "--"), "kind": s["kind"],
            "paymentMethod": s["paymentMethod"], "paymentStatus": s["paymentStatus"],
            "amount": plain(num(s["totalAmount"]))}


def _procedure_row(c: dict) -> dict:
    day = c["scheduledDate"].isoformat()
    reference = _or((c["snapshot"] or {}).get("code"),
                    _or(c["procedureCode"], f"{day} {c['scheduledTime']}"))
    return {"date": day, "time": c["scheduledTime"], "bookingRef": reference,
            "patientNumber": _or(c["patientNumber"], "--"),
            "patient": _safe(c["patientName"]) or c["patientId"],
            "doctor": user_name(c, "doctor"),
            "procedure": _or(c["procedureName"], c["procedureId"]),
            "branch": _or(c["branchName"], "--"),
            "room": _or(c["roomName"], _or(c["roomLabel"], "--")), "status": c["status"],
            "cost": plain(num(c["totalCost"]))}


def _call_row(c: dict) -> dict:
    return {"date": date_label(c["startedAt"]), "type": f"Call {c['direction']}",
            "reference": c["callNumber"], "contact": c["contactName"],
            "owner": _or(c["agentName"], user_name(c, "agent")), "status": c["status"],
            "duration": _round(num(c["durationSeconds"]) / 60)}


def _ticket_row(t: dict) -> dict:
    return {"date": date_label(t["createdAt"]), "type": "Ticket",
            "reference": t["ticketNumber"], "contact": _or(t["requesterName"], "--"),
            "owner": user_name(t, "assignee"), "status": t["status"], "duration": None}


def _audit_row(g: dict) -> dict:
    return {"date": date_label(g["createdAt"]), "action": g["action"],
            "entityType": g["entityType"], "entityId": g["entityId"], "actor": g["actorUserId"],
            "ip": g["ip"]}


_SOURCES = {
    "revenue": (("invoices", _invoice_row),),
    "patients": (("patientLinks", _patient_row),),
    "appointments": (("appointments", _appointment_row),),
    "lab": (("labOrders", _lab_row),),
    "pharmacy": (("pharmacySales", _pharmacy_row),),
    "procedures": (("procedureCases", _procedure_row),),
    "communications": (("callLogs", _call_row), ("supportTickets", _ticket_row)),
    "audit": (("activityLogs", _audit_row),),
    "overview": (
        ("invoices", lambda i: {
            "source": "Revenue", "date": date_label(i["invoiceDate"]),
            "reference": i["invoiceNumber"], "status": i["status"],
            "amount": plain(num(i["total"]))}),
        ("appointments", lambda a: {
            "source": "Appointment", "date": a["appointmentDate"].isoformat(),
            "reference": _safe(a["patientName"]) or a["id"], "status": a["status"],
            "amount": None}),
        ("labOrders", lambda o: {
            "source": "Lab", "date": o["orderDate"].isoformat(), "reference": o["id"],
            "status": o["status"], "amount": plain(num(o["totalAmount"]))}),
    ),
}


def _text_of(value) -> str:
    return "" if value is None else str(value)


def _sorted_rows(engine, tenant_id: str, query: dict, bypass: bool = False) -> list:
    report = resolve_report(query)
    start, end, _ = resolve_range(query)
    data = _data(engine, tenant_id, start, end, bypass)
    rows = []
    for name, shape in _SOURCES[report]:
        found = _filtered(data, name, query, start, end)
        rows += [shape(row) for row in (found[:50] if report == "overview" else found)]
    key = _sort_by(report, query)
    direction = 1 if query.get("sortOrder") == "ASC" else -1

    def compare(left: dict, right: dict) -> int:
        a, b = _or(left.get(key), ""), _or(right.get(key), "")
        if not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
            a, b = locale_key(_text_of(a)), locale_key(_text_of(b))
        return ((a > b) - (a < b)) * direction

    return sorted(rows, key=cmp_to_key(compare))


def details(engine, tenant_id: str, query: dict) -> dict:
    validate_filters(engine, tenant_id, query)
    return _cached(_cache_key(tenant_id, "details", query),
                   lambda: _details(engine, tenant_id, query))


def _details(engine, tenant_id: str, query: dict) -> dict:
    report = resolve_report(query)
    rows = _sorted_rows(engine, tenant_id, query)
    page = max(1, int(_or(query.get("page"), 1)))
    limit = min(100, max(1, int(_or(query.get("limit"), 25))))
    total = len(rows)
    offset = (page - 1) * limit
    return {
        "report": report,
        "columns": COLUMNS[report],
        "data": rows[offset:offset + limit],
        "meta": {
            "totalItems": total,
            "itemCount": min(limit, max(0, total - offset)),
            "itemsPerPage": limit,
            "totalPages": math.ceil(total / limit),
            "currentPage": page,
            "sortBy": _sort_by(report, query),
            "sortOrder": _or(query.get("sortOrder"), "DESC"),
        },
    }


# Export

def _csv(columns: list, rows: list) -> str:
    table = [[c["label"] for c in columns]]
    table += [[row.get(c["key"]) for c in columns] for row in rows]
    return "\n".join(",".join('"' + _text_of(cell).replace('"', '""') + '"' for cell in line)
                     for line in table)


def _pdf(report: str, columns: list, rows: list, label: str) -> bytes:
    title = next(d["label"] for d in DEFINITIONS if d["id"] == report)
    visible = columns[:5]

    def cell(row: dict, key: str) -> str:
        value = row.get(key)
        if isinstance(value, (int, float)) and re.search("amount|total|paid|due|cost", key, re.I):
            return _currency(value)
        return "--" if value is None else str(value)

    def draw(doc) -> None:
        write = doc.text
        doc.font_size(16)
        write(f"{title} Report")
        doc.y += doc.line_height() * 0.3
        doc.font_size(9).fill_color("#6b7280")
        write(f"Period: {label}")
        write(f"Generated: {date_label(datetime.now(UTC))}")
        doc.fill_color("#111827")
        doc.y += doc.line_height()
        doc.font_size(9).font("Helvetica-Bold")
        write(" | ".join(c["label"] for c in visible))
        doc.font("Helvetica")
        doc.y += doc.line_height() * 0.4
        for row in rows[:200]:
            if doc.y > 760:
                doc.add_page()
            doc.font_size(8)
            write(" | ".join(cell(row, c["key"]) for c in visible))
        if len(rows) > 200:
            doc.y += doc.line_height(size=8)
            doc.font_size(8).fill_color("#6b7280")
            write(f"Showing first 200 of {len(rows)} rows. Use CSV export for the full filtered"
                  " row set.")

    return pdf.render(draw)


def export(engine, tenant_id: str, query: dict) -> tuple[str, bytes, str]:
    """(filename, content, content type). Export always reads the database afresh."""
    validate_filters(engine, tenant_id, query)
    report = resolve_report(query)
    rows = _sorted_rows(engine, tenant_id, query, bypass=True)
    columns = COLUMNS[report]
    label = resolve_range(query)[2]
    today: date = datetime.now(UTC).date()
    if query.get("format") == "pdf":
        return (f"reports-{report}-{today}.pdf", _pdf(report, columns, rows, label),
                "application/pdf")
    return (f"reports-{report}-{today}.csv", _csv(columns, rows).encode(),
            "text/csv; charset=utf-8")
