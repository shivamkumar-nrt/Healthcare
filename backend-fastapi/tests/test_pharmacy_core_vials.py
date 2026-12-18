"""The `vials` routes, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_stores import stocked


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    call = core.Calls(client, clinic)
    medicine, (first, second) = stocked(engine, clinic, "Insulin", "V1",
                                        (("B1", "2028-03-31", 2), ("B2", "2029-01-31", 3)))
    plain, (only,) = stocked(engine, clinic, "Plain", "V2", (("P1", "2028-03-31", 5),))
    core.sql(engine, 'UPDATE pharmacy_medicines SET "isMultiDose" = true, "unitsPerVial" = 10,'
                     ' "inUseDays" = 28 WHERE id = :i', i=medicine)
    gone = core.add(engine, "pharmacy_medicine_batches", tenantId=clinic["tenant"],
                    medicineId=medicine, batchNo="OLD", expiryDate="2020-01-31", stockQty=0,
                    mrp=1, purchasePrice=1, sellingPrice=1)
    body = {"medicineId": medicine, "batchId": first}

    call("list empty", "GET", "/vials")
    call("list bad", "GET", "/vials?medicineId=1&batchId=2&zz=1")
    call("open bad", "POST", "/vials", json={"medicineId": "x", "notes": "n" * 501, "zz": 1})
    call("open no medicine", "POST", "/vials", json={**body, "medicineId": core.new_id()})
    call("open not multi", "POST", "/vials", json={"medicineId": plain, "batchId": only})
    call("open no batch", "POST", "/vials", json={**body, "batchId": core.new_id()})
    call("open wrong batch", "POST", "/vials", json={**body, "batchId": only})
    call("open expired", "POST", "/vials", json={**body, "batchId": gone})
    call("open forbidden", "POST", "/vials", who="reader", json=body)
    opened = call("open", "POST", "/vials", json={**body, "notes": " first "})["id"]
    call.names[opened] = "<vial>"
    call("draw bad", "POST", "/vials/draw", json={"medicineId": "x", "units": "a"})
    call("draw small", "POST", "/vials/draw", json={"medicineId": medicine, "units": 0})
    call("draw not multi", "POST", "/vials/draw", json={"medicineId": plain, "units": 1})
    call("draw part", "POST", "/vials/draw", json={"medicineId": medicine, "units": "2.5"})
    call("draw too much", "POST", "/vials/draw", json={"medicineId": medicine, "units": 99})
    call("draw span", "POST", "/vials/draw", json={"medicineId": medicine, "units": 19.25})
    call("list open", "GET", "/vials")
    call("list closed", "GET", f"/vials?includeClosed=false&medicineId={medicine}&batchId={first}")
    call("list reader", "GET", "/vials", who="reader")
    last = call("open second", "POST", "/vials", json={**body, "batchId": second})["id"]
    call("sweep nothing", "POST", "/vials/sweep-expired")
    core.sql(engine, """UPDATE pharmacy_open_vials SET "beyondUseDate" = '2020-01-01'"""
                     ' WHERE id = :i', i=last)
    call("sweep", "POST", "/vials/sweep-expired")
    call("discard bad both", "POST", "/vials/x/discard", json={"reason": "lost"})
    call("discard bad id", "POST", "/vials/x/discard", json={"reason": "Broken"})
    call("discard missing", "POST", f"/vials/{core.new_id()}/discard", json={"reason": "Broken"})
    call("discard foreign", "POST", f"/vials/{opened}/discard", clinic=other,
         json={"reason": "Broken"})
    call("discard closed", "POST", f"/vials/{last}/discard", json={"reason": "Broken"})
    third = call("open third", "POST", "/vials", json={**body, "batchId": second})["id"]
    call("discard", "POST", f"/vials/{third}/discard",
         json={"reason": "Contaminated", "notes": " cloudy "})
    call("list all", "GET", "/vials?includeClosed=true")
    call.rows(engine, "vials",
              'SELECT code, "totalUnits", "remainingUnits", "isClosed", "closeReason",'
              ' "wastedUnits", notes, "beyondUseDate" - CURRENT_DATE < 40 FROM pharmacy_open_vials'
              ' WHERE "tenantId" = :t ORDER BY code')
    call.rows(engine, "ledger",
              'SELECT type, "referenceType", "referenceCode", quantity, "previousStock",'
              ' "newStock", "batchNo", notes FROM pharmacy_stock_transactions'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", code')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("list open", "list all", "open", "draw part", "draw span", "sweep", "discard"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
