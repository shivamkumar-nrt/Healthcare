"""Held bills, quote, POS settings, branch access and refill decline, against the live NestJS."""

import base64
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


def sale(engine, clinic, number, **values):
    base = {"tenantId": clinic["tenant"], "code": f"SAL-{number}", "invoiceNumber": f"INV/{number}",
            "invoiceDate": "2026-06-10", "customerType": "walkin", "customerName": "Walk-in",
            "paymentMethod": "Cash", "createdBy": clinic["users"]["director"],
            "taxableValue": 100, "cgstAmount": 6, "sgstAmount": 6, "totalAmount": 112,
            "paidAmount": 112, "subtotal": 112, "gstAmount": 12, "itemCount": 2,
            "createdAt": f"2026-06-{10 + number:02d} 10:00:00"}
    return support.insert(engine, "pharmacy_pos_sales", **(base | values))


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    foreign = scenario.headers(other, "director")
    med = support.medicine(engine, tenant, "Para", "MED-1", hsnCode="3004", packSize="10s",
                           salesUnitLabel="tab")
    cost = support.medicine(engine, tenant, "Cough", "MED-2", purchasePrice=7)
    patient = support.insert(engine, "patients", fullName="Asha Rao",
                             patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=patient, tenantId=tenant)
    profile = support.insert(engine, "pharmacy_gst_profiles", tenantId=tenant,
                             legalName="Acme", gstin="29ABCDE1234F1Z5", stateCode="29",
                             addressLine="1 Road", city="Bengaluru", drugLicense20="DL-20",
                             drugLicense21B=" DL-21B ")
    batch = support.insert(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=med,
                           batchNo="B1", expiryDate="2030-01-01", stockQty=5, mrp=22)
    s1 = sale(engine, clinic, 1, branchId=clinic["branch"], gstProfileId=profile,
              supplierGstin="29ABCDE1234F1Z5", supplierStateCode="29", buyerGstin="29XYZ",
              notes=" remark ", deliveryCharge=59, deliveryGstPercent=18, deliveryGstAmount=9,
              cgstAmount=10.5, sgstAmount=10.5, doctorName="Dr A")
    s2 = sale(engine, clinic, 2, branchId=clinic["north"], patientId=patient,
              customerType="patient", customerName="Asha, \"R\"", paidAmount=50, dueAmount=62,
              paymentStatus="Partial", paymentMethod="Card", prescriptionId=str(uuid.uuid4()),
              discountAmount=5, editCount=1, itemCount=3)
    s3 = sale(engine, clinic, 3, branchId=clinic["branch"], kind="Adjustment", totalAmount=20,
              paidAmount=0)
    for sid, n in ((s1, 1), (s2, 2)):
        support.insert(engine, "pharmacy_pos_sale_items", saleId=sid, medicineId=med,
                       medicineCode="MED-1", medicineName="Para", strength="500mg", qty=4,
                       unitPrice=10, gstPercent=12, subtotal=40, gstAmount=4.8, totalAmount=44.8,
                       taxableValue=40, cgstAmount=2.4, sgstAmount=2.4, batchId=batch,
                       batchNo="B1", expiryDate="2030-01-01", hsnCode="3004 ")
    support.insert(engine, "pharmacy_pos_sale_items", saleId=s1, medicineId=cost,
                   medicineCode="MED-2", medicineName="Cough", qty=2, unitPrice=30,
                   gstPercent=0, subtotal=60, totalAmount=60, taxableValue=60)
    for sid, method, amount, kind in ((s1, "Cash", 112, "Sale"), (s2, "Card", 30, "Sale"),
                                       (s2, "UPI", 20, "Collection"), (s2, "Cash", 5, "Refund")):
        support.insert(engine, "pharmacy_pos_sale_payments", tenantId=tenant, saleId=sid,
                       method=method, amount=amount, entryType=kind,
                       createdByUserId=clinic["users"]["director"])
    note = support.insert(engine, "pharmacy_credit_notes", tenantId=tenant, noteNumber="CN/1",
                          financialYear="2026-27", noteDate="2026-06-12", saleId=s2,
                          customerName="x", originalInvoiceNumber="INV/2", taxableValue=20,
                          totalAmount=22, refundedAmount=22, branchId=clinic["north"],
                          createdByUserId=clinic["users"]["director"])
    support.insert(engine, "pharmacy_credit_note_items", tenantId=tenant, creditNoteId=note,
                   saleItemId=support_first_item(engine, s2), medicineId=med, medicineName="Para",
                   qty=1, unitPrice=10, taxableValue=10, totalAmount=11)

    base = "/pos/sales"
    call("list", "GET", base)
    call("list clerk", "GET", base, who="clerk")
    call("list anon", "GET", base, who={})
    call("list foreign", "GET", base, who=foreign)
    call("list bad", "GET", f"{base}?limit=0&customerType=x&kind=y&paymentStatus=z&branchId=q&zz=1")
    call("list filters", "GET", f"{base}?dateFrom=2026-06-11&dateTo=2026-06-13&search=ASHA"
                                 "&customerType=patient&paymentMethod=Card&kind=Sale"
                                 "&linkedPrescription=true&paymentStatus=Partial&dueOnly=true"
                                 f"&patientId={patient}&limit=5")
    call("list unlinked", "GET", f"{base}?linkedPrescription=false&dueOnly=false")
    call("list branch", "GET", f"{base}?branchId={clinic['north']}")
    call("dashboard", "GET", f"{base}/dashboard")
    call("dashboard range", "GET", f"{base}/dashboard?dateFrom=2026-06-12&dateTo=2026-06-12")
    call("dashboard bad", "GET", f"{base}/dashboard?dateFrom=x&zz=1")
    call("dashboard clerk", "GET", f"{base}/dashboard", who="clerk")
    call("export", "GET", f"{base}/export")
    call("export filtered", "GET", f"{base}/export?search=asha&limit=1")
    call("export bad", "GET", f"{base}/export?limit=900")
    call("get", "GET", f"{base}/{s1}")
    call("get patient", "GET", f"{base}/{s2}")
    call("get adjustment", "GET", f"{base}/{s3}")
    call("get bad", "GET", f"{base}/x")
    call("get unknown", "GET", f"{base}/{uuid.uuid4()}")
    call("get foreign", "GET", f"{base}/{s1}", who=foreign)
    call("get clerk other branch", "GET", f"{base}/{s1}", who="clerk")
    call("invoice", "GET", f"{base}/{s1}/invoice")
    call("invoice patient", "GET", f"{base}/{s2}/invoice")
    call("invoice bad", "GET", f"{base}/x/invoice")
    call("invoice unknown", "GET", f"{base}/{uuid.uuid4()}/invoice")
    call("invoice foreign", "GET", f"{base}/{s1}/invoice", who=foreign)
    call("invoice clerk other branch", "GET", f"{base}/{s1}/invoice", who="clerk")
    for index, (step, status, body) in enumerate(call.raw):
        if step.startswith("export") and status == 200:
            csv = base64.b64decode(body["data"]["base64"]).decode()
            body["data"]["base64"] = re.sub(r"[0-9a-f]{8}-[0-9a-f-]{27}", "<id>", csv)
    return re.sub(r"P-[0-9a-f]{10}", "P-x", json.dumps(call.log))


def support_first_item(engine, sale_id):
    with engine.connect() as c:
        return str(c.execute(text('SELECT id FROM pharmacy_pos_sale_items WHERE "saleId" = :s'
                                  ' ORDER BY "createdAt", id LIMIT 1'), {"s": sale_id}).scalar())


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
    for step in ("list", "list filters", "dashboard", "export", "get", "get patient", "invoice"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
