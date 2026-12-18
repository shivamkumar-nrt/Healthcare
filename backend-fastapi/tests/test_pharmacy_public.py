"""The refill link a patient taps, alone and against NestJS. Setup: see test_tax_rates.py."""

import hashlib
import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_appointments import patient
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both

BASE = "/api/v1/pharmacy/public/refill-confirm"


def run(client, engine):
    found = clinic(engine)
    t, director = found["tenant"], found["users"]["director"]
    with engine.begin() as c:
        asha = patient(c, found, "Asha Rao", phone="+91 98765-43210")
        nophone = patient(c, found, "No Phone")
    para = medicine(engine, t, "Para", "M1")
    department = insert(engine, "departments", tenantId=t, name="Skin", type="Clinical")

    def visit():
        with engine.begin() as c:
            return str(c.execute(text(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "branchId", "departmentId",'
                ' "appointmentDate", "startTime", "endTime", status) VALUES (:t, :p, :d, :b, :x,'
                " '2026-01-05', '10:00', '10:15', 'completed') RETURNING id"),
                {"t": t, "p": asha, "d": director, "b": found["branch"], "x": department}).scalar())

    def prescription(visit_id, quantity="10", refills=None):
        rx = insert(engine, "appointment_prescriptions", tenantId=t, appointmentId=visit_id,
                    patientId=asha, doctorId=director)
        insert(engine, "appointment_prescription_items", prescriptionId=rx, medication="Para",
               dosage="500mg", quantity=quantity, medicineId=para, sortOrder=0,
               **({"refills": refills} if refills is not None else {}))
        return rx

    tag = uuid.uuid4().hex

    def link(token, patient_id=asha, rx=None, visit_id=None, name=None, expires="2099-01-01"):
        return insert(engine, "pharmacy_refill_confirmations", tenantId=t, patientId=patient_id,
                      prescriptionId=rx, consultationId=visit_id, medicineName=name or token,
                      tokenHash=hashlib.sha256(f"{token}-{tag}".encode()).hexdigest(), expiresAt=expires)

    v1, v2, v3 = visit(), visit(), visit()
    rx1, rx2, rx3 = prescription(v1), prescription(v2), prescription(v3)
    insert(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=para, code="ST-1",
           createdBy=director, type="Dispensed", quantity=10, previousStock=20, newStock=10,
           referenceType="Prescription", referenceId=v3, transactionDate="2026-01-06 10:00:00")
    link("plain")
    link("eligible", rx=rx1, visit_id=v1)
    link("done", rx=rx3, visit_id=v3)
    link("expired", expires="2020-01-01")
    link("nophone", patient_id=nophone)
    link("joins", rx=rx2, visit_id=v2)
    insert(engine, "prescription_reorder_requests", tenantId=t, patientId=asha,
           prescriptionId=rx2, appointmentId=v2, status="Pending", requestedAt="2026-01-07 09:00:00")
    call = Recorder(client, BASE, found)
    call.names.update({asha: "<asha>", para: "<para>"})
    no_auth = {}

    def go(step, token, suffix="", **kwargs):
        token = token if token == "nothing" else f"{token}-{tag}"
        return call(step, "POST", f"/{token}{suffix}", who=no_auth, **kwargs)

    D = "/delivery"
    go("unknown", "nothing")
    go("expired", "expired")
    go("plain", "plain")
    go("plain again", "plain")
    go("plain delivery", "plain", D, json={"address": "Flat 4B, Green Park", "mobile": "9876543210"})
    go("review needed", "done")
    go("review needed again", "done")
    go("joins", "joins")
    go("eligible", "eligible")
    go("eligible again", "eligible")
    go("delivery empty", "eligible", D, json={})
    go("delivery types", "eligible", D, json={"address": 1, "mobile": 2, "zz": 1})
    go("delivery short", "eligible", D, json={"address": "short", "mobile": "12345"})
    go("delivery long", "eligible", D, json={"address": "x" * 501, "mobile": "9876543210"})
    go("delivery unknown", "nothing", D, json={"address": "Flat 4B, Green Park", "mobile": "9876543210"})
    go("delivery off", "eligible", D, json={"address": "Flat 4B, Green Park", "mobile": "9876543210"})
    with engine.begin() as c:
        c.execute(text('INSERT INTO pharmacy_pos_settings ("tenantId", "allowRefillHomeDelivery")'
                       ' VALUES (:t, true) ON CONFLICT DO NOTHING'), {"t": t})
        c.execute(text('UPDATE pharmacy_pos_settings SET "allowRefillHomeDelivery" = true'
                       ' WHERE "tenantId" = :t'), {"t": t})
    go("eligible after settings", "eligible")
    go("delivery wrong mobile", "eligible", D, json={"address": "Flat 4B, Green Park",
                                                     "mobile": "9123456780"})
    go("delivery ok", "eligible", D, json={"address": "  Flat 4B, Green Park  ",
                                           "mobile": "+919876543210"})
    go("delivery nophone", "nophone", D, json={"address": "Flat 4B, Green Park",
                                               "mobile": "9876543210"})
    go("delivery plain", "joins", D, json={"address": "Flat 4B, Green Park", "mobile": "98765 43210"})
    with engine.connect() as cn:
        for step, sql in (
            ("links", 'SELECT "medicineName", "confirmedAt" IS NOT NULL, "reorderRequestId" IS NOT NULL'
                      ' FROM pharmacy_refill_confirmations WHERE "tenantId" = :t'
                      ' ORDER BY "medicineName", "tokenHash"'),
            ("requests", 'SELECT status::text, note, "fulfilmentMode", "deliveryAddress",'
                         ' "deliveryPhone" FROM prescription_reorder_requests WHERE "tenantId" = :t'
                         ' ORDER BY note NULLS LAST, "deliveryPhone" NULLS LAST')):
            call.note(step, [list(r) for r in cn.execute(text(sql), {"t": t}).all()])
        call.note("notices", [list(r) for r in cn.execute(text(
            'SELECT title, message, "entityType" FROM notifications WHERE "tenantId" = :t'
            ' ORDER BY title, message'), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_refill_link(results):
    assert results["plain"][0] == 201, results["plain"]
    assert results["eligible"][1]["data"]["status"] == "confirmed", results["eligible"]
    assert results["review needed"][1]["data"]["status"] == "review_needed"
    assert results["delivery ok"][0] == 201, results["delivery ok"]
    assert results["delivery off"][0] == 400


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
