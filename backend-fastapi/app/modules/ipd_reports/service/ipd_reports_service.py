"""IPD operational reports. Port of ipd-reports.service.ts and ipd-reports.ts.

The queries are raw ones, so node-pg reads the zoneless timestamps back as local
time (`local_iso`); NestJS sends the same instants.
"""

import base64
import math
import re
import sys

from fastapi import Request

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids
from app.core.ipd_days import day_range, day_start, shift
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_reports.repository import ipd_reports_repository as repo
from app.modules.ipd_reports.dto.ipd_reports_dto import window_days  # noqa: F401  (used by the controller)
from app.modules.ipd_reports.entity.ipd_reports_entity import MAR_FILTERS, ON_TIME_MINUTES


def round2(value: float):
    return db.num(math.floor((value + sys.float_info.epsilon) * 100 + 0.5) / 100)


def percent(part: int, whole: int):
    return db.num(math.floor(part / whole * 1000 + 0.5) / 10) if whole else None


class _Frame:
    """The tenant, branches and period one report covers, over one connection."""

    def __init__(self, conn, request: Request, user: User, filters: dict):
        self.conn = conn
        self.zone = records.time_zone(conn, user.tenant_id)
        today = records.zoned_now(self.zone)[0]
        self.start_day, self.end_day, self.days = day_range(
            filters.get("from"), filters.get("to"), today)
        branches = allowed_branch_ids(conn, user, db.active_branch(request),
                                      filters.get("branchId"))
        self.params = {"t": user.tenant_id, "b": branches,
                       "start": day_start(self.start_day, self.zone),
                       "end": day_start(shift(self.end_day, 1), self.zone),
                       "zone": self.zone, "from": self.start_day, "to": self.end_day,
                       "now": db.utc_now().replace(microsecond=0)}

    def head(self) -> dict:
        return {"from": self.start_day, "to": self.end_day, "generatedAt": iso_utc(db.utc_now())}

    def each_day(self) -> list[str]:
        return [shift(self.start_day, n) for n in range(self.days)]


def _census(f: _Frame) -> dict:
    wards = []
    for r in repo.census_wards(f.conn, f.params):
        total, occupied, vacant = r["total"], r["occupied"], r["vacant"]
        wards.append({"ward": "No ward" if r["ward"] is None else r["ward"], "beds": total,
                      "occupied": occupied, "vacant": vacant,
                      "other": total - occupied - vacant,
                      "occupancyPercent": percent(occupied, total)})

    flow = repo.census_flow(f.conn, f.params)
    current = repo.census_current(f.conn, f.params)
    daily = repo.census_daily(f.conn, f.params)

    beds = sum(w["beds"] for w in wards)
    occupied = sum(w["occupied"] for w in wards)
    stay = flow["alos"]
    return {
        **f.head(),
        "now": {"inpatients": current, "beds": beds, "occupied": occupied,
                "occupancyPercent": percent(occupied, beds)},
        "wards": wards,
        "period": {"admissions": flow["admissions"], "discharged": flow["discharged"],
                   "leftAgainstAdvice": flow["lama"], "referredOut": flow["transferred"],
                   "expired": flow["expired"],
                   "averageStayDays": None if stay is None else round2(float(stay))},
        "daily": [{"day": day, "admissions": daily.get(day, {}).get("admissions", 0),
                   "discharges": daily.get(day, {}).get("discharges", 0)}
                  for day in f.each_day()],
    }


def _compliance(counts: dict) -> dict:
    return {"onTimeRate": percent(counts["onTime"], counts["due"]),
            "givenRate": percent(counts["onTime"] + counts["late"], counts["due"]),
            "missedRate": percent(counts["missed"], counts["due"])}


def _mar(f: _Frame) -> dict:
    wards = []
    for r in repo.mar_wards(f.conn, f.params, ON_TIME_MINUTES * 60):
        counts = {k: r[k] for k in ("due", "onTime", "late", "notGiven", "missed")}
        wards.append({
            "ward": "No ward" if r["ward"] is None else r["ward"], **counts,
            **{k: r[k] for k in ("prnGiven", "highAlertGiven", "highAlertWithoutSecondCheck")},
            **_compliance(counts)})
    totals = {k: sum(w[k] for w in wards) for k in MAR_FILTERS}
    reasons = repo.mar_reasons(f.conn, f.params)
    return {**f.head(), "onTimeWindowMinutes": ON_TIME_MINUTES,
            "totals": {**totals, **_compliance(totals)}, "wards": wards,
            "notGivenReasons": [{"reason": r["reason"], "count": r["n"]} for r in reasons]}


def _visits(f: _Frame) -> dict:
    doctors = repo.visit_doctors(f.conn, f.params)
    unseen = repo.visit_unseen(f.conn, f.params)
    daily = repo.visit_daily(f.conn, f.params)
    return {
        **f.head(),
        "doctors": [{
            "doctor": r["doctor"], "visits": r["visits"], "patientsSeen": r["patients"],
            "averageMinutes": None if r["minutes"] is None
            else math.floor(float(r["minutes"]) + 0.5),
            "notesSigned": int(r["signed"])} for r in doctors],
        "daily": [{"day": day, "visits": daily.get(day, 0)} for day in f.each_day()],
        "notSeenIn24Hours": [{
            "admissionId": str(r["id"]), "admissionNumber": r["number"], "patient": r["patient"],
            "ward": r["ward"] or "", "bed": r["bed"] or "", "doctor": r["doctor"] or "",
            "lastVisitAt": local_iso(r["last"])} for r in unseen],
    }


def _money_row(row: dict) -> dict:
    amount, tax = float(row["amount"]), float(row["tax"])
    return {"lines": row["lines"], "amount": round2(amount), "tax": round2(tax),
            "total": round2(amount + tax)}


def _financial(f: _Frame) -> dict:
    charges = [{"chargeType": r["type"], **_money_row(r)}
               for r in repo.charges_by_type(f.conn, f.params)]
    deposits = repo.deposits(f.conn, f.params)
    payments = repo.payments_by_method(f.conn, f.params)
    bills = repo.bills_issued(f.conn, f.params)
    outstanding = repo.outstanding_bills(f.conn, f.params)

    def revenue(label: str, join: str) -> list:
        return [{"name": r["label"], **_money_row(r)}
                for r in repo.revenue(f.conn, f.params, label, join)]

    def received(kind: str):
        return round2(sum(float(d["total"]) for d in deposits if d["kind"] == kind))

    paid_in, refunded = received("Deposit"), received("Refund")
    return {
        **f.head(),
        "charges": {"byType": charges, "total": round2(sum(r["total"] for r in charges))},
        "revenueByDoctor": revenue(f"COALESCE({repo.name_sql('dp')}, 'Unassigned')",
                                   'LEFT JOIN user_profiles dp ON dp."userId" = a."doctorId"'),
        "revenueByDepartment": revenue("COALESCE(d.name, 'No department')",
                                       'LEFT JOIN departments d ON d.id = a."departmentId"'),
        "deposits": {"received": paid_in, "refunded": refunded,
                     "net": round2(paid_in - refunded)},
        "bills": {"issued": bills["issued"], "netAmount": round2(float(bills["net"])),
                  "discountGiven": round2(float(bills["discount"]))},
        "paymentsByMethod": [{"method": r["method"], "total": round2(float(r["total"]))}
                             for r in payments],
        "outstandingBills": [{
            "billId": str(r["id"]), "billNumber": r["bill"], "admissionNumber": r["number"],
            "patient": r["patient"], "netAmount": round2(float(r["net"])),
            "paid": round2(float(r["paid"])),
            "due": round2(float(r["net"]) - float(r["paid"]))} for r in outstanding],
    }


def _readmissions(f: _Frame, window: int) -> dict:
    found = repo.readmissions(f.conn, f.params, window)
    total = repo.admissions_total(f.conn, f.params)
    by_ward: dict = {}
    for r in found:
        ward = "No ward" if r["ward"] is None else r["ward"]
        by_ward[ward] = by_ward.get(ward, 0) + 1
    return {
        **f.head(), "windowDays": window,
        "totals": {"admissions": total, "readmissions": len(found),
                   "readmissionPercent": percent(len(found), total)},
        "byWard": sorted(({"ward": w, "readmissions": n} for w, n in by_ward.items()),
                         key=lambda row: -row["readmissions"]),
        "readmissions": [{
            "admissionId": str(r["id"]), "admissionNumber": r["number"],
            "patient": r["patient"] or "", "patientNumber": r["patient_number"] or "",
            "admittedOn": local_iso(r["admitted"]), "doctor": r["doctor"] or "",
            "ward": r["ward"] or "", "diagnosis": r["diagnosis"] or "",
            "icdCode": r["icd"] or "", "previousAdmissionId": str(r["previous_id"]),
            "previousAdmissionNumber": r["previous_number"],
            "previousDischargedOn": local_iso(r["previous_out"]),
            "previousOutcome": r["previous_status"],
            "previousDiagnosis": r["previous_diagnosis"] or "",
            "daysSinceDischarge": round2(float(r["gap"]))} for r in found],
    }


def _mlc(f: _Frame) -> dict:
    found = repo.mlc_cases(f.conn, f.params)
    return {
        **f.head(),
        "totals": {"cases": len(found), "missingMlcNumber": sum(not r["mlc"] for r in found),
                   "policeNotInformed": sum(not r["informed"] for r in found)},
        "cases": [{
            "admissionId": str(r["id"]), "admissionNumber": r["number"],
            "mlcNumber": r["mlc"] or "", "patient": r["patient"] or "",
            "patientNumber": r["patient_number"] or "", "gender": r["gender"] or "",
            # NestJS slices a Date object's text, so no age is ever worked out.
            "ageYears": None,
            "admittedOn": local_iso(r["admitted"]),
            "dischargedOn": local_iso(r["discharged"]), "outcome": r["status"],
            "doctor": r["doctor"] or "", "ward": r["ward"] or "", "bed": r["bed"] or "",
            "diagnosis": r["diagnosis"] or "", "icdCode": r["icd"] or "",
            "policeStation": r["station"] or "",
            "policeInformedOn": local_iso(r["informed"]),
            "officerName": r["officer"] or ""} for r in found],
    }


REPORTS = {"census": _census, "mar": _mar, "visits": _visits, "financial": _financial,
           "readmissions": _readmissions, "mlc-register": _mlc}


def report(request: Request, user: User, name: str, filters: dict, *extra) -> dict:
    with request.app.state.engine.connect() as conn:
        return REPORTS[name](_Frame(conn, request, user, filters), *extra)


def _same(*keys: str, money: tuple = ()):
    return lambda row: [db.fixed(row[k]) if k in money else row[k] for k in keys]


def _charge_table(pick, first: str, key: str, lines: str = "Charge lines"):
    money = ("amount", "tax", "total")
    return ("financial", pick, [first, lines, "Amount", "Tax", "Total"],
            _same(key, "lines", *money, money=money))


# table -> (report, its rows, headings, cells of a row)
EXPORTS = {
    "census-wards": (
        "census", lambda r: r["wards"],
        ["Ward", "Beds", "Occupied", "Vacant", "Other", "Occupancy %"],
        _same("ward", "beds", "occupied", "vacant", "other", "occupancyPercent")),
    "mar-wards": (
        "mar", lambda r: r["wards"],
        ["Ward", "Doses due", "On time", "Late", "Not given", "Missed", "On-time %", "Given %",
         "Missed %", "PRN given", "High alert given", "High alert without second check"],
        _same("ward", "due", "onTime", "late", "notGiven", "missed", "onTimeRate", "givenRate",
              "missedRate", "prnGiven", "highAlertGiven", "highAlertWithoutSecondCheck")),
    "doctor-activity": (
        "visits", lambda r: r["doctors"],
        ["Doctor", "Visits", "Patients seen", "Average minutes", "Notes signed"],
        _same("doctor", "visits", "patientsSeen", "averageMinutes", "notesSigned")),
    "charges-by-type": _charge_table(lambda r: r["charges"]["byType"], "Charge type",
                                     "chargeType", "Lines"),
    "revenue-by-doctor": _charge_table(lambda r: r["revenueByDoctor"], "Doctor", "name"),
    "revenue-by-department": _charge_table(lambda r: r["revenueByDepartment"], "Department",
                                           "name"),
    "outstanding-bills": (
        "financial", lambda r: r["outstandingBills"],
        ["Bill number", "Admission number", "Patient", "Net amount", "Paid", "Due"],
        _same("billNumber", "admissionNumber", "patient", "netAmount", "paid", "due",
              money=("netAmount", "paid", "due"))),
    "readmissions": (
        "readmissions", lambda r: r["readmissions"],
        ["Admission number", "Patient number", "Patient", "Admitted on", "Days since discharge",
         "Previous admission", "Previous discharge", "Previous outcome", "Previous diagnosis",
         "Doctor", "Ward", "Diagnosis", "ICD code"],
        _same("admissionNumber", "patientNumber", "patient", "admittedOn", "daysSinceDischarge",
              "previousAdmissionNumber", "previousDischargedOn", "previousOutcome",
              "previousDiagnosis", "doctor", "ward", "diagnosis", "icdCode")),
    "mlc-register": (
        "mlc-register", lambda r: r["cases"],
        ["MLC number", "Admission number", "Patient number", "Patient", "Gender", "Age",
         "Admitted on", "Discharged on", "Outcome", "Doctor", "Ward", "Bed", "Diagnosis",
         "ICD code", "Police station", "Police informed on", "Officer"],
        _same("mlcNumber", "admissionNumber", "patientNumber", "patient", "gender", "ageYears",
              "admittedOn", "dischargedOn", "outcome", "doctor", "ward", "bed", "diagnosis",
              "icdCode", "policeStation", "policeInformedOn", "officerName")),
}

def csv_cell(value) -> str:
    """Quoted when it would break the row; formulas are defused with an apostrophe."""
    if value is None:
        return ""
    value = str(value)
    if re.match(r"[=+\-@\t\r]", value):
        value = f"'{value}"
    if re.search(r'[",\n\r]', value):
        value = '"' + value.replace('"', '""') + '"'
    return value


def export(request: Request, user: User, table: str, filters: dict, window: int) -> dict:
    name, pick, headers, cells = EXPORTS[table]
    data = report(request, user, name, filters, *([window] if name == "readmissions" else []))
    lines = [headers] + [cells(row) for row in pick(data)]
    text = "\r\n".join(",".join(csv_cell(v) for v in line) for line in lines)
    return {"fileName": f"ipd-{table}-{data['from']}-to-{data['to']}.csv",
            "contentType": "text/csv",
            "base64": base64.b64encode(text.encode()).decode()}
