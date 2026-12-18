"""Patient notifications, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import threading
import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.portal_support import (
    Calls, as_results, bearer, fresh_ip, link, one, patient, run_sql,
)
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal/notifications"


def notice(engine, who, clinic, title, minute, kind="info", read=False) -> str:
    return one(
        engine, 'INSERT INTO patient_notifications ("patientId", "tenantId", title, message, type,'
                ' "entityType", "entityId", "actionLabel", "actionUrl", "createdAt", "updatedAt",'
                ' "readAt") VALUES (:p, :t, :title, :m, :k, \'thing\', :e, \'Open\', \'/x\','
                " CAST(:at AS timestamp), CAST(:at AS timestamp),"
                " CASE WHEN :read THEN CAST(:at AS timestamp) END)",
        p=who["id"], t=clinic["tenant"], title=title, m=f"{title} message", k=kind,
        e=str(uuid.uuid5(uuid.NAMESPACE_URL, title)), at=f"2026-01-01 10:{minute:02d}:00",
        read=read)


def run(client, engine):
    call = Calls(client, BASE)
    clinic, second, elsewhere = (scenario.seed(engine) for _ in range(3))
    for name, value in (("clinic", clinic), ("second", second), ("elsewhere", elsewhere)):
        call.clinic(value, name)
    me = call.person(patient(engine, clinic), "me")
    other = call.person(patient(engine, clinic), "other")
    lonely = call.person(patient(engine), "lonely")
    link(engine, me["id"], second)
    ids = {
        "alpha": notice(engine, me, clinic, "Alpha", 1, "success"),
        "beta": notice(engine, me, second, "Beta", 2, "warning"),
        "gamma": notice(engine, me, clinic, "Gamma", 3, read=True),
        "delta": notice(engine, me, clinic, "Delta", 4, "error"),
        "hidden": notice(engine, me, elsewhere, "Hidden", 5),
        "theirs": notice(engine, other, clinic, "Theirs", 6),
        "alone": notice(engine, lonely, clinic, "Alone", 7),
    }
    for name, value in ids.items():
        call.alias(value, name)
    mine = bearer(me, clinic)

    def get(step, query="", headers=None):
        return call(step, "GET", query, mine if headers is None else headers)

    get("list")
    get("list page", "?limit=2&page=2&sortBy=title:ASC")
    get("list search", "?search=amm")
    get("list type", "?filter.type=$eq:warning")
    get("list unread", "?filter.readAt=$null")
    get("list read", "?filter.readAt=$not:$null")
    get("list bad sort", "?sortBy=patientId:ASC&limit=500")
    get("list other", headers=bearer(other))
    get("list unlinked", headers=bearer(lonely))
    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    get("list ghost", headers=bearer(ghost))
    call("stream ghost", "GET", "/stream", bearer(ghost))
    for method, path in (("GET", ""), ("GET", "/stream"), ("PATCH", "/read-all"),
                         ("PATCH", f"/{ids['alpha']}/read"), ("DELETE", f"/{ids['alpha']}")):
        step = path.replace(ids["alpha"], "ID")
        call(f"anonymous {method} {step}", method, path)
        call(f"staff {method} {step}", method, path, scenario.headers(clinic))

    # -- the live stream, with a token that ends it --------------------------
    events: list = []

    def listen():
        headers = {**bearer(me, clinic, exp=int(time.time()) + 4), "x-real-ip": fresh_ip()}
        with client.stream("GET", f"{BASE}/stream", headers=headers) as response:
            events.append([response.status_code,
                           response.headers["content-type"].split(";")[0]])
            for line in response.iter_lines():
                if line.startswith(("event:", "data:")):
                    events.append(line)
                if len(events) >= 9:
                    return

    listener = threading.Thread(target=listen, daemon=True)
    listener.start()
    time.sleep(1.2)

    def change(step, method, path, headers=None):
        return call(step, method, path, mine if headers is None else headers)

    change("read", "PATCH", f"/{ids['alpha']}/read")
    change("read again", "PATCH", f"/{ids['alpha']}/read")
    change("read hidden", "PATCH", f"/{ids['hidden']}/read")
    change("read theirs", "PATCH", f"/{ids['theirs']}/read")
    change("read unknown", "PATCH", "/00000000-0000-0000-0000-000000000000/read")
    change("read bad id", "PATCH", "/abc/read")
    change("read unlinked", "PATCH", "/abc/read", bearer(lonely))
    change("delete theirs", "DELETE", f"/{ids['theirs']}")
    change("delete hidden", "DELETE", f"/{ids['hidden']}")
    change("delete", "DELETE", f"/{ids['delta']}")
    change("delete again", "DELETE", f"/{ids['delta']}")
    change("delete bad id", "DELETE", "/abc")
    change("read all", "PATCH", "/read-all")
    change("read all again", "PATCH", "/read-all")
    change("read all unlinked", "PATCH", "/read-all", bearer(lonely))
    listener.join(30)

    def stamp(line):
        if not line.startswith("data:"):
            return line
        data = json.loads(line[5:])
        return {**data, "timestamp": "<time>"}

    call.note("stream", [events[0], *(stamp(line) for line in events[1:])])
    get("list after")
    call.note("rows", [[title, read is not None, gone is not None] for title, read, gone in run_sql(
        engine, 'SELECT title, "readAt", "deletedAt" FROM patient_notifications WHERE id ='
                " ANY(CAST(:ids AS uuid[])) ORDER BY title", ids=list(ids.values()))])
    rows = run_sql(
        engine, 'SELECT action::text, "entityType", "tenantId", "entityId", "oldData", "newData",'
                ' "actorNamespace"::text FROM activity_logs WHERE "actorUserId" = :p'
                ' ORDER BY "createdAt"', p=me["id"])
    call.note("journal", [[row[0], row[1], str(row[2]) if row[2] else None, str(row[3]),
                           row[4], row[5], row[6]] for row in rows])
    address = {"x-real-ip": f"198.18.{os.getpid() % 250}.{int(fresh_ip().split('.')[-1])}"}
    for n in range(101):
        last = call(f"limit {n}", "GET", "", {**mine, **address}, keep=n == 99)
    call.note("limit reached", last["statusCode"])  # the wait it names depends on timing
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_own_notices_only(results):
    assert [r["title"] for r in results["list"][1]["data"]] == ["Delta", "Gamma", "Beta", "Alpha"]
    assert results["read theirs"][0] == results["read hidden"][0] == 404
    assert results["delete theirs"][0] == 404
    assert results["read all"][1]["data"] == {"updatedCount": 2}  # NestJS also marks removed ones
    assert results["stream"][1][0] == [200, "text/event-stream"]
    assert results["stream"][1][3] == "event: patient-notification.changed"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
