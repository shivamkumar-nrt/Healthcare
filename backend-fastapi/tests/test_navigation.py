"""Navigation manifest, bookmarks and recent searches, alone and against NestJS."""

import os

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.platform_admin import scrub
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def run(client, engine):
    clinic = scenario.seed(engine)
    clinic["users"]["director"] = clinic["users"]["editor"]
    with engine.begin() as c:
        for action in ("read", "update"):
            slug = f"tenant:navigation:{action}"
            found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                              {"s": slug}).scalar()
            if not found:
                found = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', 'navigation')", s=slug, a=action)
            c.execute(text(
                'INSERT INTO role_permissions ("roleId", "permissionId")'
                ' SELECT "roleId", :p FROM users WHERE id = :u'),
                {"p": str(found), "u": clinic["users"]["editor"]})
    call = Recorder(client, "/api/v1/navigation", clinic)
    call("manifest", "GET", "/tenant-manifest")
    call("manifest no permission", "GET", "/tenant-manifest", who="nobody")
    call("bookmarks empty", "GET", "/bookmarks")
    for label, body in {
        "missing": {}, "scalar": {"bookmarks": "a"}, "items": {"bookmarks": [1, "a"]},
        "long": {"bookmarks": ["a" * 201]}, "many": {"bookmarks": ["a"] * 101},
        "extra": {"bookmarks": [], "x": 1},
    }.items():
        call(f"replace {label}", "PUT", "/bookmarks", json=body)
    call("replace", "PUT", "/bookmarks", json={"bookmarks": [" a ", "b", "a", "", "c"]})
    call("toggle off", "POST", "/bookmarks/toggle", json={"routeId": " b "})
    call("toggle on", "POST", "/bookmarks/toggle", json={"routeId": "d"})
    call("toggle bad", "POST", "/bookmarks/toggle", json={"routeId": 5})
    call("bookmarks", "GET", "/bookmarks")
    call("recent empty", "GET", "/recent-searches")

    def timeless(step, *args, **kwargs):
        body = call(step, *args, **kwargs)
        status = call.log[-1][1]
        call.log[-1] = (step, status, _no_times(call.log[-1][2]))
        return body

    timeless("add bad", "POST", "/recent-searches", json={})
    timeless("add blank", "POST", "/recent-searches", json={"term": "   "})
    timeless("add one", "POST", "/recent-searches", json={"term": "  Fever   clinic "})
    timeless("add two", "POST", "/recent-searches", json={"term": "x-ray"})
    timeless("add repeat", "POST", "/recent-searches", json={"term": "fever CLINIC"})
    timeless("recent", "GET", "/recent-searches")
    timeless("delete unknown", "DELETE", "/recent-searches?term=nothing")
    timeless("delete one", "DELETE", "/recent-searches?term=%20X-RAY%20")
    timeless("delete long", "DELETE", "/recent-searches?term=" + "a" * 201)
    timeless("delete repeated", "DELETE", "/recent-searches?term=a&term=b")
    timeless("delete extra", "DELETE", "/recent-searches?other=1")
    timeless("delete all", "DELETE", "/recent-searches")
    call("forbidden", "GET", "/bookmarks", who="nobody")
    call("forbidden update", "DELETE", "/recent-searches", who="nobody")
    return [(s, code, scrub(body, {})) for s, code, body in call.log]


def _no_times(value):
    if isinstance(value, dict):
        return {k: _no_times(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_no_times(v) for v in value]
    if isinstance(value, str) and value[-1:] == "Z" and value[:2] == "20":
        return "<time>"
    return value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_navigation(results):
    for step in ("manifest", "bookmarks", "replace", "recent", "delete all"):
        assert results[step][0] == 200, (step, results[step])
    assert results["toggle on"][0] == 201 and results["add one"][0] == 201
    assert results["forbidden"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
