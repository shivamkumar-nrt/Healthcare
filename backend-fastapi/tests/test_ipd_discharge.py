"""IPD discharge, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
TOMORROW = str(date.today() + timedelta(days=2))


def _bill(s, admission, number, net, **extra):
    return s.chart("ipd_bills", admission, billNumber=f"B-{s.tenant[:8]}-{number}",
                   billType="Final", periodFrom="2026-01-01", periodTo="2026-01-02",
                   subtotal=net, taxTotal=0, netAmount=net, status="Issued",
                   issuedByUserId=s.director, issuedAt=ago(days=1), patientShare=net, **extra)


def seed(s: Ipd) -> None:
    s.admit("stay", "Stay One")
    s.admit("clean", "Clean Two")
    s.admit("gone", "Gone Three", status="Discharged", dischargedOn=ago(days=1),
            admittedOn=ago(days=5))
    s.admit("lama", "Lama Four", status="LAMA", dischargedOn=ago(days=1))
    s.admit("dead", "Dead Five", status="Expired", dischargedOn=ago(days=1))
    s.admit("far", "Far Six", branch="annex")
    s.admit("nodept", "No Dept", departmentId=None)
    with s.engine.begin() as c:
        schedule = insert(c, "schedules", tenantId=s.tenant, doctorId=s.ids["doctor"],
                          departmentId=s.ids["dept"], branchId=s.ids["branch"])
        for day in DAYS:
            insert(c, "schedule_sessions", scheduleId=schedule, day=day, startTime="00:00",
                   endTime="23:45", type="OPD", slotDuration=15, maxPatientsPerSlot=1)
    order = s.chart("ipd_orders", "stay", orderType="Medication", orderedByUserId=s.director,
                    orderedAt=ago(days=2), startAt=ago(days=2))
    s.add("ipd_order_medications", tenantId=s.tenant, orderId=order, medicineId=s.medicine("Paracetamol"),
          medicineName="Paracetamol", doseAmount=500, doseUnit="mg", route="Oral",
          frequency="TDS", durationDays=5, instructions="After food")
    prn = s.chart("ipd_orders", "stay", orderType="Medication", orderedByUserId=s.director,
                  orderedAt=ago(days=1), startAt=ago(days=1), status="Held")
    s.add("ipd_order_medications", tenantId=s.tenant, orderId=prn, medicineId=s.medicine("Ondansetron"),
          medicineName="Ondansetron", doseAmount=4.5, doseUnit="mg", route="IV",
          frequency="PRN", isPrn=True, prnIndication="nausea")
    s.chart("ipd_clinical_notes", "stay", authorId=s.director, noteType="Progress",
            assessment="Better", plan="Continue", status="Signed",
            signedAt="2026-01-03 20:00:00")
    s.chart("ipd_clinical_notes", "stay", authorId=s.director, noteType="Admission",
            assessment="Febrile", status="Signed", signedAt="2026-01-02 02:00:00")
    s.chart("ipd_clinical_notes", "stay", authorId=s.director, noteType="Procedure",
            assessment="hidden", status="Signed", signedAt="2026-01-02 02:00:00",
            isPrivate=True)
    s.chart("ipd_nursing_notes", "stay", nurseUserId=s.ids["nurse"], category="General",
            priority="High", note="watch", recordedAt=ago(hours=5))
    s.chart("ipd_care_plans", "stay", problem="p", goal="g", interventions=["i"],
            createdByUserId=s.director)
    s.chart("ipd_charges", "stay", chargeType="Other", description="d", qty=1, rate=123456.5,
            amount=123456.5, taxAmount=0.25, serviceDate="2026-01-02",
            postedByUserId=s.director, postedAt=ago(days=1))
    bill = _bill(s, "gone", "1", 1000.5)
    s.chart("ipd_payments", "gone", billId=bill, amount=600, method="Cash",
            receiptNumber=f"R-{s.tenant[:8]}-1", receivedByUserId=s.director,
            receivedAt=ago(days=1))
    s.ids["gone_bill"] = bill
    s.chart("ipd_charges", "gone", chargeType="Other", description="late", qty=1, rate=10,
            amount=10, serviceDate="2026-01-02", postedByUserId=s.director,
            postedAt=ago(days=1))


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    a = lambda key: f"/admissions/{s.ids[key]}/discharge"
    stay, clean = a("stay"), a("clean")

    s("bad id", "GET", "/admissions/abc/discharge")
    s("bad id and body put", "PUT", "/admissions/abc/discharge/summary", json={"zz": 1})
    s("bad id and body add", "POST", "/admissions/abc/discharge/summary/addenda", json={})
    s("bad id and body follow", "POST", "/admissions/abc/discharge/follow-up", json={})
    s("unknown admission", "GET", f"/admissions/{uuid.uuid4()}/discharge")
    s("foreign clinic", "GET", stay, who=other.headers())
    s("workflow", "GET", stay)
    s("workflow lama", "GET", f"{stay}?outcome=LAMA")
    s("workflow junk outcome", "GET", f"{stay}?outcome=zzz")
    s("workflow clean", "GET", clean)
    s("annex hidden by active branch", "GET", a("far"),
      who={**s.headers(), "x-active-branch-id": s.ids["branch"]})
    s("annex director", "GET", a("far"))
    s("draft", "GET", f"{stay}/draft")
    s("draft empty", "GET", f"{clean}/draft")
    s("nurse cannot draft", "GET", f"{stay}/draft", who=s.headers("nobody"))
    s("sign before write", "POST", f"{stay}/summary/sign")
    s("addendum before write", "POST", f"{stay}/summary/addenda", json={"text": "abc"})
    medicine = {"name": " Para ", "dose": " 1 g ", "route": "Oral", "frequency": "OD",
                "duration": "2 days", "instructions": " "}
    for label, body in {
        "types": {"finalDiagnosis": 1, "conditionAtDischarge": "Great", "aiDraftId": "x",
                  "dischargeMedications": "x", "hospitalCourse": "c" * 8001},
        "medicine": {"dischargeMedications": [{"name": 1, "zz": 2}]},
        "too many": {"dischargeMedications": [medicine] * 41},
        "unknown": {"signedAt": "x"},
    }.items():
        s(f"invalid {label}", "PUT", f"{stay}/summary", json=body)
    s("foreign draft", "PUT", f"{stay}/summary", json={"aiDraftId": str(uuid.uuid4())})
    s("save empty", "PUT", f"{stay}/summary", json={})
    s("sign incomplete", "POST", f"{stay}/summary/sign")
    s("save", "PUT", f"{stay}/summary", json={
        "finalDiagnosis": "  Viral fever ", "hospitalCourse": "   ", "proceduresDone": "none",
        "conditionAtDischarge": "Stable", "followUp": "1 week",
        "dischargeMedications": [medicine, {**medicine, "name": "  "}]})
    s("save again same", "PUT", f"{stay}/summary", json={"followUp": "1 week"})
    s("save nulls", "PUT", f"{stay}/summary",
      json={"followUp": None, "dischargeMedications": None, "instructions": "rest"})
    ai = s.chart("ipd_ai_drafts", "stay", useCase="ipd_discharge_summary", transcript="t",
                 result={"a": 1}, createdByUserId=s.director)
    wrong = s.chart("ipd_ai_drafts", "stay", useCase="ipd_orders", transcript="t",
                    result={"a": 1}, createdByUserId=s.director)
    dropped = s.chart("ipd_ai_drafts", "stay", useCase="ipd_discharge_summary", transcript="t",
                      result={"a": 1}, createdByUserId=s.director, status="Discarded", resolvedByUserId=s.director,
                      resolvedAt=ago(hours=1))
    s("wrong use case", "PUT", f"{stay}/summary", json={"aiDraftId": wrong})
    s("discarded draft", "PUT", f"{stay}/summary", json={"aiDraftId": dropped})
    s("save dictated", "PUT", f"{stay}/summary", json={"aiDraftId": ai, "redFlags": "fever"})
    s("workflow with draft", "GET", stay)
    s("sign", "POST", f"{stay}/summary/sign")
    s("sign twice", "POST", f"{stay}/summary/sign")
    s("edit signed", "PUT", f"{stay}/summary", json={"followUp": "x"})
    for label, body in {"empty": {}, "short": {"text": "a"}, "type": {"text": 5},
                        "blank": {"text": "     "}}.items():
        s(f"addendum {label}", "POST", f"{stay}/summary/addenda", json=body)
    s("addendum", "POST", f"{stay}/summary/addenda", json={"text": "  More detail  "})
    s("workflow signed", "GET", stay)

    s("certificate active", "GET", f"{stay}/clearance-certificate")
    s("certificate owing", "GET", f"{a('gone')}/clearance-certificate")
    s.sql("UPDATE ipd_charges SET status = 'Billed', \"billId\" = :b WHERE \"admissionId\" = :a",
          a=s.ids["gone"], b=s.ids["gone_bill"])
    s("certificate due", "GET", f"{a('gone')}/clearance-certificate")
    s.chart("ipd_payments", "gone", billId=s.ids["gone_bill"], amount=400.5, method="UPI",
            receiptNumber=f"R-{s.tenant[:8]}-2", receivedByUserId=s.director,
            receivedAt=ago(days=1))
    s.chart("ipd_deposits", "gone", kind="Deposit", amount=250, method="Cash",
            receiptNumber=f"D-{s.tenant[:8]}-1", receivedByUserId=s.director,
            receivedAt=ago(days=1))
    s("certificate", "GET", f"{a('gone')}/clearance-certificate")

    booking = {"appointmentDate": TOMORROW, "startTime": "11:30"}
    s("follow empty", "POST", f"{a('gone')}/follow-up", json={})
    s("follow bad", "POST", f"{a('gone')}/follow-up",
      json={"appointmentDate": "1-1-2026", "startTime": "25:00", "doctorId": "x",
            "departmentId": 1, "reason": "r" * 301})
    s("follow dead", "POST", f"{a('dead')}/follow-up", json=booking)
    s("follow past", "POST", f"{a('gone')}/follow-up",
      json={**booking, "appointmentDate": "2020-01-01"})
    s("follow no dept", "POST", f"{a('nodept')}/follow-up", json=booking)
    s("follow unknown doctor", "POST", f"{a('gone')}/follow-up",
      json={**booking, "doctorId": str(uuid.uuid4())})
    s("follow", "POST", f"{a('gone')}/follow-up", json=booking)
    s("follow again same slot", "POST", f"{a('lama')}/follow-up",
      json={**booking, "reason": "Check"})

    s("no token", "GET", stay, who={"x-tenant-subdomain": s.clinic["slug"]})
    s("no permission", "GET", stay, who=s.headers("nobody"))
    for label, method, suffix in (("sign", "POST", "/summary/sign"),
                                  ("certificate", "GET", "/clearance-certificate"),
                                  ("follow", "POST", "/follow-up")):
        s(f"no permission {label}", method, stay + suffix, who=s.headers("nobody"), json={})

    s.table("summaries", 'SELECT "finalDiagnosis", "hospitalCourse", "proceduresDone", status,'
                         ' "conditionAtDischarge", "dischargeMedications", "followUp",'
                         ' instructions, "redFlags", "entryMode", "aiDraftId" IS NULL,'
                         ' "signedAt" FROM ipd_discharge_summaries'
                         ' WHERE "tenantId" = :t')
    s.table("drafts", 'SELECT "useCase", status, "resolvedByUserId" FROM ipd_ai_drafts'
                      ' WHERE "tenantId" = :t ORDER BY "useCase", status')
    s.table("appointments", 'SELECT reason, notes, status, "startTime", "visitType"'
                            ' FROM appointments WHERE "tenantId" = :t ORDER BY reason')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("workflow", "draft", "save", "sign", "addendum", "certificate", "follow"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
