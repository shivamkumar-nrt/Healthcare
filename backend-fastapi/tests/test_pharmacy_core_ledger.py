"""The `ledger-seals` routes, including each server verifying the other's seals."""

import os

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import pharmacy_core as core


def seed_ledger(engine, clinic):
    """Ledger rows and journal entries dated in closed months."""
    t, user = clinic["tenant"], clinic["users"]["director"]
    medicine = core.add(engine, "pharmacy_medicines", tenantId=t, code="M1", name="Item",
                        genericName="g", category="", manufacturer="m", mrp=1, purchasePrice=1,
                        sellingPrice=1)
    for number, day in enumerate(("2026-01-05 10:15:00.123", "2026-01-31 23:00:00",
                                  "2026-02-10 08:00:00"), 1):
        core.add(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=medicine,
                 code=f"STK-{number}", type="Stock In", quantity=5, previousStock=0, newStock=5,
                 unitPrice=2.5, amount=12.5, reason="Opening — ₹ \U0001f48a", createdBy=user,
                 transactionDate=day)
    core.sql(engine, 'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace",'
                     ' action, "entityType", "entityId", "oldData", "newData", "requestId",'
                     " \"createdAt\") VALUES (:t, :u, 'tenant', 'CREATE', 'medicine', :m, NULL,"
                     " CAST(:n AS jsonb), :r, '2026-01-07 09:00:00')",
             t=t, u=user, m=medicine, r=core.new_id(),
             n='{"b": 1.5, "a": "é \\n \\"q\\"", "list": [true, null, {}], "z": 100}')
    return medicine


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    medicine = seed_ledger(engine, clinic)
    call = core.Calls(client, clinic)
    call("empty", "GET", "/ledger-seals")
    call("verify empty", "GET", "/ledger-seals/verify?scope=StockLedger")
    for label, body in {
        "empty": {}, "bad": {"scope": "x", "periodStart": "a", "periodEnd": 1},
        "extra": {"scope": "StockLedger", "periodStart": "2026-01-01", "periodEnd": "2026-01-31",
                  "z": 1},
        "open": {"scope": "StockLedger", "periodStart": "2026-01-01", "periodEnd": "2999-01-01"},
        "backwards": {"scope": "StockLedger", "periodStart": "2026-02-01",
                      "periodEnd": "2026-01-01"},
    }.items():
        call(f"refused {label}", "POST", "/ledger-seals", json=body)
    for scope in ("StockLedger", "ActivityLog"):
        for month, last in (("01", "31"), ("02", "28")):
            body = {"scope": scope, "periodStart": f"2026-{month}-01",
                    "periodEnd": f"2026-{month}-{last}"}
            sealed = call(f"seal {scope} {month}", "POST", "/ledger-seals", json=body)
            # ids differ between runs, so the hashes do too
            entry = call.log[-1][2]["data"]
            if entry:
                for key in ("contentHash", "chainHash", "previousChainHash"):
                    entry[key] = entry[key] and "<hash>"
            assert sealed is None or sealed["sealedBy"]
        call(f"seal {scope} again", "POST", "/ledger-seals", json=body)
        call(f"verify {scope}", "GET", f"/ledger-seals/verify?scope={scope}")
    core.add(engine, "pharmacy_stock_transactions", tenantId=clinic["tenant"], medicineId=medicine,
             code="STK-9", type="Stock In", quantity=1, previousStock=5, newStock=6,
             createdBy=clinic["users"]["director"], transactionDate="2026-02-11 00:00:00")
    call("verify inserted", "GET", "/ledger-seals/verify?scope=StockLedger")
    listed = call("list", "GET", "/ledger-seals?scope=StockLedger")
    for item in call.log[-1][2]["data"]:
        for key in ("contentHash", "chainHash", "previousChainHash"):
            item[key] = item[key] and "<hash>"
    assert len(listed) == 2
    call("list bad", "GET", "/ledger-seals?scope=zz")
    call("verify no scope", "GET", "/ledger-seals/verify")
    call("foreign sees nothing", "GET", "/ledger-seals", clinic=other)
    call("needs permission", "GET", "/ledger-seals", who="nobody")
    call("reader cannot seal", "POST", "/ledger-seals", who="reader", json={})
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def results(app):
    return core.results_of(run, app)


def test_statuses(results):
    assert results["seal StockLedger 01"][0] == 201
    assert results["verify StockLedger"][1]["data"]["intact"]
    assert not results["verify inserted"][1]["data"]["intact"]
    assert results["needs permission"][0] == 403


def test_same_responses_as_nestjs(app, results):
    core.compare(run, app, results)


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_seals_verify_across_servers(app):
    """A seal written by one server is intact to the other."""
    ours = TestClient(app, raise_server_exceptions=False)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as theirs:
        for sealer, verifier in ((ours, theirs), (theirs, ours)):
            clinic = core.clinic(app.state.engine)
            seed_ledger(app.state.engine, clinic)
            for scope in ("StockLedger", "ActivityLog"):
                body = {"scope": scope, "periodStart": "2026-01-01", "periodEnd": "2026-02-28"}
                made = core.Calls(sealer, clinic)("seal", "POST", "/ledger-seals", json=body)
                assert made["rowCount"], made
                report = core.Calls(verifier, clinic)(
                    "verify", "GET", f"/ledger-seals/verify?scope={scope}")
                assert report["intact"], report
