"""Refill worklist, customer profile and recall notice, against both servers. Nothing is sent."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_gstr import sale
from tests.test_pharmacy_core_stores import stocked


def seed(engine, clinic, tag):
    t = clinic["tenant"]
    medicine, (batch, _) = stocked(engine, clinic, "Amoxil", "W1")
    patient = core.add(engine, "patients", patientNumber=f"{tag}-1", fullName="Asha Rao",
                       phone="9000000000", email="a@example.test", allergies=["Penicillin", "nil"])
    core.add(engine, "patient_tenant_links", patientId=patient, tenantId=t)
    stranger = core.add(engine, "patients", patientNumber=f"{tag}-2", fullName="Nobody")
    doctor = core.add(engine, "users", email=f"doc-{tag}@example.test", password="x",
                      userType="TENANT", tenantId=t)
    dept = core.add(engine, "departments", name="Skin", tenantId=t)
    visit = core.add(engine, "appointments", tenantId=t, patientId=patient, doctorId=doctor,
                     departmentId=dept, branchId=clinic["branch"], appointmentDate="2026-07-01",
                     startTime="09:00", endTime="09:30", prescriptionStatus="prescribed")
    rx = core.add(engine, "appointment_prescriptions", tenantId=t, appointmentId=visit,
                  patientId=patient, doctorId=doctor,
                  additionalNotes="note\n[START_CONSULTATION_ALLERGIES]\nSulfa")
    core.add(engine, "appointment_prescription_items", prescriptionId=rx, medication="Amoxil 500",
             dosage="1 tab", frequency="1-0-1", duration="7 days", quantity="14", refillCount=2,
             refillValidUntil="2099-01-01", medicineId=medicine, sortOrder=0)
    for qty, day in ((14, "2026-06-01"), (14, "2026-06-10")):
        core.add(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=medicine,
                 code=f"T{day}", type="Dispensed", quantity=qty, previousStock=100, newStock=86,
                 unitPrice=1, amount=1, referenceType="Prescription", referenceId=visit,
                 transactionDate=f"{day} 10:00:00", batchId=batch, createdBy=doctor)
    sold = sale(engine, clinic, medicine, "P-1", (("3004", 12, 100, 6, "Amoxil"),), patientId=patient,
         customerType="patient", totalAmount=112, paidAmount=12, dueAmount=100,
         paymentStatus="Partial")
    core.add(engine, "patient_wallet_entries", tenantId=t, patientId=patient, amount=40,
             source="top_up", runningBalance=40)
    core.add(engine, "pharmacy_credit_notes", tenantId=t, noteNumber="CN-1", financialYear="2026-27", saleId=sold, customerName="Asha", createdByUserId=doctor, noteDate="2026-06-02",
             patientId=patient, totalAmount=20, reason="Returned")
    core.add(engine, "pharmacy_refill_confirmations", tenantId=t, patientId=patient,
             medicineName="Amoxil", tokenHash=tag, prescriptionId=rx, consultationId=visit, runOutDate="2026-06-24", expiresAt="2020-01-01 00:00:00")
    core.add(engine, "pharmacy_deliveries", tenantId=t, code="D-1", recipientName="Asha", createdByUserId=doctor, saleId=sold, patientId=patient,
             address="Home", courier="Self")
    return medicine, batch, patient, stranger, visit


def run(client, engine):
    clinic = core.clinic(engine)
    other = core.clinic(engine)
    call = core.Calls(client, clinic)
    tag = core.new_id()[-6:]
    medicine, batch, patient, stranger, visit = seed(engine, clinic, tag)

    work = "/refills/worklist"
    call("worklist", "GET", f"{work}?asOf=2026-06-25")
    call("worklist early", "GET", f"{work}?asOf=2026-06-01&remindDaysBefore=0")
    call("worklist none", "GET", f"{work}?asOf=2026-08-01&remindDaysBefore=60")
    call("worklist branch", "GET", f"{work}?asOf=2026-06-25&branchId={other['branch']}")
    call("worklist this branch", "GET", f"{work}?asOf=2026-06-25&branchId={clinic['branch']}")
    call("worklist empty", "GET", f"{work}?asOf=2026-06-25", clinic=other)
    call("worklist bad", "GET", f"{work}?asOf=x&remindDaysBefore=99&branchId=1&zz=1")
    call("worklist bad int", "GET", f"{work}?remindDaysBefore=1.5")
    call("worklist reader", "GET", work, who="reader")

    profile = f"/customers/{patient}/profile"
    call("profile", "GET", profile)
    call("profile stranger", "GET", f"/customers/{stranger}/profile")
    call("profile foreign", "GET", profile, clinic=other)
    call("profile missing", "GET", f"/customers/{core.new_id()}/profile")
    call("profile bad id", "GET", "/customers/x/profile")
    call("profile reader", "GET", profile, who="reader")

    notify = "/recall/notify"
    call("notify no batch", "POST", notify, json={})
    call("notify bad", "POST", notify, json={"batchNo": 1, "batchId": "x", "zz": 1})
    call("notify long", "POST", notify, json={"batchNo": "x" * 61})
    call("notify missing", "POST", notify, json={"batchNo": "nope"})
    call("notify foreign", "POST", notify, clinic=other, json={"batchId": batch})
    call("notify reader", "POST", notify, who="reader", json={"batchNo": "B1"})
    return untagged(call.log, tag)


def untagged(value, tag):
    if isinstance(value, (list, tuple)):
        return [untagged(v, tag) for v in value]
    if isinstance(value, dict):
        return {k: untagged(v, tag) for k, v in value.items()}
    return value.replace(tag, "TAG") if isinstance(value, str) else value


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("worklist", "profile"):
        assert ours[step][0] == 200, (step, ours[step])
    assert ours["worklist"][1]["data"]["due"] or ours["worklist"][1]["data"]["blocked"]
    assert ours["profile"][1]["data"]["bills"]


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
