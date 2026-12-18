"""Feature catalogue, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def run(client, engine):
    admin = seed_admin(engine, {"feature": ("read", "update")})
    clinic = scenario.seed(engine)
    tag = uuid.uuid4().hex[:8]
    names = {tag: "<tag>"}
    with engine.begin() as c:
        feature = scenario._one(
            c, 'INSERT INTO features ("featureId", slug, title, description, category) VALUES'
               " (gen_random_uuid(), :s, :t, 'Desc', 'clinical')", s=f"f-{tag}", t=f"Title {tag}")
    call = AdminRecorder(client, "/api/v1", admin)
    call("categories", "GET", "/features/categories")
    call("list", "GET", f"/features?search={tag}")
    call("list category", "GET",
         f"/features?search={tag}&filter.category=$in:clinical,x&filter.isActive=$eq:true&sortBy=slug:DESC")
    call("list none", "GET", "/features?search=zzzznothing")
    call("validation types", "PUT", f"/features/{feature}",
         json={"title": 1, "description": "a", "extra": 1})
    call("validation long", "PUT", f"/features/{feature}", json={"title": "t" * 121})
    call("update", "PUT", f"/features/{feature}",
         json={"title": f"  New {tag} ", "description": " Other "})
    call("same again", "PUT", f"/features/{feature}", json={"title": f"New {tag}"})
    call("empty", "PUT", f"/features/{feature}", json={})
    call("null title", "PUT", f"/features/{feature}", json={"title": None})
    call("missing", "PUT", f"/features/{uuid.uuid4()}", json={"title": "Nope"})
    call("bad id", "PUT", "/features/abc", json={"title": "Nope"})
    call("forbidden", "GET", "/features", who="nobody")
    call("forbidden update", "PUT", f"/features/{feature}", who="nobody", json={})
    call("tenant user", "GET", "/features/categories", who=scenario.headers(clinic))
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "actorUserId" = :a ORDER BY "createdAt"',
        a=admin["users"]["director"])))
    with engine.begin() as c:
        c.execute(text("DELETE FROM features WHERE id = :i"), {"i": feature})
    return [(s, code, scrub(body, names)) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_features(results):
    for step in ("categories", "list", "list category", "update"):
        assert results[step][0] == 200, (step, results[step])
    assert results["list"][1]["data"], results["list"]
    assert results["forbidden"][0] == 403 and results["tenant user"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
