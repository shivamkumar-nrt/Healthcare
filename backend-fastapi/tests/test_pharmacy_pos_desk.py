"""Held bills, quote, POS settings, branch access and refill decline, against the live NestJS."""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.main import create_app
from tests import pharmacy_support as support
from tests import scenario
from tests.harness import differences

BASE = "/api/v1/pharmacy"
JOURNAL = ('SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
           ' WHERE "tenantId" = :t ORDER BY "createdAt", id')


def query(engine, call, step, statement):
    with engine.connect() as c:
        rows = c.execute(text(statement), {"t": call.clinic["tenant"]}).all()
    call.note(step, [[v if isinstance(v, (dict, type(None), bool, int)) else str(v) for v in r]
                     for r in rows])


def execute(engine, statement, **params):
    with engine.begin() as c:
        c.execute(text(statement), params)


def seed(engine, clinic):
    tenant = clinic["tenant"]
    support.insert(engine, "pharmacy_gst_profiles", tenantId=tenant, legalName="Acme Pharmacy",
                   gstin="29ABCDE1234F1Z5", stateCode="29", deliveryChargeGstPercent=18)
    support.insert(engine, "pharmacy_tax_rates", tenantId=tenant, hsnCode="3004", ratePercent=12,
                   cessPercent=1, effectiveFrom="2020-01-01")
    support.insert(engine, "pharmacy_tax_rates", tenantId=tenant, hsnCode="3004", ratePercent=40,
                   effectiveFrom="2090-01-01")
    para = support.medicine(engine, tenant, "Para", "MED-1", hsnCode="3004", sellingPrice=19.37,
                            gstPercent=5, salesUnitLabel="tab", unitsPerPurchaseUnit=10)
    syrup = support.medicine(engine, tenant, "Syrup", "MED-2", gstPercent=18, sellingPrice=45.5,
                             mrp=50, packSize="100ml")
    incl = support.medicine(engine, tenant, "Cream", "MED-3", gstPercent=12, sellingPrice=99,
                            mrp=95, taxType="Inclusive")
    dead = support.medicine(engine, tenant, "Old", "MED-4", isActive=False)
    batch = support.insert(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=para,
                           batchNo="B1", expiryDate="2030-01-01", stockQty=50, mrp=18,
                           sellingPrice=17.5, purchasePrice=10)
    patient = support.insert(engine, "patients", fullName="Asha Rao",
                             patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=patient, tenantId=tenant)
    return para, syrup, incl, dead, batch, patient


def refills(engine, tenant, patient):
    ids = []
    with engine.begin() as c:
        c.execute(text("SET LOCAL session_replication_role = replica"))
        for status in ("Pending", "Dispensed"):
            ids.append(str(c.execute(text(
                'INSERT INTO prescription_reorder_requests ("tenantId", "patientId",'
                ' "prescriptionId", status) VALUES (:t, :p, gen_random_uuid(), :s) RETURNING id'),
                {"t": tenant, "p": patient, "s": status}).scalar_one()))
    return ids


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    para, syrup, incl, dead, batch, patient = seed(engine, clinic)
    foreign = scenario.headers(other, "director")

    # ---- settings and branch access
    call("settings", "GET", "/pos/settings")
    call("settings anon", "GET", "/pos/settings", who={})
    execute(engine, 'UPDATE pharmacy_pos_settings SET "alertSettings" = CAST(:a AS jsonb),'
                    ' "loyaltyEnabled" = true WHERE "tenantId" = :t',
            t=tenant, a=json.dumps({"customerDues": {"minOutstanding": "12.345", "minAgeDays": 900,
                                                     "enabled": "no"}, "stockWatch": 4}))
    call("settings alerts", "GET", "/pos/settings")
    call("access", "GET", "/branch-access")
    call("access clerk", "GET", "/branch-access", who="clerk")

    # ---- quote
    lines = [{"medicineId": para, "qty": "7"}, {"medicineId": syrup, "qty": 1,
                                                 "discountPercent": 10},
             {"medicineId": incl, "qty": 2}, {"medicineId": para, "qty": 3, "batchId": batch}]
    call("quote empty", "POST", "/pos/quote", json={})
    call("quote bad", "POST", "/pos/quote", json={
        "items": [{"medicineId": "x", "qty": 0, "discountPercent": 200, "batchId": 1, "zz": 1}],
        "discountPercent": 1.234, "deliveryCharge": -1, "buyerGstin": 3, "branchId": "x"})
    call("quote no items", "POST", "/pos/quote", json={"items": []})
    call("quote", "POST", "/pos/quote", json={"items": lines})
    call("quote inter", "POST", "/pos/quote", json={
        "items": lines, "discountPercent": 7.5, "deliveryCharge": 49,
        "buyerGstin": "07ABCDE1234F1Z5", "branchId": clinic["branch"]})
    call("quote inactive", "POST", "/pos/quote", json={"items": [{"medicineId": dead, "qty": 1}]})
    call("quote foreign", "POST", "/pos/quote", json={"items": lines}, who=foreign)
    call("quote clerk branch", "POST", "/pos/quote", who="clerk",
         json={"items": lines, "branchId": clinic["north"]})

    # ---- held bills
    held = {"customerType": "walkin", "paymentMethod": "Cash", "items": lines,
            "customerMobile": " 9999999999 ", "notes": " keep ", "discountPercent": 5}
    call("held empty", "POST", "/pos/held-bills", json={})
    call("held bad", "POST", "/pos/held-bills", json={
        "customerType": "x", "paymentMethod": "y", "items": [{"qty": 1.5}], "payments": [{}],
        "discountPercent": 101, "paidAmount": -1, "notes": 4, "zz": 1})
    call("held no items", "POST", "/pos/held-bills", json={**held, "items": []})
    first = call("held", "POST", "/pos/held-bills", json=held)["data"]["id"]
    second = call("held patient", "POST", "/pos/held-bills", json={
        "customerType": "patient", "patientId": patient, "paymentMethod": "UPI",
        "items": lines[:1], "paidAmount": 10, "branchId": clinic["north"]})["data"]["id"]
    call("held overpaid", "POST", "/pos/held-bills", json={**held, "paidAmount": 100000})
    call("held stranger", "POST", "/pos/held-bills", json={
        **held, "customerType": "patient", "patientId": str(uuid.uuid4())})
    call("held clerk branch", "POST", "/pos/held-bills", who="clerk",
         json={**held, "branchId": clinic["branch"]})
    call("held foreign", "POST", "/pos/held-bills", json=held, who=foreign)
    call("list", "GET", "/pos/held-bills")
    call("list north", "GET", f"/pos/held-bills?branchId={clinic['north']}")
    call("list clerk", "GET", "/pos/held-bills", who="clerk")
    call("list bad", "GET", "/pos/held-bills?branchId=x&zz=1")
    call("list foreign", "GET", "/pos/held-bills", who=foreign)
    call("resume bad", "POST", "/pos/held-bills/x/resume")
    call("resume foreign", "POST", f"/pos/held-bills/{first}/resume", who=foreign)
    call("resume", "POST", f"/pos/held-bills/{first}/resume")
    call("resume again", "POST", f"/pos/held-bills/{first}/resume")
    call("discard bad", "DELETE", "/pos/held-bills/x")
    call("discard resumed", "DELETE", f"/pos/held-bills/{first}")
    call("discard", "DELETE", f"/pos/held-bills/{second}")
    call("list after", "GET", "/pos/held-bills")

    # ---- refill decline
    pending, done = refills(engine, tenant, patient)
    base = "/prescriptions/reorder-requests"
    call("decline bad both", "POST", f"{base}/x/decline", json={"reason": 1, "zz": 1})
    call("decline bad id", "POST", f"{base}/x/decline", json={})
    call("decline unknown", "POST", f"{base}/{uuid.uuid4()}/decline", json={})
    call("decline foreign", "POST", f"{base}/{pending}/decline", json={}, who=foreign)
    call("decline done", "POST", f"{base}/{done}/decline", json={})
    call("decline", "POST", f"{base}/{pending}/decline", json={"reason": " no repeat "})
    call("decline again", "POST", f"{base}/{pending}/decline", json={})
    query(engine, call, "communications",
          'SELECT channel::text, direction::text, purpose::text, "deliveryStatus"::text, title,'
          ' body, "templateKey", "staffName", "complicationFlagged" FROM patient_communications'
          ' WHERE "tenantId" = :t')
    query(engine, call, "refills", 'SELECT status, "handledAt" IS NULL FROM'
                                   ' prescription_reorder_requests WHERE "tenantId" = :t'
                                   ' ORDER BY status')

    # ---- a branch the hospital's pharmacy does not run
    execute(engine, 'UPDATE branches SET "pharmacyMode" = \'off\' WHERE id = :i',
            i=clinic["north"])
    call("access closed", "GET", "/branch-access")
    call("quote closed", "POST", "/pos/quote", json={"items": lines, "branchId": clinic["north"]})
    call("held closed", "POST", "/pos/held-bills", json={**held, "branchId": clinic["north"]})

    # ---- no billing identity
    execute(engine, 'UPDATE pharmacy_gst_profiles SET gstin = NULL WHERE "tenantId" = :t',
            t=tenant)
    call("quote no gstin", "POST", "/pos/quote", json={"items": lines})
    execute(engine, 'DELETE FROM pharmacy_gst_profiles WHERE "tenantId" = :t', t=tenant)
    call("quote no profile", "POST", "/pos/quote", json={"items": lines})

    query(engine, call, "journal", JOURNAL)
    return re.sub(r"P-[0-9a-f]{10}", "P-x", json.dumps(call.log))


def steps(log):
    return {step: (status, body) for step, status, body in json.loads(log)}


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("settings", "access", "quote", "quote inter", "held", "held patient", "list",
                 "resume", "discard", "decline", "access closed"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
