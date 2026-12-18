"""GET pos/sales/:id/invoice/pdf against the live NestJS (status, headers and refusals only)."""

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
from tests.pos_parity import bill, execute, finish, sale_id, seed, support
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    s1 = sale_id(call("sale", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 2}])))
    s2 = sale_id(call("sale north", "POST", "/pos/checkouts", json=bill(
        f, branchId=clinic["branch"], items=[{"medicineId": f["para"], "qty": 1}])))
    execute(engine, "UPDATE pharmacy_pos_sales SET \"invoiceNumber\" = 'INV/26-27/000001'"
                    " WHERE id = :i", i=s1)

    def pdf(step, sale, who="director"):
        headers = who if isinstance(who, dict) else scenario.headers(clinic, who)
        r = client.get(f"{BASE}/pos/sales/{sale}/invoice/pdf", headers=headers)
        body = r.json() if "json" in r.headers.get("content-type", "") else {
            "type": r.headers.get("content-type"),
            "disposition": r.headers.get("content-disposition"),
            "pdf": r.content[:5].decode("latin1"), "size>0": len(r.content) > 100}
        call.raw.append((step, r.status_code, body))

    pdf("pdf", s1)
    pdf("pdf north", s2)
    pdf("pdf clerk", s2, "clerk")
    pdf("pdf bad id", "x")
    pdf("pdf unknown", str(uuid.uuid4()))
    pdf("pdf anon", s1, {})
    pdf("pdf foreign", s1, foreign)
    return finish(call, engine)


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    assert ours["pdf"][0] == 200 and ours["pdf"][1]["pdf"] == "%PDF-", ours["pdf"]


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
