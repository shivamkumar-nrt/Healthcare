"""Call centre logs, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import re
import uuid

import pytest

from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both

GRANTS = ("read", "create", "update", "export")
PLAN = ("call_center.read",)


def run(client, engine):
    clinic = director_clinic(engine, "call_center", GRANTS, PLAN)
    other = director_clinic(engine, "call_center", GRANTS, PLAN)
    call = Rec(client, "/api/v1/call-center", clinic, names={clinic["tenant"]: "<tenant>"})

    call("empty list", "GET", "/calls")
    call("empty stats", "GET", "/dashboard")
    base = {"direction": "inbound", "contactName": " Asha, \"A\" ", "contactPhone": " 999 "}
    for label, body in {
        "empty": {}, "types": {"direction": "x", "contactName": 1, "contactPhone": "9" * 41,
                               "patientId": 2, "status": "no", "startedAt": "yesterday",
                               "endedAt": 5, "durationSeconds": 1.5, "transcript": {},
                               "metadata": [], "extra": 1},
        "range": {**base, "durationSeconds": 86401, "outcome": "o" * 81, "notes": 1},
    }.items():
        call(f"create {label}", "POST", "/calls", json=body)
    first = call("create full", "POST", "/calls", json={
        **base, "status": "completed", "startedAt": "2026-03-04T10:00:00Z",
        "endedAt": "2026-03-04T10:05:00.500+05:30", "durationSeconds": 301, "outcome": " ok ",
        "notes": " line\none ", "recordingUrl": "  ", "patientNumber": " P-1 ",
        "patientId": str(uuid.uuid4()), "transcript": [{"a": 1}],
        "metadata": {"source": "x", "k": [2]}})["data"]["id"]
    second = call("create minimal", "POST", "/calls",
                  json={**base, "status": None, "startedAt": "2026-03-05"})["data"]["id"]
    call("create local time", "POST", "/calls", json={
        **base, "status": "completed", "durationSeconds": 302,
        "startedAt": "2026-03-03T08:00:00"})
    call("create missed", "POST", "/calls", json={
        **base, "status": "missed", "startedAt": "2026-03-02T08:00:00Z"})
    call("create bad patient", "POST", "/calls", json={**base, "patientId": "abc"})
    call("list", "GET", "/calls")
    call("list page", "GET", "/calls?limit=2&page=2&sortBy=durationSeconds:ASC&sortBy=startedAt:DESC")
    call("list search", "GET", "/calls?search=asha&filter.status=completed&filter.direction=inbound")
    call("stats", "GET", "/dashboard")
    call("get", "GET", f"/calls/{first}")
    call("get missing", "GET", f"/calls/{uuid.uuid4()}")
    call("get bad id", "GET", "/calls/abc")
    call("notes empty", "PATCH", f"/calls/{first}/notes", json={})
    call("notes types", "PATCH", f"/calls/{first}/notes",
         json={"notes": 1, "outcome": "o" * 81, "x": 1})
    call("notes", "PATCH", f"/calls/{first}/notes", json={"notes": " updated, again "})
    call("notes clear outcome", "PATCH", f"/calls/{first}/notes",
         json={"notes": "updated, again", "outcome": "  "})
    call("notes null outcome", "PATCH", f"/calls/{first}/notes",
         json={"notes": "x", "outcome": None})
    call("notes missing", "PATCH", f"/calls/{uuid.uuid4()}/notes", json={"notes": "x"})

    stranger = Rec(client, "/api/v1/call-center", other)
    stranger("foreign get", "GET", f"/calls/{second}")
    stranger("foreign notes", "PATCH", f"/calls/{second}/notes", json={"notes": "x"})
    stranger("foreign list", "GET", "/calls")
    call.log += stranger.log
    for step, method, path, body in (
        ("no permission list", "GET", "/calls", None),
        ("no permission stats", "GET", "/dashboard", None),
        ("no permission export", "GET", "/calls/export", None),
        ("no permission get", "GET", f"/calls/{first}", None),
        ("no permission create", "POST", "/calls", base),
        ("no permission notes", "PATCH", f"/calls/{first}/notes", {"notes": "x"}),
    ):
        call(step, method, path, json=body, who="nobody")

    call("export", "GET", "/calls/export")
    step, status, body = call.log[-1]
    csv = base64.b64decode(body["data"]["base64"]).decode()
    body["data"]["base64"] = re.sub(r"CALL-[0-9]{8}", "CALL-<n>", csv)
    return [(step, status, _volatile(value)) for step, status, value in call.log]


def _volatile(value):
    """Call numbers come from the clock."""
    if isinstance(value, dict):
        return {k: _volatile(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_volatile(v) for v in value]
    return re.sub(r"^CALL-[0-9]{8}$", "CALL-<n>", value) if isinstance(value, str) else value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_call_center(results):
    for step in ("list", "stats", "get", "notes", "export", "list search"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create full"][0] == 201
    assert results["foreign get"][0] == 404 and results["no permission list"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
