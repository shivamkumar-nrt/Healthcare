"""Courier master and shipments, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_pharmacy_operations import sale
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both

URL = "https://track.example.com/a?n={awb}"


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    otc = medicine(engine, t, "Vit", "M1", schedule="OTC")
    cold = medicine(engine, t, "Insulin", "M2", schedule="H", isRefrigerated=True)
    patient = insert(engine, "patients", fullName="Asha Rao",
                     phone="9876543210", email=f"p-{uuid.uuid4().hex[:8]}@example.test",
                     whatsappConsent=True)
    insert(engine, "patient_tenant_links", tenantId=t, patientId=patient)
    bills = []
    for n, (item, extra) in enumerate(((otc, {"patientId": patient}), (cold, {}), (otc, {}),
                                       (otc, {"branchId": found["branch"]}), (None, {}))):
        bill = sale(engine, found, f"POS-{n}", **extra)
        if item:
            insert(engine, "pharmacy_pos_sale_items", saleId=bill, medicineId=item,
                   medicineName="Item", qty=1, unitPrice=10, medicineCode="M")
        bills.append(bill)
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    C, S, D = "/couriers", "/shipments", "/deliveries"

    call("couriers empty", "GET", C)
    call("courier empty", "POST", C, json={})
    call("courier types", "POST", C, json={
        "name": " a ", "code": "-x", "trackingUrlTemplate": 1, "contactPhone": "x" * 21,
        "supportsCod": "yes", "active": 1, "notes": 2, "zz": 1})
    for label, url in (("no placeholder", "https://a.com"), ("extra", URL + "{x}{y}"),
                       ("not url", "abc {awb}"), ("http", "http://a.com/{awb}"),
                       ("user", "https://u:p@a.com/{awb}"), ("bare host", "https://local/{awb}"),
                       ("awb host", "https://{awb}.com/x"), ("blank", "  ")):
        call(f"courier url {label}", "POST", C,
             json={"name": "Del", "code": "DL", "trackingUrlTemplate": url})
    main = call("courier", "POST", C, json={
        "name": " Delhivery ", "code": "dl", "trackingUrlTemplate": URL, "notes": " n "})
    main = main["data"]["id"]
    call("courier duplicate", "POST", C,
         json={"name": "Other", "code": "DL", "trackingUrlTemplate": URL})
    spare = call("courier spare", "POST", C, json={
        "name": "Spare", "code": "sp", "trackingUrlTemplate": URL, "supportsCod": True,
        "active": False})["data"]["id"]
    call("courier update bad both", "PATCH", f"{C}/abc", json={"name": "a"})
    call("courier update missing", "PATCH", f"{C}/{missing}", json={})
    call("courier update same", "PATCH", f"{C}/{main}", json={"code": "dl"})
    call("courier update clash", "PATCH", f"{C}/{main}", json={"code": "sp"})
    call("courier update url", "PATCH", f"{C}/{main}", json={"trackingUrlTemplate": "x"})
    call("courier update", "PATCH", f"{C}/{main}",
         json={"name": " Delhivery X ", "contactPhone": " 123 ", "notes": None})
    call("couriers", "GET", C)
    call("couriers all", "GET", C + "?includeInactive=true&search=sp")
    call("couriers faults", "GET", C + "?zz=1&search=" + "a" * 121)

    ids = []
    for n, bill in enumerate(bills):
        ids.append(call(f"delivery {n}", "POST", D, json={
            "saleId": bill, "recipientName": f"R{n}", "address": "1 Road",
            "codAmount": 10 if n == 2 else 0})["data"]["id"])
    good, chilled, cod, main_branch, empty = ids
    ship = {"courierId": main, "awbNumber": " AB 123 "}
    call("ship empty", "POST", f"{D}/{good}/ship", json={})
    call("ship types", "POST", f"{D}/abc/ship", json={
        "courierId": 1, "awbNumber": 1, "expectedBy": "x", "packageWeightGrams": "0",
        "packageCount": "101", "shippingCharge": "-1"})
    call("ship bad awb", "POST", f"{D}/{good}/ship", json={**ship, "awbNumber": "a"})
    call("ship past", "POST", f"{D}/{good}/ship", json={**ship, "expectedBy": "2020-01-01"})
    call("ship missing", "POST", f"{D}/{missing}/ship", json=ship)
    call("ship no courier", "POST", f"{D}/{good}/ship", json={**ship, "courierId": missing})
    call("ship inactive", "POST", f"{D}/{good}/ship", json={**ship, "courierId": spare})
    call("ship cold", "POST", f"{D}/{chilled}/ship", json=ship)
    call("ship cod", "POST", f"{D}/{cod}/ship", json=ship)
    call("ship no lines", "POST", f"{D}/{empty}/ship", json=ship)
    call("ship clerk", "POST", f"{D}/{main_branch}/ship", json=ship, who="clerk")
    call("link not shipped", "GET", f"{D}/{good}/tracking-link")
    call("status not shipped", "PATCH", f"{D}/{good}/shipment-status",
         json={"status": "in_transit"})
    call("ship", "POST", f"{D}/{good}/ship", json={
        **ship, "expectedBy": "2099-10-24", "packageWeightGrams": "500", "packageCount": 2,
        "shippingCharge": "40.5"})
    call("ship again", "POST", f"{D}/{good}/ship", json=ship)
    call("ship duplicate awb", "POST", f"{D}/{main_branch}/ship", json=ship)
    call("rider move held", "PATCH", f"{D}/{good}/status", json={"status": "Delivered"})
    call("courier delete held", "DELETE", f"{C}/{main}")
    call("link", "GET", f"{D}/{good}/tracking-link")
    call("link bad id", "GET", f"{D}/abc/tracking-link")
    call("link missing", "GET", f"{D}/{missing}/tracking-link")
    move = f"{D}/{good}/shipment-status"
    call("status faults", "PATCH", f"{D}/abc/shipment-status",
         json={"status": "booked", "note": 1, "codCollected": "y"})
    call("status rto silent", "PATCH", move, json={"status": "rto"})
    call("status lost silent", "PATCH", move, json={"status": "lost", "note": " "})
    call("status transit", "PATCH", move, json={"status": "in_transit"})
    call("status transit again", "PATCH", move, json={"status": "in_transit"})
    call("status out", "PATCH", move, json={"status": "out_for_delivery"})
    call("shipments", "GET", S)
    call("status delivered", "PATCH", move, json={"status": "delivered", "codCollected": True})
    call("status done", "PATCH", move, json={"status": "rto", "note": "x"})
    call("ship second", "POST", f"{D}/{main_branch}/ship",
         json={**ship, "awbNumber": "CD456"})
    call("status rto", "PATCH", f"{D}/{main_branch}/shipment-status",
         json={"status": "rto", "note": " refused "})
    call("courier delete", "DELETE", f"{C}/{main}")
    call("courier delete again", "DELETE", f"{C}/{main}")
    call("link deleted courier", "GET", f"{D}/{good}/tracking-link")
    call("shipments all", "GET", S)
    call("shipments filtered", "GET",
         f"{S}?shipmentStatus=rto&courierId={main}&from=2020-01-01&to=2099-01-01&search=cd4"
         f"&branchId={found['branch']}")
    call("shipments active", "GET", S + "?active=1&overdue=x")
    call("shipments faults", "GET", S + "?shipmentStatus=x&courierId=1&from=q&zz=1")
    for step, method, path in (("couriers", "GET", C), ("courier", "POST", C),
                               ("shipments", "GET", S), ("ship", "POST", f"{D}/{cod}/ship")):
        call(f"no permission {step}", method, path, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign courier", "PATCH", f"{C}/{spare}", json={})
    stranger("foreign link", "GET", f"{D}/{good}/tracking-link")
    stranger("foreign ship", "POST", f"{D}/{cod}/ship", json=ship)
    call.raw += stranger.raw
    with engine.connect() as c:
        for step, sql in (
            ("messages", 'SELECT channel, status, reason, "recipientMasked", "templateKey" FROM'
                         ' pharmacy_message_log WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM'
                        ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", action')):
            call.note(step, [list(r) for r in c.execute(text(sql), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_shipping(results):
    for step in ("couriers", "shipments", "link"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("courier", "ship"):
        assert results[step][0] == 201, (step, results[step])
    assert results["status delivered"][0] == 200


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
