"""E-way bill preparation and register, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid
from datetime import date

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t, main = found["tenant"], found["branch"]
    user = found["users"]["director"]
    insert(engine, "pharmacy_gst_profiles", tenantId=t, legalName="Clinic Pvt", tradeName="Clinic",
           gstin="29ABCDE1234F1Z5", stateCode="29", addressLine="1 Road", city="Bengaluru",
           pincode="560001", isActive=True)
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, name="Acme", code="S1",
                      address="5 Lane, Chennai 600001", gstin="33ABCDE1234F1Z5")
    bare = insert(engine, "pharmacy_suppliers", tenantId=t, name="Bare", code="S2")
    drug = medicine(engine, t, "Drug", "M1", hsnCode="30049099")
    plain = medicine(engine, t, "Plain", "M2")
    batch = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=drug, batchNo="B1",
                   expiryDate="2030-01-01", stockQty=100, purchasePrice=1000)

    def note(number, total, supplier_id=supplier, status="Posted", day="2026-03-10", **extra):
        row = insert(engine, "pharmacy_purchase_returns", tenantId=t, noteNumber=number,
                     financialYear="2025-26", noteDate=day, supplierId=supplier_id, status=status,
                     taxableValue=total - 0.4 if False else total, totalAmount=total,
                     createdByUserId=user, **extra)
        return row

    def item(row, name, hsn="30049099", taxable=100):
        insert(engine, "pharmacy_purchase_return_items", tenantId=t, purchaseReturnId=row,
               medicineId=drug, medicineName=name, batchId=batch, batchNo="B1", hsnCode=hsn,
               qty=3, taxableValue=taxable, gstPercent=12)

    big = note("PR-1", 60000, cgstAmount=0, sgstAmount=0, igstAmount=0)
    item(big, "Item one", taxable=500)
    item(big, "Item two", taxable=900)
    small = note("PR-2", 1000)
    cancelled = note("PR-3", 70000, status="Cancelled")
    nohsn = note("PR-4", 80000, supplier_id=bare, igstAmount=100)
    item(nohsn, "No code", hsn=None)
    long_no = note("PR-VERY-LONG-NUMBER-5", 90000)
    item(long_no, "Long")
    old = note("PR-6", 95000, day="2025-01-01")
    item(old, "Old")
    pharmacy = insert(engine, "pharmacy_locations", tenantId=t, name="North counter", code="N1",
                      branchId=found["north"], stockMode="independent")
    move = insert(engine, "pharmacy_stock_transfers", tenantId=t, code="TRF-1", medicineId=drug,
                  destinationPharmacyId=pharmacy, quantity=70, createdBy=user, batchId=batch,
                  status="Received")
    cheap = insert(engine, "pharmacy_stock_transfers", tenantId=t, code="TRF-2", medicineId=drug,
                   destinationPharmacyId=pharmacy, quantity=2, createdBy=user, batchId=batch)
    with engine.begin() as c:
        c.execute(text('UPDATE branches SET street = :s, city = :c, zip = :z WHERE id = :i'),
                  {"s": "2 Street", "c": "Hosur", "z": "635109", "i": found["north"]})
    call = Recorder(client, "/api/v1/pharmacy/eway-bills", found)
    missing = str(uuid.uuid4())
    today = date.today().isoformat()
    road = {"documentType": "purchase_return", "documentId": big, "transportMode": "Road",
            "distanceKm": 250, "vehicleNo": " ka 01 ab 1234 "}

    call("empty", "GET", "?dateFrom=2020-01-01&dateTo=2020-02-01")
    call("candidates faults", "GET", "/candidates?dateFrom=x&dateTo=y&zz=1")
    call("candidates", "GET", f"/candidates?dateFrom=2026-01-01&dateTo={today}")
    call("candidates wide", "GET", f"/candidates?dateFrom=2020-01-01&dateTo={today}")
    call("prepare empty", "POST", "/prepare", json={})
    call("prepare types", "POST", "/prepare", json={
        "documentType": "x", "documentId": "y", "transportMode": "Boat", "distanceKm": "0.5",
        "vehicleNo": 1, "transporterName": 2, "transporterId": "short", "zz": 1})
    call("prepare far", "POST", "/prepare", json={**road, "distanceKm": 4001})
    call("prepare missing", "POST", "/prepare", json={**road, "documentId": missing})
    call("prepare missing transfer", "POST", "/prepare",
         json={**road, "documentType": "stock_transfer", "documentId": missing})
    call("prepare cancelled", "POST", "/prepare", json={**road, "documentId": cancelled})
    call("prepare small", "POST", "/prepare", json={**road, "documentId": small})
    call("prepare problems", "POST", "/prepare", json={
        **road, "documentId": nohsn, "vehicleNo": "bad", "distanceKm": 10})
    call("prepare long number", "POST", "/prepare", json={**road, "documentId": long_no})
    call("prepare no vehicle", "POST", "/prepare", json={**road, "vehicleNo": None})
    call("prepare ship no vehicle", "POST", "/prepare", json={
        **road, "transportMode": "Ship", "vehicleNo": None, "distanceKm": "75"})
    first = call("prepare", "POST", "/prepare", json={
        **road, "transporterName": " Fast Lines ", "transporterId": "29abcde1234f1z5"})
    call("prepare transfer", "POST", "/prepare", json={
        "documentType": "stock_transfer", "documentId": move, "transportMode": "Road",
        "distanceKm": 40, "vehicleNo": "TN01AB1234"})
    call("prepare transfer small", "POST", "/prepare", json={
        "documentType": "stock_transfer", "documentId": cheap, "transportMode": "Road",
        "distanceKm": 40, "vehicleNo": "TN01AB1234"})
    call("prepare again", "POST", "/prepare", json={**road, "distanceKm": 300})
    bill = first["data"]["ewayBill"]["id"]
    call("record empty", "PATCH", f"/{bill}/record", json={})
    call("record bad both", "PATCH", "/abc/record", json={"ewayBillNo": "1", "ewayBillDate": "x"})
    call("record missing", "PATCH", f"/{missing}/record",
         json={"ewayBillNo": "123456789012", "ewayBillDate": "2026-03-11"})
    call("record validity", "PATCH", f"/{bill}/record", json={
        "ewayBillNo": "1234 5678 9012", "ewayBillDate": "2026-03-11", "validUpto": "2026-03-10"})
    call("record", "PATCH", f"/{bill}/record", json={
        "ewayBillNo": "1234 5678 9012", "ewayBillDate": "2026-03-11T10:00:00Z",
        "validUpto": "2026-03-15"})
    other = call("prepare other", "POST", "/prepare", json={
        "documentType": "stock_transfer", "documentId": move, "transportMode": "Rail",
        "distanceKm": 40})["data"]["ewayBill"]["id"]
    call("record clash", "PATCH", f"/{other}/record", json={
        "ewayBillNo": "123456789012", "ewayBillDate": "2026-03-11"})
    call("record other", "PATCH", f"/{other}/record", json={
        "ewayBillNo": "123456789013", "ewayBillDate": "2026-03-12"})
    call("prepare generated", "POST", "/prepare", json=road)
    call("register", "GET")
    call("register period", "GET", "?dateFrom=2026-03-11&dateTo=2026-12-31")
    call("register half period", "GET", "?dateFrom=2026-03-11")
    call("candidates after", "GET", f"/candidates?dateFrom=2026-01-01&dateTo={today}")
    for step, method, path in (("candidates", "GET", "/candidates"), ("register", "GET", ""),
                               ("prepare", "POST", "/prepare"),
                               ("record", "PATCH", f"/{bill}/record")):
        call(f"no permission {step}", method, path, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy/eway-bills", clinic(engine), names=call.names)
    stranger("foreign prepare", "POST", "/prepare", json=road)
    stranger("foreign record", "PATCH", f"/{bill}/record",
             json={"ewayBillNo": "123456789099", "ewayBillDate": "2026-03-11"})
    stranger("foreign register", "GET")
    call.raw += stranger.raw
    del plain
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_eway_bills(results):
    for step in ("empty", "candidates", "register", "record"):
        assert results[step][0] == 200, (step, results[step])
    assert results["prepare"][0] == 201, results["prepare"]
    assert results["prepare transfer"][0] == 201, results["prepare transfer"]
    assert results["candidates"][1]["data"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
