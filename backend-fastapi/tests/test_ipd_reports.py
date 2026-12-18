"""IPD reports, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

TABLES = ("census-wards", "mar-wards", "doctor-activity", "charges-by-type", "revenue-by-doctor",
          "revenue-by-department", "outstanding-bills", "readmissions", "mlc-register")


# one instant for both runs: these dates are older than the recorder blurs
BASE = ago()


def seed(s: Ipd) -> None:
    s.admit("one", "=Stay, One", admittedOn=ago(days=3), isMlc=True, mlcNumber="MLC-1",
            mlcInformedOn=ago(days=2), mlcPoliceStation="North", mlcOfficerName='A "B"',
            icdCode="A01")
    s.admit("two", "Stay Two", admittedOn=ago(days=2), isMlc=True)
    s.admit("old", "Stay Old", admittedOn=BASE - timedelta(days=20),
            status="Discharged", dischargedOn=BASE - timedelta(days=15), provisionalDiagnosis="Cough")
    s.admit("lama", "Stay Lama", admittedOn=BASE - timedelta(days=9),
            status="LAMA", dischargedOn=BASE - timedelta(days=5))
    s.admit("far", "Far Five", branch="annex", admittedOn=ago(days=4))
    s.sql("UPDATE patients SET gender = 'male', \"dateOfBirth\" = '1990-02-03' WHERE id = :p",
          p=s.ids["one_patient"])
    s.sql('UPDATE ipd_admissions SET "patientId" = :p WHERE id = :a', p=s.ids["old_patient"],
          a=s.ids["two"])
    s.sql("UPDATE hospital_beds SET status = 'Occupied' WHERE id IN (:a, :b)",
          a=s.ids["one_bed"], b=s.ids["two_bed"])

    def dose(admission, days, status, delay=0, **more):
        given = ago(days=days, minutes=-delay) if status == "Administered" else None
        s.chart("ipd_medication_administrations", admission, medicationName="Drug", route="IV",
                scheduledAt=ago(days=days), administeredAt=given, status=status,
                administeredByUserId=s.director if given else None,
                createdByUserId=s.director, **more)

    for delay in (0, 10, 90):
        dose("one", 1, "Administered", delay)
    dose("one", 1, "Administered", isPrn=True)
    dose("one", 1, "Administered", isHighAlert=True)
    dose("two", 1, "Held", reasonCode="Fasting")
    dose("two", 2, "Refused", reasonCode="Fasting")
    dose("two", 1, "Omitted")
    dose("far", 1, "Missed")
    dose("far", 1, "Pending")

    for admission, days, doctor, minutes in (("one", 3, "doctor", 10), ("one", 2, "doctor", 21),
                                             ("two", 2, "director", None)):
        s.chart("ipd_doctor_visits", admission, doctorId=s.ids[doctor], visitType="Round",
                startedAt=ago(days=days),
                endedAt=ago(days=days, minutes=-minutes) if minutes else None)
    s.chart("ipd_clinical_notes", "one", authorId=s.ids["doctor"], noteType="Progress",
            status="Signed", signedAt=ago(days=2), subjective="ok")

    bill = {"billType": "Interim", "periodFrom": date.today(), "periodTo": date.today(),
            "taxTotal": 0, "issuedByUserId": s.director, "issuedAt": ago(days=1)}
    for number, admission, net, paid in (("B1", "one", 1000, 250.5), ("B2", "two", 500, 500),
                                         ("B3", "far", 300, None)):
        bill_id = s.chart("ipd_bills", admission, billNumber=f"{number}-{s.tenant[-8:]}",
                          subtotal=net + 10, discountAmount=10, discountReason="round",
                          discountApprovedByUserId=s.director, netAmount=net, patientShare=net,
                          **bill)
        if paid:
            s.chart("ipd_payments", admission, billId=bill_id, amount=paid,
                    method="Cash" if number == "B1" else "UPI", receivedByUserId=s.director,
                    receivedAt=ago(days=1), receiptNumber=f"R{number}-{s.tenant[-8:]}")
    for index, (kind, amount) in enumerate((("Deposit", 2000), ("Refund", 150.25))):
        s.chart("ipd_deposits", "one", kind=kind, amount=amount, method="Cash",
                receivedByUserId=s.director, receivedAt=ago(days=1),
                receiptNumber=f"D{index}-{s.tenant[-8:]}")
    for admission, kind, amount, tax in (("one", "Bed", 3000, 0), ("one", "Lab", 400.4, 72.07),
                                         ("two", "Other", 99.99, 5)):
        s.chart("ipd_charges", admission, chargeType=kind, description="x", qty=1, rate=amount,
                amount=amount, taxAmount=tax, serviceDate=date.today() - timedelta(days=1),
                postedAt=ago(days=1))


def run(client, engine):
    s = Ipd(client, engine, base="/api/v1/ipd/reports")
    other = Ipd(client, engine, base="/api/v1/ipd/reports")
    seed(s)
    for name in ("census", "mar", "visits", "financial", "readmissions", "mlc-register"):
        s(name, "GET", f"/{name}")
        s(f"{name} branch", "GET", f"/{name}?branchId={s.ids['annex']}&zz=1")
        s(f"{name} empty clinic", "GET", f"/{name}", who=other.headers())
    s("census active branch", "GET", "/census",
      who={**s.headers(), "x-active-branch-id": s.ids["branch"]})
    s("census foreign branch", "GET", f"/census?branchId={other.ids['branch']}")
    s("census junk branch", "GET", "/census?branchId=abc&from=")
    s("census range", "GET", f"/census?from={date.today() - timedelta(days=2)}&to={date.today()}")
    for label, query in {"text": "from=abc", "reversed": "from=2026-02-02&to=2026-01-01",
                         "unreal": "from=2026-02-30", "long": "from=2020-01-01",
                         "junk to": "to=abc", "month": "to=2026-13-01",
                         "ignored": f"from={'1' * 41}"}.items():
        s(f"range {label}", "GET", f"/mar?{query}")
    for value in ("", "1", "365", "0", "366", "1000", "abc"):
        s(f"window {value or 'blank'}", "GET", f"/readmissions?windowDays={value}")
    s("export none", "GET", "/export")
    s("export junk", "GET", "/export?table=zz&windowDays=abc")
    s("export bad window", "GET", "/export?table=census-wards&windowDays=abc")
    s("export bad range", "GET", "/export?table=census-wards&from=abc")
    for table in TABLES:
        s(f"export {table}", "GET", f"/export?table={table}")

    s("no token", "GET", "/census", who={"x-tenant-subdomain": s.clinic["slug"]})
    for name in ("census", "mar", "visits", "financial", "readmissions", "mlc-register",
                 "export"):
        s(f"no permission {name}", "GET", f"/{name}", who=s.headers("nobody"))

    for index, (step, status, body) in enumerate(s.log):
        data = body.get("data") if step.startswith("export ") else None
        if data and "base64" in data:
            text = base64.b64decode(data["base64"]).decode()
            data = {**data, "base64": s.clean(text).split("\r\n")}
            s.log[index] = (step, status, {**body, "data": data})
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("census", "mar", "visits", "financial", "readmissions", "mlc-register",
                 *(f"export {t}" for t in TABLES)):
        assert results[step][0] == 200, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
