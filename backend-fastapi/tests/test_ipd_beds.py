"""IPD bed board and ward moves, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine):
    w, other = World(engine), World(engine)
    a, b = w.ward("A", 1500, 4), w.ward("B", 2000.5, 2)
    n = w.ward("N", 900, 1, branch=w.north)
    foreign = other.ward("F", 1, 1)
    asha, bina, chit = w.patient("Asha P"), w.patient("Bina P"), w.patient("Chit P", dateOfBirth=None)
    stranger = other.patient("Stranger")
    admission = w.admission(bina, a["beds"][0], a, expectedDischarge="2031-01-02", isMlc=True)
    add(engine, "ipd_isolation_precautions", tenantId=w.tenant, branchId=w.branch,
        admissionId=admission, patientId=bina, precaution="Droplet", reason="Cough",
        startedByUserId=w.doctor, startedAt="2026-01-01")
    run_sql(engine, 'UPDATE hospital_beds SET status = \'Under Cleaning\' WHERE id = :b', b=b["beds"][1])
    w.user("nurse", "Nurse", "Nia", "Das", slugs=("tenant:ipd.bed:occupancy",))
    w.user("clerk", "Clerk", "Cy", "Lal", slugs=("tenant:ipd.admission:read",))
    call = Ipd(client, w)
    bed, spare = a["beds"][1], a["beds"][2]
    nothing = str(uuid.uuid4())

    for step, query in {
        "all": "", "branch": f"?branchId={w.north}", "building": f"?buildingId={a['building']}",
        "ward": f"?wardId={b['ward']}", "status": "?status=Under%20Cleaning",
        "bad": "?branchId=1&wardId=x&status=Nope&zz=1", "twice": "?status=Vacant&status=Vacant",
    }.items():
        call(f"beds {step}", "GET", f"/beds{query}")
    call("beds active branch", "GET", "/beds",
         who={**scenario.headers(w.clinic, "director"), "x-active-branch-id": w.north})
    call("beds nurse", "GET", "/beds", who="nurse")
    call("beds nurse other branch", "GET", f"/beds?branchId={w.north}", who="nurse")
    call("beds other clinic branch", "GET", f"/beds?branchId={other.branch}")
    call("board", "GET", "/bed-board")
    call("board north", "GET", f"/bed-board?branchId={w.north}")
    call("board clerk", "GET", "/bed-board", who="clerk")
    call("summary", "GET", "/occupancy-summary")
    call("summary bad", "GET", "/occupancy-summary?branchId=z")

    url = f"/beds/{bed}/reservation"
    call("reserve empty", "POST", url, json={})
    call("reserve types", "POST", url, json={"patientId": "x", "note": 5, "zz": 1})
    call("reserve bad id and body", "POST", "/beds/abc/reservation", json={"zz": 1})
    call("reserve bad id", "POST", "/beds/abc/reservation", json={"patientId": asha})
    call("reserve no bed", "POST", f"/beds/{nothing}/reservation", json={"patientId": asha})
    call("reserve foreign bed", "POST", f"/beds/{foreign['beds'][0]}/reservation", json={"patientId": asha})
    call("reserve foreign patient", "POST", url, json={"patientId": stranger})
    call("reserve admitted", "POST", url, json={"patientId": bina})
    call("reserve occupied", "POST", f"/beds/{a['beds'][0]}/reservation", json={"patientId": asha})
    call("reserve needs permission", "POST", url, who="nurse", json={"patientId": asha})
    call("reserve", "POST", url, json={"patientId": asha, "note": "  due at 5 "})
    call("reserve again", "POST", url, json={"patientId": chit})
    call("reserve second", "POST", f"/beds/{spare}/reservation", json={"patientId": asha})
    call("reserve hidden by branch", "POST", f"/beds/{n['beds'][0]}/reservation",
         who={**scenario.headers(w.clinic, "director"), "x-active-branch-id": w.branch},
         json={"patientId": chit})
    call("board reserved", "GET", "/bed-board")
    call("cancel", "DELETE", url)
    call("cancel again", "DELETE", url)
    call("cancel bad id", "DELETE", "/beds/1/reservation")

    status = f"/beds/{bed}/status"
    call("status empty", "PATCH", status, json={})
    call("status bad", "PATCH", status, json={"status": "Occupied", "note": 4, "x": 1})
    call("status bad id and body", "PATCH", "/beds/abc/status", json={"status": "Z"})
    call("status no reason", "PATCH", status, json={"status": "Out of Service"})
    call("status short reason", "PATCH", status, json={"status": "Out of Service", "note": "a"})
    call("status blank reason", "PATCH", status, json={"status": "Out of Service", "note": "    "})
    call("status long reason", "PATCH", status, json={"status": "Out of Service", "note": "a" * 501})
    call("status same", "PATCH", status, json={"status": "Vacant"})
    call("status out", "PATCH", status, json={"status": "Out of Service", "note": " broken "})
    call("status back", "PATCH", status, json={"status": "Vacant", "note": 7})
    call("status cleaned", "PATCH", f"/beds/{b['beds'][1]}/status", who="nurse", json={"status": "Vacant"})
    call("status occupied", "PATCH", f"/beds/{a['beds'][0]}/status", json={"status": "Vacant"})
    call("status foreign", "PATCH", f"/beds/{foreign['beds'][0]}/status", json={"status": "Vacant"})
    call("summary after", "GET", "/occupancy-summary")
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_beds(results):
    for step in ("beds all", "board", "summary", "board reserved", "status cleaned"):
        assert results[step][0] == 200, step
    assert results["reserve"][0] == 201 and results["cancel"][0] == 200
    assert results["reserve foreign bed"][0] == 404
    assert results["reserve needs permission"][0] == 403
    assert len(results["beds all"][1]["data"]) == 7


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
