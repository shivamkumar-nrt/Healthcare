"""POST reservations and POST reservations/:id/collect, against the live NestJS."""

import json
import os
import uuid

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
    SALES,
    STOCK,
    TENDERS,
    VOUCHERS,
    bill,
    execute,
    finish,
    one,
    seed,
    support,
)
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
HOLDS = ('SELECT code, status, "totalAmount", "paymentStatus", "customerName", "customerMobile",'
         ' "saleId" IS NULL, "releaseReason", notes, "branchId" IS NULL FROM'
         ' pharmacy_stock_reservations WHERE "tenantId" = :t ORDER BY code')
HOLD_ITEMS = ('SELECT r.code, i."medicineName", i."batchNo", i.qty, i."unitPrice", i.amount FROM'
              ' pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r ON'
              ' r.id = i."reservationId" WHERE i."tenantId" = :t ORDER BY r.code, i."batchNo",'
              ' i."medicineName"')


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    execute(engine, 'UPDATE pharmacy_medicine_batches SET "sellingPrice" = 10 WHERE id = :b',
            b=f["batches"]["P1"])
    call("first sale", "POST", "/pos/checkouts", json=bill(f, items=[
        {"medicineId": f["para"], "qty": 1}]))
    post = "/reservations"
    para = {"medicineId": f["para"], "qty": 2}
    call("empty", "POST", post, json={})
    call("bad", "POST", post, json={"branchId": "x", "holdForHours": 721, "customerName": 4,
                                    "items": [{"qty": 0}], "notes": 5, "zz": 1})
    call("no items", "POST", post, json={"customerName": "Ravi", "items": []})
    call("anon", "POST", post, who={}, json={"customerName": "Ravi", "items": [para]})
    call("clerk", "POST", post, who="clerk", json={"customerName": "Ravi", "items": [para]})
    call("no name", "POST", post, json={"items": [para]})
    call("unknown patient", "POST", post, json={"patientId": str(uuid.uuid4()), "items": [para]})
    call("foreign medicine", "POST", post, who=foreign, json={"customerName": "R", "items": [para]})
    call("too many", "POST", post, json={"customerName": "Ravi", "items": [
        {"medicineId": f["para"], "qty": 9999}]})
    call("hold span", "POST", post, json={"customerName": " Ravi ", "customerMobile": "9876543210",
                                           "holdForHours": 5, "notes": " phone ",
                                           "items": [{"medicineId": f["para"], "qty": 7}]})
    call("hold patient", "POST", post, json={"patientId": f["patient"], "items": [
        {"medicineId": f["syrup"], "qty": 2}, {"medicineId": f["loose"], "qty": 10}]})
    call("hold paid", "POST", post, json={"customerName": "Maya", "branchId": clinic["branch"],
                                           "items": [{"medicineId": f["pack"], "qty": 5}]})
    call("hold plain", "POST", post, json={"customerName": "Sam", "items": [
        {"medicineId": f["pack"], "qty": 1}]})
    ids = one(engine, 'SELECT json_agg(id ORDER BY code) FROM pharmacy_stock_reservations'
                      ' WHERE "tenantId" = :t', t=tenant)
    call("list", "GET", post)
    call("mark paid", "POST", f"{post}/{ids[3]}/paid", json={"reference": "ref1"})

    collect = lambda i: f"{post}/{i}/collect"
    call("collect empty", "POST", collect(ids[1]), json={})
    call("collect bad", "POST", collect("x"), json={"paymentMethod": "Cheque", "paidAmount": -1,
                                                    "notes": 4, "zz": 1})
    call("collect bad id", "POST", collect("x"), json={"paymentMethod": "Cash"})
    call("collect anon", "POST", collect(ids[1]), who={}, json={"paymentMethod": "Cash"})
    call("collect unknown", "POST", collect(str(uuid.uuid4())), json={"paymentMethod": "Cash"})
    call("collect foreign", "POST", collect(ids[1]), who=foreign, json={"paymentMethod": "Cash"})
    call("collect clerk", "POST", collect(ids[3]), who="clerk", json={"paymentMethod": "Cash"})
    call("collect", "POST", collect(ids[1]), json={"paymentMethod": "Cash", "notes": "picked up"})
    call("collect again", "POST", collect(ids[1]), json={"paymentMethod": "Cash"})
    call("collect patient due", "POST", collect(ids[2]), json={"paymentMethod": "UPI",
                                                                "paidAmount": 20})
    call("collect paid", "POST", collect(ids[3]), json={"paymentMethod": "Cash"})
    call("release", "POST", f"{post}/{ids[4]}/release", json={"reason": "gone"})
    call("collect released", "POST", collect(ids[4]), json={"paymentMethod": "Cash"})
    call("list after", "GET", post)
    return finish(call, engine, ("holds", HOLDS), ("hold items", HOLD_ITEMS), ("sales", SALES),
                  ("stock", STOCK), ("batches", BATCHES), ("tenders", TENDERS),
                  ("vouchers", VOUCHERS), ("journal", JOURNAL))


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("hold span", "hold patient", "hold paid", "list", "mark paid", "collect",
                 "collect patient due", "collect paid", "release"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
