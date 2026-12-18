"""The test catalogue, the pickers, the report settings and the dashboard."""

import math
import re
from datetime import UTC, datetime, time, timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.pipes.pagination import Config, parse_query
from app.core.service_catalogue import apply_master_tax
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.service import lab_common_service as common
from app.modules.lab.service import lab_csv_service as csv
from app.modules.lab.entity.lab_entity import ALL_OPERATORS, TESTS_CONFIG  # noqa: F401
from app.modules.patients.service import patients_files_service as files


def _engine(request: Request):
    return request.app.state.engine


def generate_id(conn, tenant: str, table: str, prefix: str) -> str:
    """`PREFIX-<clinic>-NNN`; `table` is a name from code."""
    slug = repo.tenant_slug(conn, tenant)
    code = re.sub(r"[^A-Z0-9]+", "-", str(slug if slug is not None else tenant).upper())
    code = code.strip("-")[:12] or "T"
    highest = 0
    for row in repo.ids_with_prefix(conn, table, tenant, f"{prefix}-%"):
        if match := re.search(r"([0-9]+)\Z", row["id"]):
            highest = max(highest, int(match[1]))
    return f"{prefix}-{code}-{highest + 1:03d}"


# -- pickers --

def patients(request: Request, user: User) -> list[dict]:
    with _engine(request).connect() as conn:
        found = repo.picker_patients(conn, user.tenant_id)
    if any(p["id"] is None for p in found):  # NestJS reads the missing patient and fails
        raise ApiError(500, "Internal server error")
    return [{"id": p["id"], "name": p["fullName"], "age": common.age(p["dateOfBirth"]),
             "gender": p["gender"]} for p in found]


def doctors(request: Request, user: User) -> list[dict]:
    with _engine(request).connect() as conn:
        found = repo.picker_doctors(conn, user.tenant_id)
    return [{"id": d["id"], "name": common.profile_name(d)} for d in found]


def distinct(request: Request, user: User, column: str) -> list[str]:
    """`column` is a name from code. Sorted as JavaScript's default sort."""
    with _engine(request).connect() as conn:
        found = repo.distinct_values(conn, user.tenant_id, column)
    return sorted({r["v"] for r in found}, key=lambda v: v.encode("utf-16-be"))


# -- tests --

def _test(conn, tenant: str, test_id: str) -> dict:
    row = repo.find_test(conn, tenant, test_id)
    if not row:
        raise not_found("Lab test not found")
    return row


def _responses(conn, tests: list[dict]) -> list[dict]:
    parameters: dict = {}
    for p in repo.parameters_of_tests(conn, [t["id"] for t in tests]):
        parameters.setdefault(p["testId"], []).append(
            {k: p[k] for k in ("name", "unit", "refRangeMale", "refRangeFemale")})
    return [{
        **{k: t[k] for k in ("id", "name", "shortName", "category", "department", "sampleType",
                             "sampleVolume", "containerType")},
        "price": common.number(t["price"]), "cost": common.number(t["cost"]),
        "taxRateId": t["taxRateId"], "gstPercent": common.number(t["gstPercent"] or 0),
        "taxTreatment": t["taxTreatment"] or "exempt", "tatHours": t["tatHours"],
        "parameters": parameters.get(t["id"], []), "instructions": t["instructions"] or "",
        "isActive": t["isActive"], "isPanel": t["isPanel"], "panelTests": t["panelTests"] or [],
        "createdDate": common.day(t["createdDate"]), "homeCollection": t["homeCollection"],
        "fastingRequired": t["fastingRequired"], "reportFormat": t["reportFormat"],
    } for t in tests]


def _page(request: Request, user: User, export: bool = False):
    query = parse_query(request)
    config = Config(**TESTS_CONFIG, max_limit=10000 if export else 100)
    if export:
        query = csv.export_query(query)
    with _engine(request).connect() as conn:
        found, meta, links = repo.paginate_tests(conn, query, config, user.tenant_id)
        data = _responses(conn, [{k: (str(v) if k in ("tenantId", "taxRateId") and v else v)
                                  for k, v in r.items()} for r in found])
    return data, meta, links


def list_tests(request: Request, user: User):
    return _page(request, user)


def export_tests(request: Request, user: User) -> dict:
    data, _, _ = _page(request, user, True)
    return csv.export(
        "lab-tests",
        ["Test ID", "Name", "Short Name", "Category", "Department", "Sample Type", "Price",
         "TAT Hours", "Status", "Type"],
        [[t["id"], t["name"], t["shortName"], t["category"], t["department"], t["sampleType"],
          t["price"], t["tatHours"], "Active" if t["isActive"] else "Inactive",
          "Panel" if t["isPanel"] else "Individual"] for t in data])


def get_test(request: Request, user: User, test_id: str) -> dict:
    with _engine(request).connect() as conn:
        return _responses(conn, [_test(conn, user.tenant_id, test_id)])[0]


def _values(dto: dict) -> dict:
    values = {k: dto[k].strip() for k in (
        "name", "category", "department", "sampleType", "sampleVolume", "containerType")}
    values["shortName"] = dto["shortName"].strip().upper()
    values.update({k: dto[k] for k in ("price", "cost")})
    values["tatHours"] = int(dto["tatHours"])
    values["instructions"] = (dto.get("instructions") or "").strip()
    values["isPanel"] = bool(dto.get("isPanel"))
    values["panelTests"] = list(dto.get("panelTests") or [])
    values["homeCollection"] = bool(dto.get("homeCollection"))
    values["fastingRequired"] = bool(dto.get("fastingRequired"))
    values["reportFormat"] = dto.get("reportFormat") or "Numeric"
    return values


def _tax(conn, tenant: str, values: dict, tax_id) -> None:
    if not tax_id:
        values.update(taxRateId=None, gstPercent="0.00", taxTreatment="exempt")
    else:
        values.setdefault("gstPercent", "0.00")
        values.setdefault("taxTreatment", "exempt")
    apply_master_tax(conn, tenant, values, {"taxRateId": tax_id})


def _parameters(conn, test_id: str, parameters: list) -> None:
    repo.delete_parameters(conn, test_id)
    for p in parameters:
        repo.insert(conn, "lab_test_parameters", {
            "testId": test_id,
            **{k: p[k].strip() for k in ("name", "unit", "refRangeMale", "refRangeFemale")}})


def create_test(request: Request, user: User, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        test_id = generate_id(conn, user.tenant_id, "lab_tests", "TEST")
        values = _values(dto)
        _tax(conn, user.tenant_id, values, dto.get("taxRateId"))
        values["panelTests"] = tuple(values["panelTests"])
        active = dto.get("isActive")
        repo.insert(conn, "lab_tests", {
            "id": test_id, "tenantId": user.tenant_id, **values,
            "isActive": True if active is None else active, "createdDate": common.today()})
        _parameters(conn, test_id, dto["parameters"])
        return _responses(conn, [_test(conn, user.tenant_id, test_id)])[0]


def update_test(request: Request, user: User, test_id: str, dto: dict) -> dict:
    with _engine(request).begin() as conn:
        test = _test(conn, user.tenant_id, test_id)
        values = _values(dto)
        if "taxRateId" in dto:
            _tax(conn, user.tenant_id, values, dto["taxRateId"])
        if dto.get("isActive") is not None:
            values["isActive"] = dto["isActive"]
        common.save(conn, "lab_tests", test, values)
        _parameters(conn, test_id, dto["parameters"])
        return _responses(conn, [_test(conn, user.tenant_id, test_id)])[0]


def set_test_status(request: Request, user: User, test_id: str, active: bool) -> dict:
    with _engine(request).begin() as conn:
        common.save(conn, "lab_tests", _test(conn, user.tenant_id, test_id), {"isActive": active})
        return _responses(conn, [_test(conn, user.tenant_id, test_id)])[0]


# -- report settings --

def report_settings(conn, tenant: str) -> dict:
    row = repo.report_settings_row(conn, tenant)
    row = row or {}
    return {
        "reportColor": row.get("reportColor") or "#fdc82f", "labName": row.get("labName"),
        "logoUrl": row.get("logoUrl"), "showWatermark": bool(row.get("showWatermark")),
        "labEmail": row.get("labEmail"), "labPhone": row.get("labPhone"),
    }


def get_report_settings(request: Request, user: User) -> dict:
    with _engine(request).connect() as conn:
        return report_settings(conn, user.tenant_id)


def update_report_settings(request: Request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).begin() as conn:
        row = repo.report_settings_row(conn, tenant)
        url = row["logoUrl"] if row else None
        logo = (dto.get("logoUrl") or "").strip()
        if logo.startswith("data:image/"):
            if url:
                files.delete_by_url(url, tenant)
            url = files.save_base64_image(logo, tenant)
        elif logo == "" and "logoUrl" in dto:
            if url:
                files.delete_by_url(url, tenant)
            url = None
        elif logo != "" and logo != url:
            # A client must not point the report at another clinic's file.
            raise bad_request("Logo must be uploaded as an image")
        watermark = dto.get("showWatermark")
        values = {
            "logoUrl": url, "labName": (dto.get("labName") or "").strip() or None,
            "showWatermark": bool(row and row["showWatermark"]) if watermark is None
            else watermark,
            "reportColor": dto["reportColor"].lower(),
            "labEmail": (dto.get("labEmail") or "").strip() or None,
            "labPhone": (dto.get("labPhone") or "").strip() or None,
        }
        if row:
            changed = {k: v for k, v in values.items() if row[k] != v}
            if changed:
                repo.update_report_settings(conn, row["id"], changed)
        else:
            repo.insert(conn, "lab_report_settings", {"tenantId": tenant, **values})
        return report_settings(conn, tenant)


# -- dashboard --

_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")


def short_date(value) -> str:
    """toLocaleDateString('en-IN', {day: '2-digit', month: 'short'})."""
    return f"{value.day:02d} {_MONTHS[value.month - 1]}"


def _average(total: float, count: int) -> float:
    return common.number(float(f"{total / count:.1f}"))


def dashboard(request: Request, user: User) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        tests = repo.tests_of_tenant(conn, tenant)
        orders = common.full_orders(conn, repo.orders_of_tenant(conn, tenant), False)
        samples = repo.sample_statuses(conn, tenant)
    today = common.today()
    done = ("Completed", "Report Ready", "Report Sent", "Delivered")
    trend = {}
    for offset in range(6, -1, -1):
        # NestJS turns a local midnight back into a UTC date.
        start = datetime.combine(today - timedelta(days=offset), time()).astimezone(UTC)
        trend[start.date()] = [0, 0]
    for order in orders:
        if bucket := trend.get(order["orderDate"]):
            bucket[0] += 1
            bucket[1] += order["status"] in done
    categories: dict = {}
    for test in tests:
        entry = categories.setdefault(test["category"], [0, 0])
        entry[0] += test["tatHours"]
        entry[1] += 1
    pending = [o for o in orders if o["status"] in ("Pending", "Sample Collected", "Processing")]
    todays = [o for o in orders if o["orderDate"] == today]
    now = datetime.now()

    def relative(day) -> str:
        days = max(0, math.floor(
            (now - datetime.combine(day, time())).total_seconds() / 86400 + 0.5))
        return "today" if days == 0 else "1 day ago" if days == 1 else f"{days} days ago"

    return {
        "todaysOrders": len(todays), "pendingReports": len(pending),
        "averageTatHours": _average(sum(t["tatHours"] for t in tests), len(tests)) if tests else 0,
        "completedToday": sum(o["status"] in done for o in todays),
        "activeTests": sum(bool(t["isActive"]) for t in tests),
        "samplesInTransit": sum(
            s["status"] in ("Collected", "In Transit", "Received at Lab", "Processing")
            for s in samples),
        "criticalResults": sum(r["flag"] == "Critical" for o in orders for i in o["items"]
                               for r in i["results"]),
        "todayRevenue": common.number(float(f"{sum(float(o['totalAmount']) for o in todays):.2f}")),
        "ordersTrend": [{"date": short_date(d), "orders": n, "completed": c}
                        for d, (n, c) in trend.items()],
        "testCategoryDistribution": [{"name": k, "value": n} for k, (_, n) in categories.items()],
        "tatByCategory": [{"category": k, "avgTAT": _average(total, n)}
                          for k, (total, n) in categories.items()],
        "pendingReportItems": [{
            "id": o["id"], "patient": (o["patient"] or {}).get("fullName"),
            "test": o["items"][0]["testName"] if o["items"] else "Pending test",
            "sample": o["status"] if o["sampleId"] else "Awaiting sample",
            "time": relative(o["orderDate"]), "priority": o["priority"],
        } for o in pending[:5]],
    }
