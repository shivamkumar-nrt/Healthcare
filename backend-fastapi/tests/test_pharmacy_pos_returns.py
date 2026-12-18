"""Credit notes, the credit-note slip and cancelling a bill, against the live NestJS."""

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
    LOYALTY,
    NOTE_ITEMS,
    NOTES,
    REFUNDS,
    SALES,
    STOCK,
    TENDERS,
    VOUCHERS,
    WALLET,
    bill,
    execute,
    finish,
    one,
    sale_id,
    seed,
    support,
)

BASE = "/api/v1/pharmacy"


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    execute(engine, 'UPDATE pharmacy_pos_settings SET "allowWalkInDueBilling" = true,'
                    ' "loyaltyEnabled" = true, "loyaltyRupeesPerPoint" = 10 WHERE "tenantId" = :t',
            t=tenant)
    # the settings row appears with the first bill
    first = call("sale 1", "POST", "/pos/checkouts", json=bill(f, items=[
        {"medicineId": f["para"], "qty": 5}]))
    execute(engine, 'UPDATE pharmacy_pos_settings SET "allowWalkInDueBilling" = true,'
                    ' "loyaltyEnabled" = true, "loyaltyRupeesPerPoint" = 10 WHERE "tenantId" = :t',
            t=tenant)
    s1 = sale_id(first)
    s2 = sale_id(call("sale 2 due", "POST", "/pos/checkouts", json=bill(
        f, customerType="patient", patientId=f["patient"], paidAmount=10,
        items=[{"medicineId": f["para"], "qty": 5}, {"medicineId": f["syrup"], "qty": 2}])))
    s3 = sale_id(call("sale 3", "POST", "/pos/checkouts", json=bill(
        f, customerType="patient", patientId=f["patient"], paymentMethod="UPI",
        items=[{"medicineId": f["para"], "qty": 3}])))
    s4 = sale_id(call("sale 4 due", "POST", "/pos/checkouts", json=bill(
        f, paidAmount=20, customerMobile="9876543210", paymentMethod="Card",
        items=[{"medicineId": f["para"], "qty": 4}, {"medicineId": f["loose"], "qty": 20}])))
    s5 = sale_id(call("sale 5", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 2}])))
    s6 = sale_id(call("sale 6", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["syrup"], "qty": 1}])))
    s7 = sale_id(call("sale 7", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 2}])))
    s8 = sale_id(call("sale 8", "POST", "/pos/checkouts", json=bill(
        f, branchId=clinic["branch"], items=[{"medicineId": f["para"], "qty": 2}])))
    s9 = sale_id(call("sale 9 due", "POST", "/pos/checkouts", json=bill(
        f, customerType="patient", patientId=f["patient"], paidAmount=10,
        items=[{"medicineId": f["para"], "qty": 4}])))
    old = sale_id(call("sale old", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 1}])))
    execute(engine, 'UPDATE pharmacy_pos_sales SET "invoiceDate" = CAST(:d AS date)'
                    ' WHERE id = :i', d="2020-01-01", i=old)

    def lines(sale):
        return one(engine, 'SELECT json_agg(id ORDER BY "medicineName", qty) FROM'
                           ' pharmacy_pos_sale_items WHERE "saleId" = :s', s=sale)

    def item(sale, n=0):
        return lines(sale)[n]

    post = "/credit-notes"
    call("empty", "POST", post, json={})
    call("bad", "POST", post, json={"saleId": "x", "items": [{"qty": 0}, {}], "reason": 4,
                                    "refundMethod": "y" * 21, "remainderRefundMethod": "Online",
                                    "notes": 4, "zz": 1})
    call("no items", "POST", post, json={"saleId": s1, "items": []})
    call("anon", "POST", post, json={"saleId": s1, "items": []}, who={})
    call("unknown sale", "POST", post, json={"saleId": str(uuid.uuid4()), "items": [
        {"saleItemId": item(s1), "qty": 1}]})
    call("foreign", "POST", post, who=foreign, json={"saleId": s1, "items": [
        {"saleItemId": item(s1), "qty": 1}]})
    call("clerk", "POST", post, who="clerk", json={"saleId": s8, "items": [
        {"saleItemId": item(s8), "qty": 1}]})
    call("other line", "POST", post, json={"saleId": s1, "items": [
        {"saleItemId": item(s2), "qty": 1}]})
    call("too many", "POST", post, json={"saleId": s1, "items": [
        {"saleItemId": item(s1), "qty": 99}]})
    call("remainder alone", "POST", post, json={"saleId": s1, "remainderRefundMethod": "Cash",
                                                "items": [{"saleItemId": item(s1), "qty": 1}]})
    call("nothing due", "POST", post, json={"saleId": s1, "refundMethod": "Adjust against due",
                                            "items": [{"saleItemId": item(s1), "qty": 1}]})
    call("too old", "POST", post, json={"saleId": old, "refundMethod": "Cash",
                                        "items": [{"saleItemId": item(old), "qty": 1}]})
    call("cash", "POST", post, json={"saleId": s1, "refundMethod": "Cash", "reason": " wrong ",
                                     "notes": " n ", "items": [
        {"saleItemId": item(s1), "qty": 2}]})
    call("owed", "POST", post, json={"saleId": s1, "items": [{"saleItemId": item(s1), "qty": 1}]})
    call("damaged", "POST", post, json={"saleId": s1, "refundMethod": "UPI", "items": [
        {"saleItemId": item(s1), "qty": 1, "condition": "Damaged"}]})
    call("damaged again", "POST", post, json={"saleId": s1, "refundMethod": "UPI", "items": [
        {"saleItemId": item(s1), "qty": 1, "condition": "Expired"}]})
    call("walkin wallet", "POST", post, json={"saleId": s7, "refundMethod": "Wallet", "items": [
        {"saleItemId": item(s7), "qty": 1}]})
    call("patient wallet", "POST", post, json={"saleId": s3, "refundMethod": "Wallet", "items": [
        {"saleItemId": item(s3), "qty": 1}]})
    call("set off", "POST", post, json={"saleId": s2, "refundMethod": "Adjust against due",
                                        "items": [{"saleItemId": item(s2, 1), "qty": 1}]})
    call("set off remainder", "POST", post, json={
        "saleId": s2, "refundMethod": "Adjust against due", "remainderRefundMethod": "Cash",
        "items": [{"saleItemId": item(s2, 0), "qty": 5}, {"saleItemId": item(s2, 1), "qty": 1}]})
    call("set off walkin", "POST", post, json={
        "saleId": s4, "refundMethod": "Adjust against due", "remainderRefundMethod": "Card",
        "items": [{"saleItemId": item(s4, 0), "qty": 20}]})
    execute(engine, 'UPDATE pharmacy_gst_profiles SET "roundToRupee" = false WHERE'
                    ' "tenantId" = :t', t=tenant)
    call("no rounding", "POST", post, json={"saleId": s4, "refundMethod": "Cash", "items": [
        {"saleItemId": item(s4, 1), "qty": 1}]})
    execute(engine, 'UPDATE pharmacy_gst_profiles SET "roundToRupee" = true WHERE'
                    ' "tenantId" = :t', t=tenant)

    call("list", "GET", post)
    docs = [one(engine, 'SELECT id FROM pharmacy_credit_notes WHERE "tenantId" = :t ORDER BY'
                        ' "noteNumber" OFFSET :o LIMIT 1', t=tenant, o=n) for n in (0, 2, 4)]
    for n, note in enumerate(docs):
        call(f"document {n}", "GET", f"{post}/{note}/document")
    call("document bad id", "GET", f"{post}/x/document")
    call("document unknown", "GET", f"{post}/{uuid.uuid4()}/document")
    call("document foreign", "GET", f"{post}/{docs[0]}/document", who=foreign)
    call("document clerk", "GET", f"{post}/{docs[0]}/document", who="clerk")

    cancel = lambda sale: f"/pos/sales/{sale}/cancel"
    call("cancel empty", "POST", cancel(s5), json={})
    call("cancel bad", "POST", cancel("x"), json={"reason": "a", "refundMethod": "Cheque",
                                                  "conditions": [{}], "zz": 1})
    call("cancel bad id", "POST", cancel("x"), json={"reason": "wrong patient"})
    call("cancel unknown", "POST", cancel(str(uuid.uuid4())), json={"reason": "wrong patient"})
    call("cancel foreign", "POST", cancel(s5), who=foreign, json={"reason": "wrong patient"})
    call("cancel clerk", "POST", cancel(s8), who="clerk", json={"reason": "wrong patient"})
    call("cancel old", "POST", cancel(old), json={"reason": "too late"})
    call("cancel", "POST", cancel(s5), json={"reason": " wrong patient "})
    call("cancel again", "POST", cancel(s5), json={"reason": "again"})
    call("cancel wallet", "POST", cancel(s3), json={"reason": "to wallet", "refundMethod": "Wallet"})
    call("cancel condition", "POST", cancel(s6), json={
        "reason": "broken", "refundMethod": "Cash", "conditions": [
            {"saleItemId": item(s6), "condition": "Damaged"}]})
    call("cancel due", "POST", cancel(s9), json={"reason": "no longer needed"})
    call("cancel due walkin", "POST", cancel(s4), json={"reason": "walked out", "refundMethod": "UPI"})
    call("cancel plain", "POST", cancel(s7), json={"reason": "abc"})
    call("sale", "GET", f"/pos/sales/{s5}")
    execute(engine, 'UPDATE pharmacy_pos_settings SET "salesReturnWindowDays" = 0 WHERE'
                    ' "tenantId" = :t', t=tenant)
    return finish(call, engine, ("sales", SALES), ("notes", NOTES), ("note items", NOTE_ITEMS),
                  ("refunds", REFUNDS), ("stock", STOCK), ("batches", BATCHES), ("wallet", WALLET),
                  ("loyalty", LOYALTY), ("tenders", TENDERS), ("vouchers", VOUCHERS),
                  ("journal", JOURNAL))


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
    for step in ("cash", "owed", "damaged", "patient wallet", "set off", "set off remainder",
                 "document 0", "cancel", "cancel wallet", "cancel condition", "cancel due"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
