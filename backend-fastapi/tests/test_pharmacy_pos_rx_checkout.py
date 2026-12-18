"""Checkout billed against a prescription, against the live NestJS."""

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
    H1,
    JOURNAL,
    SALES,
    STOCK,
    TENDERS,
    VOUCHERS,
    bill,
    execute,
    finish,
    seed,
    support,
)
from tests.test_pharmacy_pos_returns import steps
from tests.test_pharmacy_pos_rx import APPOINTMENTS, MOVES, REORDERS

BASE = "/api/v1/pharmacy"
LINES = ('SELECT s.code, i."medicineName", i.qty, i."substitutedForName", i."substitutionId" IS NULL'
         ' FROM pharmacy_pos_sale_items i JOIN pharmacy_pos_sales s ON s.id = i."saleId" WHERE'
         ' s."tenantId" = :t ORDER BY s.code, i."medicineName", i.qty')
LINKS = ('SELECT code, "consultationId" IS NULL, "prescriptionId" IS NULL, "doctorName" FROM'
         ' pharmacy_pos_sales WHERE "tenantId" = :t ORDER BY code')
DELIVERIES = ('SELECT code, status::text, "recipientName", "recipientPhone", address, "codAmount",'
              ' notes FROM pharmacy_deliveries WHERE "tenantId" = :t ORDER BY code')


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
    support.insert(engine, "user_profiles", userId=doctor, firstName="Meera", lastName="Iyer",
                   licenseNo="MC-7")
    department = support.insert(engine, "departments", name="Skin", tenantId=tenant)
    stranger = support.insert(engine, "patients", fullName="Ben Cole",
                              patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=stranger, tenantId=tenant)
    solo = support.insert(engine, "patients", fullName="Lone Ranger",
                          patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=solo, tenantId=tenant)
    execute(engine, 'UPDATE pharmacy_pos_settings SET "allowWalkInDueBilling" = true'
                    ' WHERE "tenantId" = :t', t=tenant)

    def visit(who, back, clock, status="prescribed", items=()):
        appointment = support.insert(
            engine, "appointments", tenantId=tenant, patientId=who, doctorId=doctor,
            departmentId=department, branchId=branch, appointmentDate=day(back),
            startTime=clock, endTime="23:59", prescriptionStatus=status)
        prescription = support.insert(engine, "appointment_prescriptions", tenantId=tenant,
                                      appointmentId=appointment, patientId=who, doctorId=doctor)
        for order, (medication, quantity, medicine) in enumerate(items):
            support.insert(engine, "appointment_prescription_items", prescriptionId=prescription,
                           medication=medication, quantity=quantity, medicineId=medicine,
                           sortOrder=order)
        return appointment, prescription

    patient = f["patient"]
    a1, p1 = visit(patient, 0, "09:00", items=[("Para", "10", f["para"]), ("Syrup", "2", f["syrup"])])
    a2, _ = visit(stranger, 0, "10:00", items=[("Para", "4", f["para"])])
    a3, _ = visit(patient, 0, "11:00", status="not_started", items=[("Para", "1", f["para"])])
    a4, _ = visit(solo, 0, "12:00", items=[("Para", "6", f["para"])])
    a5, _ = visit(stranger, 1, "13:00", items=[("Syrup", "3", f["syrup"])])
    a6, _ = visit(stranger, 2, "14:00", items=[("Syrup", "3", f["syrup"])])
    a7, p7 = visit(stranger, 5, "15:00", items=[("Para", "4", f["para"])])
    support.insert(engine, "pharmacy_substitutions", tenantId=tenant,
                   prescribedMedicineId=f["para"], substituteMedicineId=f["pack"],
                   approvedByUserId=doctor, approvedByName="Dr Iyer")
    support.insert(engine, "pharmacy_substitutions", tenantId=tenant,
                   prescribedMedicineId=f["syrup"], substituteMedicineId=f["loose"],
                   approvedByUserId=doctor, approvedByName="Dr Iyer", isActive=False)
    support.insert(engine, "prescription_reorder_requests", tenantId=tenant, patientId=stranger,
                   prescriptionId=p7, appointmentId=a7, fulfilmentMode="delivery",
                   deliveryAddress="12 Park Rd", deliveryPhone="9876500000")

    post = "/pos/checkouts"
    para = lambda qty, **extra: {"medicineId": f["para"], "qty": qty, **extra}
    patient_bill = lambda who, **values: bill(f, customerType="patient", patientId=who, **values)
    call("walk-in named", "POST", post, json=bill(f, consultationId=a1, items=[para(1)]))
    call("bad prescription", "POST", post, json=patient_bill(patient, prescriptionId=p1,
                                                              items=[para(1)]) | {
        "consultationId": a2})
    call("unknown", "POST", post, json=patient_bill(patient, consultationId=str(uuid.uuid4()),
                                                     items=[para(1)]))
    call("foreign", "POST", post, who=foreign, json=patient_bill(
        patient, consultationId=a1, items=[para(1)]))
    call("wrong patient", "POST", post, json=patient_bill(stranger, consultationId=a1,
                                                           items=[para(1)]))
    call("unsigned", "POST", post, json=patient_bill(patient, consultationId=a3, items=[para(1)]))
    call("mismatch", "POST", post, json=patient_bill(
        patient, consultationId=a1, prescriptionId=str(uuid.uuid4()), items=[para(1)]))
    call("too many", "POST", post, json=patient_bill(patient, consultationId=a1, items=[para(99)]))
    call("not on it", "POST", post, json=patient_bill(patient, consultationId=a1, items=[
        {"medicineId": f["h1"], "qty": 1}], doctorName="Dr Who"))
    call("part", "POST", post, json=patient_bill(patient, consultationId=a1, items=[
        para(4), {"medicineId": f["loose"], "qty": 10}], paymentMethod="UPI"))
    call("auto", "POST", post, json=patient_bill(solo, items=[para(2)]))
    call("auto over", "POST", post, json=patient_bill(solo, items=[para(50)]))
    call("two open", "POST", post, json=patient_bill(stranger, items=[{
        "medicineId": f["syrup"], "qty": 1}]))
    call("substitute", "POST", post, json=patient_bill(patient, consultationId=a1, items=[
        {"medicineId": f["pack"], "qty": 3, "substitutedForMedicineId": f["para"]}]))
    call("substitute self", "POST", post, json=patient_bill(patient, consultationId=a1, items=[
        {"medicineId": f["para"], "qty": 1, "substitutedForMedicineId": f["para"]}]))
    call("substitute withdrawn", "POST", post, json=patient_bill(stranger, consultationId=a5, items=[
        {"medicineId": f["loose"], "qty": 10, "substitutedForMedicineId": f["syrup"]}]))
    call("substitute reverse", "POST", post, json=patient_bill(stranger, consultationId=a2, items=[
        {"medicineId": f["para"], "qty": 1, "substitutedForMedicineId": f["pack"]}]))
    call("substitute none", "POST", post, json=patient_bill(patient, items=[
        {"medicineId": f["pack"], "qty": 1, "substitutedForMedicineId": f["para"]}]))
    call("refill delivery", "POST", post, json=patient_bill(stranger, consultationId=a7, items=[
        para(4)], paidAmount=10))
    call("rest", "POST", post, json=patient_bill(patient, consultationId=a1, items=[
        para(2), {"medicineId": f["syrup"], "qty": 2}]))
    call("over rest", "POST", post, json=patient_bill(patient, consultationId=a1, items=[para(3)]))
    call("done", "POST", post, json=patient_bill(patient, consultationId=a1, items=[para(1)]))
    call("pending", "GET", "/prescriptions/pending", params={"status": "Dispensed"})
    return finish(call, engine, ("sales", SALES), ("lines", LINES), ("links", LINKS),
                  ("appointments", APPOINTMENTS), ("reorders", REORDERS), ("deliveries", DELIVERIES),
                  ("moves", MOVES), ("stock", STOCK), ("batches", BATCHES), ("tenders", TENDERS),
                  ("vouchers", VOUCHERS), ("h1", H1), ("journal", JOURNAL))


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("part", "auto", "substitute", "refill delivery", "rest"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
