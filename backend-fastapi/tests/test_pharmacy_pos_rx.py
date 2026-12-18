"""GET prescriptions/pending and POST prescriptions/:id/dispense, against the live NestJS."""

import json
import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.harness import differences
from tests.pos_parity import (
    BATCHES,
    JOURNAL,
    STOCK,
    execute,
    finish,
    seed,
    support,
)
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
APPOINTMENTS = ('SELECT "startTime", "prescriptionStatus" FROM appointments WHERE "tenantId" = :t'
                ' ORDER BY "startTime"')
REORDERS = ('SELECT status, "handledByUserId" IS NULL FROM prescription_reorder_requests WHERE'
            ' "tenantId" = :t ORDER BY "createdAt"')
MOVES = ('SELECT type::text, "referenceType", "referenceCode" = "referenceId"::text, quantity,'
         ' reason, notes FROM pharmacy_stock_transactions WHERE "tenantId" = :t AND'
         ' "referenceType" = \'Prescription\' ORDER BY "createdAt", quantity')


def day(back=0):
    return (datetime.now(UTC).date() - timedelta(days=back)).isoformat()


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant, branch = clinic["tenant"], clinic["branch"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    tag = uuid.uuid4().hex[:8]
    doctor = support.insert(engine, "users", email=f"doc-{tag}@example.test", password="unused",
                            userType="TENANT", tenantId=tenant)
    support.insert(engine, "user_profiles", userId=doctor, firstName="Meera", lastName="Iyer")
    nameless = support.insert(engine, "users", email=f"bare-{tag}@example.test", password="unused",
                              userType="TENANT", tenantId=tenant)
    department = support.insert(engine, "departments", name="Skin", tenantId=tenant)
    patient = f["patient"]
    execute(engine, "UPDATE patients SET allergies = ARRAY['Penicillin allergy'],"
                    " \"pregnancyStatus\" = 'Trimester 2' WHERE id = :p", p=patient)
    other_patient = support.insert(engine, "patients", fullName="Ben Cole",
                                   patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=other_patient, tenantId=tenant)
    amoxi = support.medicine(engine, tenant, "Amoxicillin 500", "MED-AMX", hsnCode="3004",
                             gstPercent=12)
    support.insert(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=amoxi,
                   batchNo="AX1", expiryDate="2030-01-01", stockQty=50, mrp=22,
                   sellingPrice=19.5, purchasePrice=10)

    def visit(who, back, clock, status="prescribed", doc=doctor, items=()):
        appointment = support.insert(
            engine, "appointments", tenantId=tenant, patientId=who, doctorId=doc,
            departmentId=department, branchId=branch, appointmentDate=day(back),
            startTime=clock, endTime="23:59", prescriptionStatus=status,
            tokenNumber=f"T{clock[:2]}")
        prescription = support.insert(engine, "appointment_prescriptions", tenantId=tenant,
                                      appointmentId=appointment, patientId=who, doctorId=doc)
        for order, (medication, quantity, medicine) in enumerate(items):
            support.insert(engine, "appointment_prescription_items", prescriptionId=prescription,
                           medication=medication, quantity=quantity, medicineId=medicine,
                           sortOrder=order)
        return appointment, prescription

    a1, p1 = visit(patient, 0, "09:00", items=[("Para", "10", f["para"]),
                                               ("Syrup", "2", f["syrup"]),
                                               ("Mystery tonic", "1", None)])
    a2, _ = visit(other_patient, 0, "10:00", doc=nameless, items=[("Para", "4", f["para"])])
    a3, _ = visit(patient, 3, "11:00", items=[("Amoxicillin 500", "6", amoxi)])
    a4, _ = visit(patient, 30, "12:00", items=[("Para", "3", f["para"])])
    a5, p5 = visit(other_patient, 20, "13:00", status="dispensed",
                   items=[("Para", "2", f["para"])])
    a6, _ = visit(patient, 0, "14:00", status="not_started", items=[("Para", "1", f["para"])])
    a7, _ = visit(patient, 0, "15:00", items=[])
    support.insert(engine, "prescription_reorder_requests", tenantId=tenant, patientId=other_patient,
                   prescriptionId=p5, appointmentId=a5, fulfilmentMode="delivery",
                   deliveryAddress="12 Park Rd")

    pending = "/prescriptions/pending"
    call("list", "GET", pending)
    call("list limit", "GET", pending, params={"limit": "1", "page": "2"})
    call("list far page", "GET", pending, params={"limit": "1", "page": "9"})
    call("list search", "GET", pending, params={"search": "meera"})
    call("list token", "GET", pending, params={"search": "t09"})
    call("list sort", "GET", pending, params={"sortBy": "patientName:DESC"})
    call("list sort date", "GET", pending, params={"sortBy": "appointmentDate:DESC"})
    call("list status", "GET", pending, params={"status": "Dispensed"})
    call("list past date", "GET", pending, params={"date": day(3)})
    call("list branch", "GET", pending, params={"branchId": branch})
    call("bad date", "GET", pending, params={"date": "yesterday"})
    call("bad query", "GET", pending, params={"limit": "500", "page": "0", "status": "x",
                                               "branchId": "x", "zz": "1"})
    call("list anon", "GET", pending, who={})
    call("list foreign", "GET", pending, who=foreign)
    call("list clerk", "GET", pending, who="clerk")

    dispense = lambda c: f"/prescriptions/{c}/dispense"
    call("empty", "POST", dispense(a1), json={})
    call("bad", "POST", dispense("x"), json={"items": [{"qty": 0, "fefoOverrideReason": "x",
                                                        "notes": 4}], "zz": 1})
    call("bad id", "POST", dispense("x"), json={"items": [{"medicineId": f["para"], "qty": 1}]})
    call("anon", "POST", dispense(a1), who={}, json={"items": [{"medicineId": f["para"], "qty": 1}]})
    call("unknown", "POST", dispense(str(uuid.uuid4())), json={"items": [
        {"medicineId": f["para"], "qty": 1}]})
    call("foreign", "POST", dispense(a1), who=foreign, json={"items": [
        {"medicineId": f["para"], "qty": 1}]})
    call("unsigned", "POST", dispense(a6), json={"items": [{"medicineId": f["para"], "qty": 1}]})
    call("no lines", "POST", dispense(a7), json={"items": [{"medicineId": f["para"], "qty": 1}]})
    call("bad medicine", "POST", dispense(a1), json={"items": [
        {"medicineId": str(uuid.uuid4()), "qty": 1}]})
    call("not pending", "POST", dispense(a1), json={"items": [{"medicineId": f["h1"], "qty": 1}]})
    call("too many", "POST", dispense(a1), json={"items": [{"medicineId": f["para"], "qty": 99}]})
    call("short", "POST", dispense(a1), json={"items": [{"medicineId": f["syrup"], "qty": 2},
                                                         {"medicineId": f["syrup"], "qty": 1}]})
    call("part", "POST", dispense(a1), json={"items": [
        {"medicineId": f["para"], "qty": 4, "notes": " first ", "referenceCode": "REF-1"}]})
    call("list after part", "GET", pending)
    call("rest", "POST", dispense(a1), json={"items": [{"medicineId": f["para"], "qty": 6},
                                                        {"medicineId": f["syrup"], "qty": 2}]})
    call("again", "POST", dispense(a1), json={"items": [{"medicineId": f["para"], "qty": 1}]})
    call("reorder fill", "POST", dispense(a5), json={"items": [
        {"medicineId": f["para"], "qty": 2}]})
    call("allergy", "POST", dispense(a3), json={"items": [{"medicineId": amoxi, "qty": 6}]})
    call("list after", "GET", pending, params={"status": "Dispensed"})
    return finish(call, engine, ("appointments", APPOINTMENTS), ("reorders", REORDERS),
                  ("moves", MOVES), ("stock", STOCK), ("batches", BATCHES), ("journal", JOURNAL))


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("list", "list limit", "list search", "list sort", "part", "rest",
                 "reorder fill", "allergy"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["list"][1]["data"], ours["list"]


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
