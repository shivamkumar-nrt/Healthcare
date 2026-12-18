"""Booking, editing, moving and progressing appointments, alone and against NestJS.

Each server works on its own freshly seeded clinic; replies and stored rows are compared.
"""

import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import differences
from tests.test_appointment_reads import GRANTS, TODAY, insert
from tests.test_appointments import doctor, patient
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
MONDAY = "2027-03-01"
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")


def seed(engine) -> tuple[dict, dict]:
    clinic = clinic_with(engine, *GRANTS)
    t = clinic["tenant"]
    ids = {"tenant": t, "branch": clinic["branch"]}
    with engine.begin() as c:
        ids["dept"] = insert(c, "departments", tenantId=t, name="Skin", type="Clinical")
        ids["other_dept"] = insert(c, "departments", tenantId=t, name="Teeth", type="Clinical")
        ids["second"] = insert(c, "branches", tenantId=t, name="Annex", code=uuid.uuid4().hex[:6])
        for name, first in (("asha", "Asha"), ("ben", "Ben")):
            ids[name] = doctor(c, clinic, first, "Rao", branch=ids["branch"],
                               departmentId=ids["dept"], consultationFee=750.5, feeGstPercent=18,
                               feeTaxTreatment="taxable", specialization="Derm")
            insert(c, "user_branch_assignments", tenantId=t, userId=ids[name],
                   branchId=ids["branch"])
            schedule = insert(c, "schedules", tenantId=t, doctorId=ids[name],
                              departmentId=ids["dept"], branchId=ids["branch"])
            for day in DAYS[:6]:
                session = insert(c, "schedule_sessions", scheduleId=schedule, day=day,
                                 startTime="00:00", endTime="23:45", type="OPD", slotDuration=15,
                                 maxPatientsPerSlot=1)
                insert(c, "schedule_session_breaks", sessionId=session, type="lunch",
                       startTime="13:00", endTime="14:00")
        ids["patient"] = patient(c, clinic, "Pat One", patientNumber=f"P-{uuid.uuid4().hex[:6]}")
        ids["second_patient"] = patient(c, clinic, "Quiet Two",
                                        patientNumber=f"P-{uuid.uuid4().hex[:6]}")
        insert(c, "schedule_leave_requests", tenantId=t, doctorId=ids["asha"],
               startDate="2027-03-08", endDate="2027-03-08", leaveType="Sick", reason="x",
               status="Approved")
        insert(c, "clinic_holidays", tenantId=t, name="Day", startDate="2027-03-15",
               endDate="2027-03-15", holidayType="Public")
    return clinic, ids


class Run:
    def __init__(self, client, engine):
        self.client, self.engine = client, engine
        self.clinic, self.ids = seed(engine)
        self.names = {v: f"<{k}>" for k, v in self.ids.items()}
        self.names[self.clinic["users"]["director"]] = "<director>"
        self.log: list = []

    def clean(self, value, key=""):
        if isinstance(value, dict):
            return {k: self.clean(v, k) for k, v in value.items()}
        if isinstance(value, list):
            return [self.clean(v, key) for v in value]
        if isinstance(value, str):
            if key in ("patientNumber", "invoiceNumber"):
                return f"<{key}>"
            value = _UUID.sub(lambda m: self.names.get(m[0], "<id>"), value)
            return _STAMP.sub("<time>", value)
        return value

    def call(self, step, method, path, who="director", **kwargs):
        response = self.client.request(method, "/api/v1/appointments" + path,
                                       headers=scenario.headers(self.clinic, who), **kwargs)
        body = response.json()
        data = body.get("data")
        if method == "POST" and isinstance(data, dict) and "id" in data:
            self.names.setdefault(data["id"], f"<{step}>")
        self.log.append((step, response.status_code, self.clean(body)))
        return data

    def sql(self, statement, **params):
        with self.engine.begin() as c:
            result = c.execute(text(statement), {"t": self.ids["tenant"], **params})
            return [dict(r) for r in result.mappings()] if result.returns_rows else None

    def rows(self, step, statement):
        found = self.sql(statement)
        self.log.append((step, 0, self.clean([{k: str(v) for k, v in r.items()} for r in found])))


def run(client, engine) -> list:
    r = Run(client, engine)
    ids, call = r.ids, r.call

    def body(start="09:00", day=MONDAY, **extra):
        return {"patientId": ids["patient"], "doctorId": ids["asha"], "departmentId": ids["dept"],
                "branchId": ids["branch"], "appointmentDate": day, "startTime": start, **extra}

    call("create empty", "POST", "", json={})
    call("create bad", "POST", "", json=body("25:00", "soon", visitType="X", reason=5, extra=1,
                                             resourceId="a"))
    call("create refused", "POST", "", "nobody", json=body())
    for step, payload in (
            ("no patient", body(patientId=str(uuid.uuid4()))),
            ("no doctor", body(doctorId=str(uuid.uuid4()))),
            ("wrong department", body(departmentId=ids["other_dept"])),
            ("wrong branch", body(branchId=ids["second"])),
            ("in break", body("13:15")), ("off boundary", body("09:05")),
            ("sunday", body(day="2027-03-07")), ("leave", body(day="2027-03-08")),
            ("holiday", body(day="2027-03-15")), ("past", body(day="2025-03-03")),
            ("no surgery", body(visitType="Surgery")), ("outside", body("23:45"))):
        call(step, "POST", "", json=payload)
    first = call("first", "POST", "", json=body(reason="  Acne ", notes=" "))["id"]
    call("full", "POST", "", json=body(patientId=ids["second_patient"]))
    second = call("second", "POST", "", json=body("09:15", patientId=ids["second_patient"]))["id"]
    third = call("third", "POST", "", json=body("09:30", visitType="OPD"))["id"]
    one, two, three = f"/{first}", f"/{second}", f"/{third}"

    call("update bad", "PATCH", one, json={"startTime": "x", "zz": 1})
    call("update nothing", "PATCH", one, json={})
    call("update text", "PATCH", one, json={"reason": None, "notes": "  note  "})
    call("update move", "PATCH", one, json={"startTime": "10:00", "doctorId": ids["ben"]})
    call("update full", "PATCH", one, json={"startTime": "09:15", "doctorId": ids["asha"]})
    call("update room", "PATCH", one, json={"resourceId": str(uuid.uuid4())})
    call("update missing", "PATCH", f"/{uuid.uuid4()}", json={})

    call("status bad", "PATCH", one + "/status", json={"status": "gone", "cancellationReason": 4})
    call("status no reason", "PATCH", one + "/status", json={"status": "cancelled"})
    call("status jump", "PATCH", one + "/status", json={"status": "completed"})
    call("confirm", "PATCH", one + "/status", json={"status": "confirmed"})
    call("check in early", "PATCH", one + "/status",
         json={"status": "checked_in", "cancellationReason": "ignored"})
    call("unpaid start needs payment", "PATCH", one + "/status", json={"status": "in_consultation"})
    call("unpaid bad", "PATCH", one + "/status/start-unpaid", json={"reason": ""})
    call("unpaid blank", "PATCH", one + "/status/start-unpaid", json={"reason": "  "})
    call("unpaid", "PATCH", one + "/status/start-unpaid", json={"reason": "waived"})
    call("unpaid again", "PATCH", one + "/status/start-unpaid", json={"reason": "waived"})
    call("vitals bad", "PUT", one + "/vitals",
         json={"bp": "x" * 17, "pulse": 1.5, "temp": "warm", "painScore": 11, "zz": 1})
    call("vitals", "PUT", one + "/vitals",
         json={"bp": " 120/80 ", "pulse": "72", "temp": 98.6, "weight": "", "notes": " ok "})
    call("vitals again", "PUT", one + "/vitals", json={"height": 170.25, "painScore": 3})
    call("complete", "PATCH", one + "/status", json={"status": "completed"})
    call("vitals closed", "PUT", one + "/vitals", json={})
    call("update completed", "PATCH", one, json={"notes": "x"})
    call("reschedule completed", "PATCH", one + "/reschedule",
         json={"appointmentDate": MONDAY, "startTime": "11:00"})

    r.sql('UPDATE patient_invoices SET status = \'paid\', "amountPaid" = total, "amountDue" = 0'
          ' WHERE "appointmentId" = :id', id=second)
    call("cancel paid", "PATCH", two + "/status",
         json={"status": "cancelled", "cancellationReason": "  travel  "})
    call("cancelled twice", "PATCH", two + "/status",
         json={"status": "cancelled", "cancellationReason": "x"})
    call("reschedule bad", "PATCH", two + "/reschedule", json={})
    call("reschedule cancelled", "PATCH", two + "/reschedule",
         json={"appointmentDate": "2027-03-02", "startTime": "11:00", "doctorId": ids["ben"],
               "notes": " moved "})
    call("reschedule full", "PATCH", three + "/reschedule",
         json={"appointmentDate": "2027-03-02", "startTime": "11:00", "doctorId": ids["ben"]})
    call("reschedule same day", "PATCH", three + "/reschedule",
         json={"appointmentDate": MONDAY, "startTime": "11:30"})
    call("no show", "PATCH", three + "/status",
         json={"status": "no_show", "cancellationReason": "absent"})
    r.sql('UPDATE patient_invoices SET "paymentDeadlineAt" = now() + interval \'1 day\''
          ' WHERE "appointmentId" = :id', id=second)
    call("check in held", "PATCH", two + "/status", json={"status": "checked_in"})
    call("history", "GET", one + "/status-history")
    call("list", "GET", "?sortBy=createdAt:ASC")

    for name, query in (
            ("appointment rows",
             'SELECT status::text, "tokenNumber", "appointmentDate"::text, "startTime", "endTime",'
             ' "visitType"::text, reason, notes, "cancellationReason", "cancelledByUserId",'
             ' ("cancelledAt" IS NOT NULL) AS cancelled, "doctorId" FROM appointments WHERE'
             ' "tenantId" = :t ORDER BY "createdAt"'),
            ("invoice rows",
             'SELECT status::text, subtotal, discount, tax, total, "amountPaid", "amountDue",'
             ' currency, "refundStatus"::text, ("paymentDeadlineAt" IS NOT NULL) AS held,'
             ' ("paidAt" IS NOT NULL) AS paid, "createdByUserId", "branchId" FROM patient_invoices'
             ' WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("invoice items",
             'SELECT "serviceType"::text, description, qty, rate, amount, "gstPercent",'
             ' "taxTreatment"::text, "taxableAmount", "cgstAmount", "sgstAmount",'
             ' "priceIncludesGst" FROM patient_invoice_items WHERE "tenantId" = :t'
             ' ORDER BY "createdAt", "sortOrder"'),
            ("refunds", 'SELECT amount, status::text, reason, "branchId" FROM patient_refunds'
                        ' WHERE "tenantId" = :t'),
            ("vitals rows", 'SELECT bp, pulse, temp, spo2, weight, height, "painScore", notes,'
                            ' "recordedByUserId" FROM appointment_vitals WHERE "tenantId" = :t'),
            ("notices", 'SELECT title, message, type::text, "entityType", "actionLabel",'
                        ' "actionUrl", "userId" FROM notifications WHERE "tenantId" = :t'
                        ' ORDER BY "entityType", title, message, "userId"'),
            ("activity", 'SELECT action::text, "entityType", "oldData"::text AS old,'
                         ' "newData"::text AS new, "actorNamespace"::text FROM activity_logs'
                         ' WHERE "tenantId" = :t ORDER BY "createdAt"')):
        r.rows(name, query)
    assert TODAY
    return r.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_writes_answer(results):
    assert results["first"][0] == 201 and results["first"][1]["data"]["tokenNumber"] == "T-001"
    assert results["full"][1]["message"].startswith("Requested slot is already full")
    assert results["complete"][0] == 200, results["complete"]
    assert not {k: v for k, v in results.items() if v[0] >= 500}


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_writes_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    print("\n".join(f"STEP {s} {b.get('message') if isinstance(b, dict) else len(b)} :: {k}"
                    for k, s, b in theirs))
    assert not report, report
