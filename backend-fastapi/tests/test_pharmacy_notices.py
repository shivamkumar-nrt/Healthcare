"""The notices after a pharmacy action, against FastAPI and the live NestJS: the automatic invoice,
the doctor's in-app notice, "your order is ready" and the recall notice.

Nothing leaves the machine: the clinic's mail settings point at a closed local port and no
WhatsApp provider or TeleCRM account is configured, so every attempt ends SKIPPED or FAILED.
"""

import json
import os
import re
import time
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.harness import differences
from tests.pos_parity import bill, execute, finish, query, seed, support
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
EVENTS = ("pharmacy_invoice_sent", "pharmacy_order_ready", "pharmacy_batch_recall")
LOG = ('SELECT "eventId", "templateKey", channel, status, reason, "recipientMasked",'
       ' "entityType", "entityId", "triggeredBy", "patientId" IS NOT NULL, "branchId" IS NOT NULL,'
       ' "staffUserId" IS NOT NULL FROM pharmacy_message_log WHERE "tenantId" = :t'
       ' ORDER BY "createdAt", "eventId", channel, status')
COMMS = ('SELECT "eventId", channel, status, reason, "recipientMasked", "entityType", "entityId",'
         ' source, "deliveryMode" FROM communication_logs WHERE "tenantId" = :t'
         ' ORDER BY "createdAt", "eventId", channel, status')
TRAIL = ('SELECT channel::text, direction::text, purpose::text, title, body, "templateKey",'
         ' "staffUserId" IS NOT NULL FROM patient_communications WHERE "tenantId" = :t'
         ' ORDER BY "occurredAt", title, body')
NOTICES = ('SELECT title, message, type, "entityType", "userId", "actionLabel", "actionUrl",'
           ' "readAt" IS NULL FROM notifications WHERE "tenantId" = :t ORDER BY "createdAt",'
           ' title, message')
APPOINTMENTS = ('SELECT "startTime", "prescriptionStatus" FROM appointments WHERE "tenantId" = :t'
                ' ORDER BY "startTime"')
RESERVATIONS = ('SELECT code, status, "totalAmount", "paymentStatus", "customerName",'
                ' "patientId" IS NULL FROM pharmacy_stock_reservations WHERE "tenantId" = :t'
                ' ORDER BY code')
TELECRM = ('SELECT "lastSyncStatus", "lastSyncError", "lastSyncedAt" IS NULL FROM'
           ' telecrm_integration_settings WHERE "tenantId" = :t')


def day():
    return datetime.now(UTC).date().isoformat()


def _patient(engine, tenant, name, **values) -> str:
    found = support.insert(engine, "patients", fullName=name,
                           patientNumber=f"P-{uuid.uuid4().hex[:10]}", **values)
    support.insert(engine, "patient_tenant_links", patientId=found, tenantId=tenant)
    return found


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant, branch = clinic["tenant"], clinic["branch"]
    support._user(engine, clinic, "Nobody", "nobody", ())
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    tag = uuid.uuid4().hex[:8]
    doctor = support.insert(engine, "users", email=f"doc-{tag}@example.test", password="unused",
                            userType="TENANT", tenantId=tenant)
    support.insert(engine, "user_profiles", userId=doctor, firstName="Meera", lastName="Iyer")
    department = support.insert(engine, "departments", name="Skin", tenantId=tenant)
    asha = f["patient"]
    execute(engine, 'UPDATE patients SET email = \'asha@example.test\', phone = \'9000000001\','
                    ' "whatsappConsent" = false WHERE id = :p', p=asha)
    ben = _patient(engine, tenant, "Ben Cole", phone="9000000002")
    cara = _patient(engine, tenant, "Cara Dube")

    def visit(who, clock, items):
        appointment = support.insert(
            engine, "appointments", tenantId=tenant, patientId=who, doctorId=doctor,
            departmentId=department, branchId=branch, appointmentDate=day(), startTime=clock,
            endTime="23:59", prescriptionStatus="prescribed")
        prescription = support.insert(engine, "appointment_prescriptions", tenantId=tenant,
                                      appointmentId=appointment, patientId=who, doctorId=doctor)
        for order, (medication, quantity, medicine) in enumerate(items):
            support.insert(engine, "appointment_prescription_items", prescriptionId=prescription,
                           medication=medication, quantity=quantity, medicineId=medicine,
                           sortOrder=order)
        return appointment

    a1 = visit(asha, "09:00", [("Para", "15", f["para"]), ("Syrup", "2", f["syrup"])])
    a2 = visit(ben, "10:00", [("Para", "4", f["para"])])
    para = lambda qty, **extra: {"medicineId": f["para"], "qty": qty, **extra}
    patient_bill = lambda who, **values: bill(f, customerType="patient", patientId=who, **values)
    post, hold = "/pos/checkouts", "/reservations"

    def settle():
        time.sleep(1.2)  # the order-ready notice is sent while the hold is being written

    # -- no notification settings: every attempt is skipped ------------------------------------
    call("A sale asha", "POST", post, json=patient_bill(asha, items=[para(1)]))
    call("A sale walk-in", "POST", post, json=bill(
        f, customerMobile="9000000009", customerName="Walk In", items=[para(1)]))
    call("A sale ben", "POST", post, json=patient_bill(ben, items=[para(1)]))
    call("A sale cara", "POST", post, json=patient_bill(cara, items=[para(1)]))
    call("A hold asha", "POST", hold, json={"patientId": asha, "items": [para(2)]})
    settle()
    call("A hold ben", "POST", hold, json={"patientId": ben, "items": [para(1)]})
    settle()
    call("A hold walk-in", "POST", hold, json={"customerName": "Walk In", "items": [para(1)]})
    settle()
    call("A dispense part", "POST", f"/prescriptions/{a1}/dispense",
         json={"items": [para(4), {"medicineId": f["syrup"], "qty": 1}]})
    for step, statement in (("A log", LOG), ("A comms", COMMS), ("A trail", TRAIL),
                            ("A notices", NOTICES)):
        query(engine, call, step, statement)

    # -- mail points at a closed port, WhatsApp is not configured --------------------------------
    execute(engine, 'INSERT INTO notification_settings ("tenantId", "channelEnabled",'
                    ' "eventMatrix", email, "emailPassword") VALUES (:t, CAST(:c AS jsonb),'
                    " CAST(:m AS jsonb), CAST(:e AS jsonb), 'x')", t=tenant,
            c=json.dumps({"email": True, "whatsapp": True, "in_app": True}),
            m=json.dumps({event: {"email": True, "whatsapp": True, "in_app": True}
                          for event in (*EVENTS, "staff_prescription_dispensed")}),
            e=json.dumps({"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "u@x.test"}))
    execute(engine, 'UPDATE patients SET "whatsappConsent" = true, "preferredChannel" = \'EMAIL\','
                    ' "preferredLanguage" = \'hi\' WHERE id = :p', p=asha)
    call("B sale asha", "POST", post, json=patient_bill(asha, items=[para(1)]))
    replay = patient_bill(asha, items=[para(1)]) | {"clientRequestId": str(uuid.uuid4())}
    call("B sale replay", "POST", post, json=replay)
    call("B sale replay again", "POST", post, json=replay)
    call("B sale ben", "POST", post, json=patient_bill(ben, items=[para(1)]))
    call("B sale walk-in", "POST", post, json=bill(
        f, customerMobile="9000000010", customerName="Other Walk", items=[para(1)]))
    call("B sale on prescription", "POST", post, json=patient_bill(
        asha, consultationId=a1, items=[para(5)]))
    call("B hold asha", "POST", hold, json={"patientId": asha, "items": [
        {"medicineId": f["syrup"], "qty": 1}], "holdForHours": 6})
    settle()
    call("B hold asha two items", "POST", hold, json={"patientId": asha, "items": [
        para(3), {"medicineId": f["loose"], "qty": 5}]})
    settle()
    call("B hold ben", "POST", hold, json={"patientId": ben, "items": [para(1)]})
    settle()
    call("B hold cara", "POST", hold, json={"patientId": cara, "items": [para(1)]})
    settle()
    call("B hold bad", "POST", hold, json={"items": []})
    call("B dispense rest", "POST", f"/prescriptions/{a1}/dispense", json={"items": [
        para(3), {"medicineId": f["syrup"], "qty": 1}]})
    call("B dispense nothing pending", "POST", f"/prescriptions/{a1}/dispense",
         json={"items": [para(1)]})
    call("B dispense unknown", "POST", f"/prescriptions/{uuid.uuid4()}/dispense",
         json={"items": [para(1)]})
    call("B dispense foreign", "POST", f"/prescriptions/{a2}/dispense", who=foreign,
         json={"items": [para(1)]})
    for step, statement in (("B log", LOG), ("B comms", COMMS), ("B trail", TRAIL),
                            ("B notices", NOTICES), ("B appointments", APPOINTMENTS),
                            ("B reservations", RESERVATIONS)):
        query(engine, call, step, statement)

    # -- the recall notice -------------------------------------------------------------------------
    notify = "/recall/notify"
    call("recall empty", "POST", notify, json={})
    call("recall bad", "POST", notify, json={"batchNo": 1, "batchId": "x", "zz": 1})
    call("recall unknown", "POST", notify, json={"batchNo": "nope"})
    call("recall nobody", "POST", notify, who="nobody", json={"batchNo": "B1"})
    call("recall foreign", "POST", notify, who=foreign, json={"batchNo": "B1"})
    call("recall untouched batch", "POST", notify, json={"batchNo": "L1"})
    call("recall", "POST", notify, json={"batchNo": "B1"})
    call("recall again", "POST", notify, json={"batchId": f["batches"]["B1"]})
    call("recall second batch", "POST", notify, json={"batchNo": "B2"})
    execute(engine, 'UPDATE patients SET "preferredLanguage" = \'en\' WHERE id = :p', p=asha)
    call("recall english", "POST", notify, json={"batchNo": "B2"})
    execute(engine, 'UPDATE notification_settings SET "channelEnabled" = \'{}\''
                    ' WHERE "tenantId" = :t', t=tenant)
    call("recall channels off", "POST", notify, json={"batchNo": "B1"})
    # the call list is not configured: nothing is pushed anywhere
    execute(engine, 'INSERT INTO telecrm_integration_settings ("tenantId", enabled, "dataScopes",'
                    ' "enterpriseId", "asyncAccessToken", "leadIdentifierApiName") VALUES (:t,'
                    " true, CAST(:s AS jsonb), '', '', 'phone')", t=tenant,
            s=json.dumps({"pharmacyFollowUps": True}))
    call("recall call list unconfigured", "POST", notify, json={"batchNo": "B1"})
    call("hold call list unconfigured", "POST", hold, json={"patientId": cara, "items": [para(1)]})
    settle()

    # -- the doctor's notice, switched off ---------------------------------------------------------
    execute(engine, 'UPDATE notification_settings SET "channelEnabled" = CAST(:c AS jsonb)'
                    ' WHERE "tenantId" = :t', t=tenant, c=json.dumps({"email": True}))
    call("C dispense with the notice off", "POST", f"/prescriptions/{a2}/dispense",
         json={"items": [para(2)]})
    for step, statement in (("C log", LOG), ("C comms", COMMS), ("C trail", TRAIL),
                            ("C notices", NOTICES), ("C telecrm", TELECRM),
                            ("C reservations", RESERVATIONS)):
        query(engine, call, step, statement)
    return _plain(finish(call, engine))


def _plain(log: str) -> str:
    """The text of a refused connection depends on the operating system and the library."""
    log = re.sub(r"connect ECONNREFUSED 127\.0\.0\.1:1|\[WinError 10061\][^\"]*|"
                 r"\[Errno 111\][^\"]*", "<refused>", log)
    return re.sub(r"INV/(20)?26-(20)?27/", "INV/", log)


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("A sale asha", "B sale on prescription", "B hold asha", "B dispense rest",
                 "recall"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["B log"][1], "no message was attempted"
    assert ours["B notices"][1], "the doctor was not told"


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=120) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]


def test_call_list_push(app, monkeypatch):
    """escalateToCallList hands the follow-up to TeleCRM: checked here against a stub, because
    pointing the live NestJS at the real service is not allowed."""
    from app.core import pharmacy_notices as notices
    from app.modules.settings.service import telecrm
    pushed = []
    monkeypatch.setattr(telecrm, "_push", lambda row, fields: pushed.append(fields) or ("queued", None))
    engine = app.state.engine
    clinic = support.clinic(engine)
    tenant = clinic["tenant"]
    execute(engine, 'INSERT INTO telecrm_integration_settings ("tenantId", enabled, "dataScopes",'
                    ' "enterpriseId", "asyncAccessToken", "leadIdentifierApiName",'
                    ' "sourceFieldApiName", "sourceFieldValue") VALUES (:t, true,'
                    " CAST(:s AS jsonb), 'ent', 'tok', 'phone', 'contact_source', 'Klinivate')",
            t=tenant, s=json.dumps({"pharmacyFollowUps": True}))
    notices.escalate_to_call_list(engine, tenant, None, "+91 90000-00001", "Pharmacy batch recall",
                                  "Recall for X, batch B1. No message channel available.")
    notices.escalate_to_call_list(engine, tenant, "Asha", "  ", "Pharmacy batch recall", "n")
    assert pushed == [{"phone": "919000000001", "name": "Patient", "contact_source": "Klinivate",
                       "source": "Klinivate", "category": "Pharmacy batch recall",
                       "notes": "Recall for X, batch B1. No message channel available."}]
