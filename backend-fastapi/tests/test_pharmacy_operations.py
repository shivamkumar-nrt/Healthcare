"""Replacements, deliveries and rate rules, alone and against NestJS. Setup: test_tax_rates.py."""

import uuid

import pytest

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def sale(engine, found, code, **values):
    base = {"tenantId": found["tenant"], "code": code, "customerType": "walkin",
            "customerName": "Ann", "subtotal": 100, "gstAmount": 0, "discountAmount": 0,
            "totalAmount": 100, "paymentMethod": "Cash", "createdBy": found["users"]["director"]}
    return insert(engine, "pharmacy_pos_sales", **(base | values))


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    para = medicine(engine, t, "Para", "M1", unitsPerPurchaseUnit=10, manufacturer="Acme")
    amox = medicine(engine, t, "Amox", "M2")
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, name="Acme", code="S1",
                      contactPerson="A", phone="9876543210", email="a@example.test", address="x")
    bill = sale(engine, found, "POS-1", branchId=found["branch"])
    other_bill = sale(engine, found, "POS-2")
    insert(engine, "pharmacy_pos_sale_items", saleId=bill, medicineId=para,
           medicineName="Para", qty=2, unitPrice=10, medicineCode="M1")
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    R, D, Q = "/replacements", "/deliveries", "/rate-rules"

    call("replacements empty", "GET", R)
    call("replacement empty", "POST", R, json={})
    call("replacement types", "POST", R, json={
        "direction": "x", "replacementDate": "q", "medicineId": "a", "quantity": "0.5",
        "reason": "y", "batchNo": 1, "supplierId": "1", "zz": 1})
    good = {"direction": "Issue", "replacementDate": "2027-01-05", "medicineId": para,
            "quantity": "3", "reason": "Damaged"}
    call("replacement nobody", "POST", R, json=good)
    call("replacement foreign medicine", "POST", R,
         json={**good, "medicineId": missing, "counterpartyName": "x"})
    one = call("replacement", "POST", R, json={
        **good, "supplierId": supplier, "replacementMedicineId": amox, "notes": "n",
        "counterpartyName": " Bob "})["data"]["id"]
    two = call("replacement two", "POST", R,
               json={**good, "replacementDate": "2027-01-04", "counterpartyName": "C"})["data"]["id"]
    call("replacements", "GET", R + "?direction=Issue&from=2027-01-01&to=2027-02-01&search=para")
    call("replacements faults", "GET", R + "?direction=q&status=q&from=x&zz=1")
    call("replacement get", "GET", f"{R}/{one}")
    call("replacement get clerk", "GET", f"{R}/{one}", who="clerk")
    call("replacement bad id", "GET", f"{R}/abc")
    call("replacement missing", "GET", f"{R}/{missing}")
    call("complete bad both", "POST", f"{R}/abc/complete", json={"notes": 1})
    call("complete missing", "POST", f"{R}/{missing}/complete", json={})
    call("complete", "POST", f"{R}/{one}/complete", json={"replacementBatchNo": "B2"})
    call("complete again", "POST", f"{R}/{one}/complete", json={})
    call("cancel completed", "POST", f"{R}/{one}/cancel", json={"reason": "x"})
    call("cancel empty", "POST", f"{R}/{two}/cancel", json={})
    call("cancel blank", "POST", f"{R}/{two}/cancel", json={"reason": "  "})
    call("cancel", "POST", f"{R}/{two}/cancel", json={"reason": " wrong "})

    call("deliveries empty", "GET", D)
    call("delivery empty", "POST", D, json={})
    call("delivery types", "POST", D, json={
        "saleId": "a", "recipientName": 1, "address": 2, "deliveryCharge": "-1",
        "codAmount": "x", "scheduledFor": "q"})
    base = {"saleId": bill, "recipientName": " Ann ", "address": " 1 Road ", "codAmount": "55.5",
            "scheduledFor": "2027-01-10", "recipientPhone": "999"}
    call("delivery foreign sale", "POST", D, json={**base, "saleId": missing})
    call("delivery clerk", "POST", D, json=base, who="clerk")
    first = call("delivery", "POST", D, json=base)["data"]["id"]
    call("delivery twice", "POST", D, json=base)
    second = call("delivery two", "POST", D, json={
        "saleId": other_bill, "recipientName": "Bo", "address": "2 Road"})["data"]["id"]
    call("deliveries", "GET", D)
    call("deliveries filtered", "GET",
         f"{D}?status=Pending&search=para&from=2027-01-01&to=2027-02-01&branchId={found['branch']}")
    call("deliveries clerk", "GET", D, who="clerk")
    call("deliveries faults", "GET", D + "?status=x&branchId=1&from=q")
    move = f"{D}/{first}/status"
    call("move bad both", "PATCH", f"{D}/abc/status", json={"status": "x", "codCollected": "y"})
    call("move missing", "PATCH", f"{D}/{missing}/status", json={"status": "Dispatched"})
    call("move delivered early", "PATCH", move, json={"status": "Delivered"})
    call("move failed silent", "PATCH", move, json={"status": "Failed"})
    call("move clerk", "PATCH", move, json={"status": "Dispatched"}, who="clerk")
    call("move dispatch", "PATCH", move,
         json={"status": "Dispatched", "assignedTo": "Raj", "trackingRef": "T1"})
    call("deliveries cod", "GET", D)
    call("move failed", "PATCH", move, json={"status": "Failed", "failureReason": " shut "})
    call("move again", "PATCH", move, json={"status": "Dispatched"})
    call("move delivered", "PATCH", move, json={"status": "Delivered"})
    call("move done", "PATCH", move, json={"status": "Cancelled"})
    call("move cancel two", "PATCH", f"{D}/{second}/status", json={"status": "Cancelled"})

    call("rules empty", "GET", Q)
    call("rule empty", "POST", Q, json={})
    call("rule types", "POST", Q, json={
        "ruleType": "x", "name": 1, "buyQty": "0", "freeQty": "1.5", "discountPercent": "-1",
        "rateBasis": "z", "validFrom": "a", "validTo": "b", "isActive": "no"})
    window = {"validFrom": "2027-01-01", "validTo": "2027-12-31"}
    call("rule backwards", "POST", Q, json={"ruleType": "Scheme", "name": "s",
                                            "validFrom": "2027-02-01", "validTo": "2027-01-01"})
    for label, extra in (("scheme no qty", {"ruleType": "Scheme"}),
                         ("party no basis", {"ruleType": "PartyRate"}),
                         ("party no percent", {"ruleType": "PartyRate", "rateBasis": "Percent"}),
                         ("party no rate", {"ruleType": "PartyRate", "rateBasis": "FixedRate"})):
        call(f"rule {label}", "POST", Q, json={"name": "r", **window, **extra})
    scheme = call("rule scheme", "POST", Q, json={
        "ruleType": "Scheme", "name": "ten one", "medicineId": para, "supplierId": supplier,
        "buyQty": "10", "freeQty": 1, **window})["data"]["id"]
    call("rule party", "POST", Q, json={
        "ruleType": "PartyRate", "name": "off", "manufacturer": "acme ", "rateBasis": "Percent",
        "discountPercent": "12.5", "supplierId": supplier, "notes": "n", **window})
    call("rule inactive", "POST", Q, json={
        "ruleType": "PartyRate", "name": "fixed", "rateBasis": "FixedRate", "fixedRate": 5,
        "isActive": False, **window})
    call("rules", "GET", Q)
    call("rules filtered", "GET",
         Q + "?ruleType=Scheme&activeOn=2027-06-01&search=para&includeInactive=false")
    call("rules faults", "GET", Q + "?ruleType=x&activeOn=y&zz=1")
    call("preview", "GET", f"{Q}/preview?medicineId={para}&quantity=25&on=2027-03-01"
                           f"&supplierId={supplier}")
    call("preview plain", "GET", f"{Q}/preview?medicineId={amox}&quantity=1")
    call("preview faults", "GET", f"{Q}/preview?medicineId=a&quantity=0")
    call("preview foreign", "GET", f"{Q}/preview?medicineId={missing}&quantity=1")
    call("terms", "GET", f"{Q}/purchase-terms?supplierId={supplier}"
                         f"&medicineIds={para},{amox}&on=2027-03-01")
    call("terms repeated", "GET", f"{Q}/purchase-terms?supplierId={supplier}&medicineIds={para}"
                                  f"&medicineIds={missing}")
    call("terms none", "GET", f"{Q}/purchase-terms?supplierId={supplier}&medicineIds={missing}")
    call("terms empty", "GET", f"{Q}/purchase-terms?supplierId=a&medicineIds=")
    call("terms missing", "GET", f"{Q}/purchase-terms")
    call("rule update bad both", "PATCH", f"{Q}/abc", json={})
    call("rule update missing", "PATCH", f"{Q}/{missing}",
         json={"ruleType": "Scheme", "name": "s", "buyQty": 1, "freeQty": 1, **window})
    call("rule update partial", "PATCH", f"{Q}/{scheme}",
         json={"ruleType": "Scheme", "name": "renamed", **window})
    call("rule update", "PATCH", f"{Q}/{scheme}", json={
        "ruleType": "Scheme", "name": "renamed", "buyQty": 5, "freeQty": 2, "notes": "z",
        **window})
    call("rules after", "GET", Q)
    call("rule delete bad", "DELETE", f"{Q}/abc")
    call("rule delete", "DELETE", f"{Q}/{scheme}")
    call("rule delete again", "DELETE", f"{Q}/{scheme}")

    for step, method, path in (("r", "GET", R), ("d", "GET", D), ("q", "POST", Q)):
        call(f"no permission {step}", method, path, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign replacement", "GET", f"{R}/{one}")
    stranger("foreign complete", "POST", f"{R}/{one}/complete", json={})
    stranger("foreign delivery", "PATCH", f"{D}/{first}/status", json={"status": "Dispatched"})
    stranger("foreign sale", "POST", D, json=base)
    stranger("foreign rule", "DELETE", f"{Q}/{scheme}")
    call.raw += stranger.raw
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_operations(results):
    for step in ("replacements", "replacement get", "deliveries", "rules", "preview", "terms"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("replacement", "complete", "cancel", "delivery", "rule scheme"):
        assert results[step][0] == 201, (step, results[step])


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
