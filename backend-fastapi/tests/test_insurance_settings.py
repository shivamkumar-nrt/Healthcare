"""PM-JAY and VINGS settings, alone and against NestJS. No call leaves the machine."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.insurance_support import clinic_with
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = {f"insurance.{f}": ("read", "update") for f in ("pmjay-setting", "vings-setting")}
LOCAL = "https://127.0.0.1:1"  # a closed local port: a LIVE test fails without going anywhere


def run(client, engine):
    clinic, other = clinic_with(engine, GRANTS), clinic_with(engine, GRANTS)
    branch, t = clinic["branch"], clinic["tenant"]
    with engine.begin() as c:
        # The VINGS body only accepts a version 4 id.
        v4 = str(uuid.uuid4())
        c.execute(text('INSERT INTO branches (id, "tenantId", name, code) VALUES (:id, :t, \'V4\', :code)'),
                  {"id": v4, "t": t, "code": v4[:8]})
    call = Recorder(client, "/api/v1/insurance", clinic, names={
        branch: "<main>", v4: "<v4>", t: "<tenant>", other["branch"]: "<otherbranch>"})

    def volatile(value):
        if isinstance(value, dict):
            return {k: "<time>" if k == "lastTestedAt" and v else
                    "<id>" if k == "id" and v else volatile(v) for k, v in value.items()}
        return value

    def send(step, method, path, **kwargs):
        body = call(step, method, path, **kwargs)
        name, status, cleaned = call.log[-1]
        call.log[-1] = (name, status, volatile(cleaned))
        return body

    base = {"branchId": branch, "mode": "SIMULATION", "hospitalEmpanelmentId": " H1 ",
            "bisBaseUrl": "", "clientId": "cid"}
    live = {**base, "mode": "LIVE", "bisBaseUrl": f"{LOCAL}/bis", "tokenUrl": f"{LOCAL}/token",
            "clientSecret": "s3cret"}
    def bare(step, path):
        """An unsaved setting has no id, which the recorder cannot alias."""
        response = client.get("/api/v1/insurance" + path, headers=scenario.headers(clinic, "director"))
        body = response.json()
        for key in ("createdAt", "updatedAt"):
            if body["data"].get(key):
                body["data"][key] = "<time>"
        call.log.append((step, response.status_code, call._clean(body)))

    bare("pm default", f"/pmjay-settings/{branch}")
    send("pm bad id", "GET", "/pmjay-settings/abc")
    send("pm foreign", "GET", f"/pmjay-settings/{other['branch']}")
    send("pm nobody", "GET", f"/pmjay-settings/{branch}", who="nobody")
    send("pm test unsaved", "POST", f"/pmjay-settings/{branch}/test-connection")
    for label, body in {"empty": {}, "types": {k: 5 for k in live},
                        "url": {**live, "bisBaseUrl": "http://x", "tokenUrl": "https://a b"},
                        "long": {**base, "clientId": "x" * 201, "mode": "NO"},
                        "unknown": {**base, "x": 1},
                        "missing": {"branchId": branch, "mode": "LIVE"}}.items():
        send(f"pm v {label}", "PUT", "/pmjay-settings", json=body)
    send("pm foreign branch", "PUT", "/pmjay-settings", json={**base, "branchId": other["branch"]})
    send("pm create", "PUT", "/pmjay-settings", json=base)
    send("pm same", "PUT", "/pmjay-settings", json=base)
    send("pm test simulation", "POST", f"/pmjay-settings/{branch}/test-connection")
    send("pm live", "PUT", "/pmjay-settings", json=live)
    send("pm test live", "POST", f"/pmjay-settings/{branch}/test-connection")
    send("pm read", "GET", f"/pmjay-settings/{branch}")
    send("pm keep secret", "PUT", "/pmjay-settings", json={**live, "clientSecret": "", "isActive": False})

    bare("vg default", f"/vings-settings/{v4}")
    send("vg foreign", "GET", f"/vings-settings/{other['branch']}")
    send("vg bad id", "GET", "/vings-settings/abc")
    body = {"branchId": v4, "mode": "SIMULATION", "hospitalRohiniCode": " R1 ", "apiKey": ""}
    live = {**body, "mode": "LIVE", "vingsBaseUrl": "http://127.0.0.1:1", "apiKey": "k",
            "apiSecret": "s"}
    for label, fault in {"empty": {}, "types": {k: 5 for k in live}, "v7 branch": {**body, "branchId": branch},
                         "missing": {"branchId": v4, "mode": "LIVE"}}.items():
        send(f"vg v {label}", "PUT", "/vings-settings", json=fault)
    send("vg test default", "POST", "/vings-settings/test-connection", json={"branchId": v4})
    send("vg test bad", "POST", "/vings-settings/test-connection", json={"branchId": branch, "x": 1})
    send("vg create", "PUT", "/vings-settings", json=body)
    send("vg same", "PUT", "/vings-settings", json=body)
    send("vg test", "POST", "/vings-settings/test-connection", json={"branchId": v4})
    send("vg read", "GET", f"/vings-settings/{v4}")
    send("vg live", "PUT", "/vings-settings", json=live)
    send("vg read live", "GET", f"/vings-settings/{v4}")
    send("vg test live", "POST", "/vings-settings/test-connection", json={"branchId": v4})
    send("vg read tested", "GET", f"/vings-settings/{v4}")
    send("vg nobody", "PUT", "/vings-settings", who="nobody", json=body)
    with engine.connect() as c:
        rows = c.execute(text(
            'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t ORDER BY "createdAt", id'), {"t": t}).all()
    call.log.append(("journal", 0, call._clean(
        [[r[0], r[1], volatile(r[2]), volatile(r[3])] for r in rows])))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_insurance_settings(results):
    assert results["pm create"][0] == 200 and results["pm read"][0] == 200
    assert results["pm test live"][1]["data"]["lastTestStatus"] == "FAILED"
    assert results["vg create"][0] == 200 and results["vg test"][0] == 201
    assert results["vg v v7 branch"][0] == 400
    assert results["pm nobody"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report[:15000]
