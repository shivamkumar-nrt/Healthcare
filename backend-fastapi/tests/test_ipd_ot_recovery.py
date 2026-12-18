"""IPD recovery room, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def stamp(**delta) -> str:
    return (datetime.now(UTC) - timedelta(**delta)).isoformat(timespec="seconds")


def seed(s: Ipd) -> None:
    for key, name in (("one", "Stay One"), ("two", "Stay Two"), ("three", "Stay Three")):
        s.admit(key, name)
    s.admit("gone", "Gone Four", status="Discharged", dischargedOn=ago(days=1))
    s.admit("far", "Far Five", branch="annex")
    with s.engine.begin() as c:
        for key, admission, status in (("done", "one", "Completed"), ("later", "two", "Completed"),
                                       ("open", "three", "Scheduled"),
                                       ("closed", "gone", "Completed"),
                                       ("annex_case", "far", "Completed")):
            branch = s.ids["annex" if admission == "far" else "branch"]
            s.name(key, insert(
                c, "ipd_ot_cases", tenantId=s.tenant, branchId=branch,
                admissionId=s.ids[admission], patientId=s.ids[f"{admission}_patient"],
                roomId=s.ids["room"], procedureName=f"Proc {key}", priority="Elective",
                status=status, scheduledStart=ago(hours=5), scheduledEnd=ago(hours=4),
                startedAt=ago(hours=5) if status == "Completed" else None,
                startedByUserId=s.director if status == "Completed" else None,
                endedAt=ago(hours=3) if status == "Completed" else None,
                endedByUserId=s.director if status == "Completed" else None,
                createdByUserId=s.director))


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    nothing = str(uuid.uuid4())
    done = f"/ot/cases/{s.ids['done']}/recovery"

    s("aldrete", "GET", "/ot/recovery/aldrete")
    s("board empty", "GET", "/ot/recoveries")
    s("no recovery", "GET", done)
    for label, path in (("receive", "/ot/cases/abc/recovery"),
                        ("observe", "/ot/recoveries/abc/observations"),
                        ("discharge", "/ot/recoveries/abc/discharge")):
        s(f"bad id and body {label}", "POST", path, json={"zz": 1})
    s("bad id one", "GET", "/ot/recoveries/abc")
    s("bad id case", "GET", "/ot/cases/abc/recovery")
    s("unknown one", "GET", f"/ot/recoveries/{nothing}")
    s("unknown case", "GET", f"/ot/cases/{nothing}/recovery")
    s("receive invalid", "POST", done, json={"arrivedAt": "x", "arrivalNote": 5})
    s("receive scheduled", "POST", f"/ot/cases/{s.ids['open']}/recovery", json={})
    s("receive closed", "POST", f"/ot/cases/{s.ids['closed']}/recovery", json={})
    s("receive future", "POST", done, json={"arrivedAt": "2999-01-01"})
    s("receive before", "POST", done, json={"arrivedAt": "2020-01-01"})
    s("receive foreign", "POST", done, json={}, who=other.headers())
    first = s.data("receive", "POST", done,
                   json={"arrivedAt": stamp(hours=2), "arrivalNote": " drowsy "})
    s("receive again", "POST", done, json={})
    second = s.data("receive two", "POST", f"/ot/cases/{s.ids['later']}/recovery", json={})
    s("receive annex", "POST", f"/ot/cases/{s.ids['annex_case']}/recovery", json={})
    one, two = f"/ot/recoveries/{first['id']}", f"/ot/recoveries/{second['id']}"

    scores = dict.fromkeys(("activity", "respiration", "circulation", "consciousness",
                            "oxygenation"), 2)
    s("discharge unobserved", "POST", f"{one}/discharge", json={"destination": "Ward"})
    for label, body in {
        "empty": {}, "types": {**scores, "activity": "a", "respiration": 3, "circulation": -1,
                               "consciousness": 1.5, "systolic": 39, "diastolic": 201,
                               "pulse": "x", "spo2": 101, "respiratoryRate": 81,
                               "temperature": 98.67, "painScore": 11, "nausea": "no",
                               "notes": 3, "recordedAt": "x"},
        "future": {**scores, "recordedAt": "2999-01-01"},
        "early": {**scores, "recordedAt": "2020-01-01"},
    }.items():
        s(f"observe invalid {label}", "POST", f"{one}/observations", json=body)
    s("observe stale", "POST", f"{one}/observations",
      json={**scores, "recordedAt": stamp(hours=1), "activity": "0", "respiration": 0,
            "systolic": "120", "temperature": "98.6", "nausea": True, "notes": " cold "})
    s("discharge stale", "POST", f"{one}/discharge", json={"destination": "Ward"})
    s("observe low", "POST", f"{one}/observations",
      json={**scores, "activity": 0, "temperature": 99})
    for label, body in {"empty": {}, "types": {"destination": "Home", "handoverNote": 1,
                                               "overrideReason": 2}}.items():
        s(f"discharge invalid {label}", "POST", f"{one}/discharge", json=body)
    s("discharge low", "POST", f"{one}/discharge",
      json={"destination": "Ward", "overrideReason": "short"})
    s("board waiting", "GET", "/ot/recoveries")
    s("board annex", "GET", f"/ot/recoveries?branchId={s.ids['annex']}")
    s("discharge", "POST", f"{one}/discharge", json={
        "destination": "HDU", "handoverNote": " watch ", "overrideReason": " anaesthetist says "})
    s("discharge again", "POST", f"{one}/discharge", json={"destination": "Ward"})
    s("observe after", "POST", f"{one}/observations", json=scores)
    s("observe two", "POST", f"{two}/observations", json=scores)
    s("discharge two", "POST", f"{two}/discharge",
      json={"destination": "Ward", "overrideReason": "not needed at all"})
    s("board done", "GET", "/ot/recoveries?status=Discharged")
    s("board invalid", "GET", "/ot/recoveries?status=x&branchId=1&zz=1")
    s("board foreign branch", "GET", f"/ot/recoveries?branchId={other.ids['branch']}")
    s("one", "GET", one)
    s("case recovery", "GET", done)
    s("one foreign", "GET", one, who=other.headers())
    s("discharge foreign", "POST", f"{one}/discharge", json={"destination": "Ward"},
      who=other.headers())

    s("no token", "GET", "/ot/recoveries", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (("aldrete", "GET", "/ot/recovery/aldrete"),
                                ("board", "GET", "/ot/recoveries"), ("one", "GET", one),
                                ("case", "GET", done), ("receive", "POST", done),
                                ("observe", "POST", f"{one}/observations"),
                                ("discharge", "POST", f"{one}/discharge")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("recoveries", 'SELECT status, "arrivalNote", destination, "dischargeAldrete",'
                          ' "overrideReason", "handoverNote" FROM ipd_ot_recoveries WHERE'
                          ' "tenantId" = :t ORDER BY "arrivedAt", "overrideReason"')
    s.table("observations", 'SELECT systolic, temperature, nausea, activity, "aldreteScore",'
                            ' notes FROM ipd_ot_recovery_observations WHERE "tenantId" = :t'
                            ' ORDER BY "aldreteScore"')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("aldrete", "no recovery", "receive", "receive two", "observe stale",
                 "observe low", "discharge", "discharge two", "board waiting", "board done",
                 "one", "case recovery"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
