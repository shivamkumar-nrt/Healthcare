"""PATCH pos/settings and POST pos/sales/:id/adjust, against the live NestJS."""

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
    WALLET,
    bill,
    finish,
    sale_id,
    seed,
    support,
)
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
SETTINGS = ('SELECT "receiptFormat", "invoiceTemplate", "showHsnSummary", "quantityDisplay",'
            ' "invoicePrefix", "taxLabel", "defaultTaxPercent", "defaultPaymentMethod",'
            ' "holdBillExpiryMinutes", "salesReturnWindowDays", "loyaltyEnabled",'
            ' "loyaltyRupeesPerPoint", "allowWalkInDueBilling", "alertSettings"'
            ' FROM pharmacy_pos_settings WHERE "tenantId" = :t')


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    s1 = sale_id(call("sale 1", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 2}])))
    s2 = sale_id(call("sale 2", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 3}, {"medicineId": f["syrup"], "qty": 1}])))
    s3 = sale_id(call("sale 3", "POST", "/pos/checkouts", json=bill(
        f, customerType="patient", patientId=f["patient"], paymentMethod="UPI",
        items=[{"medicineId": f["para"], "qty": 4}])))
    s4 = sale_id(call("sale 4", "POST", "/pos/checkouts", json=bill(
        f, branchId=clinic["branch"], items=[{"medicineId": f["para"], "qty": 1}])))

    patch = "/pos/settings"
    call("settings get", "GET", patch)
    call("empty", "PATCH", patch, json={})
    call("bad", "PATCH", patch, json={
        "receiptFormat": "A3", "invoiceTemplate": 1, "showHsnSummary": "maybe",
        "quantityDisplay": "x", "grnPrefix": "y" * 21, "grnStartNumber": 0,
        "defaultTaxPercent": 101, "defaultPaymentMethod": "Cheque", "holdBillExpiryMinutes": 2000,
        "salesReturnWindowDays": 400, "loyaltyRupeesPerPoint": 0, "loyaltyPointValue": -1,
        "defaultWarehouseId": "x", "warehouseMode": "z",
        "alertSettings": {"customerDues": {"minAgeDays": 400}, "supplierDues": {"dueWithinDays": 91},
                          "transitOverdue": {"olderThanDays": 0}, "nearExpiry": {"enabled": 1}},
        "zz": 1})
    call("anon", "PATCH", patch, json={"taxLabel": "GST"}, who={})
    call("clerk", "PATCH", patch, who="clerk", json={"taxLabel": "GST"})
    call("foreign", "PATCH", patch, who=foreign, json={"taxLabel": "VAT"})
    call("update", "PATCH", patch, json={
        "receiptFormat": "A5", "invoiceTemplate": "modern", "showHsnSummary": True,
        "quantityDisplay": "pack", "invoicePrefix": "INVX", "taxLabel": "GST",
        "defaultTaxPercent": "12", "defaultPaymentMethod": "UPI", "holdBillExpiryMinutes": "30",
        "salesReturnWindowDays": 20, "loyaltyEnabled": "true", "loyaltyRupeesPerPoint": 5,
        "allowWalkInDueBilling": "false"})
    call("alerts", "PATCH", patch, json={"alertSettings": {
        "customerDues": {"minOutstanding": 100.5, "minAgeDays": 3, "enabled": False},
        "supplierDues": {"dueWithinDays": 7}, "nearExpiry": {"enabled": False}}})
    call("same", "PATCH", patch, json={"taxLabel": "GST"})
    call("settings after", "GET", patch)

    adj = lambda s: f"/pos/sales/{s}/adjust"
    call("adjust empty", "POST", adj(s1), json={})
    call("adjust bad", "POST", adj("x"), json={"customerType": "x", "items": [], "reason": 4,
                                               "payments": [{}], "zz": 1})
    call("adjust bad id", "POST", adj("x"), json={"customerType": "walkin", "items": [
        {"medicineId": f["para"], "qty": 1}]})
    call("adjust anon", "POST", adj(s1), who={}, json={})
    call("adjust unknown", "POST", adj(str(uuid.uuid4())), json={
        "customerType": "walkin", "items": [{"medicineId": f["para"], "qty": 1}]})
    call("adjust foreign", "POST", adj(s1), who=foreign, json={
        "customerType": "walkin", "items": [{"medicineId": f["para"], "qty": 1}]})
    call("adjust clerk", "POST", adj(s4), who="clerk", json={
        "customerType": "walkin", "items": [{"medicineId": f["para"], "qty": 1}]})
    call("adjust same", "POST", adj(s1), json={
        "customerType": "walkin", "reason": "no change",
        "items": [{"medicineId": f["para"], "qty": 2}]})
    call("adjust less", "POST", adj(s1), json={
        "customerType": "walkin", "reason": "fewer", "refundMethod": "Cash",
        "items": [{"medicineId": f["para"], "qty": 1}]})
    call("adjust more", "POST", adj(s1), json={
        "customerType": "walkin", "reason": "more", "collectMethod": "Cash", "expectedEditCount": 2,
        "items": [{"medicineId": f["para"], "qty": 4}]})
    call("adjust stale", "POST", adj(s1), json={
        "customerType": "walkin", "reason": "stale", "expectedEditCount": 0,
        "items": [{"medicineId": f["para"], "qty": 4}]})
    call("adjust swap", "POST", adj(s2), json={
        "customerType": "walkin", "reason": "swap", "customerMobile": "9876543210",
        "items": [{"medicineId": f["syrup"], "qty": 2}, {"medicineId": f["loose"], "qty": 10}]})
    call("adjust discount", "POST", adj(s3), json={
        "customerType": "patient", "patientId": f["patient"], "reason": "discount",
        "discountPercent": 5, "deliveryCharge": 10, "paymentMethod": "UPI",
        "items": [{"medicineId": f["para"], "qty": 4}]})
    call("adjust split", "POST", adj(s3), json={
        "customerType": "patient", "patientId": f["patient"], "reason": "split",
        "payments": [{"method": "Cash", "amount": 5}, {"method": "UPI", "amount": 5}],
        "items": [{"medicineId": f["para"], "qty": 3}]})
    call("adjust too much", "POST", adj(s2), json={
        "customerType": "walkin", "reason": "x", "items": [{"medicineId": f["para"], "qty": 9999}]})
    call("sale", "GET", f"/pos/sales/{s1}")
    return finish(call, engine, ("settings", SETTINGS), ("sales", SALES), ("stock", STOCK),
                  ("batches", BATCHES), ("wallet", WALLET), ("tenders", TENDERS),
                  ("vouchers", VOUCHERS), ("journal", JOURNAL))


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("update", "alerts", "adjust less", "adjust more", "adjust swap"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
