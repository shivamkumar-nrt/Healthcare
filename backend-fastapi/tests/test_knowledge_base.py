"""Knowledge base, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def _numbered(value):
    """Article numbers come from a sequence shared by both runs."""
    if isinstance(value, dict):
        return {k: _numbered(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_numbered(v) for v in value]
    if isinstance(value, str):
        value = re.sub(r"director-[0-9a-f]{10}@", "director@", value)
        return re.sub(r"KB-\d{6}", "KB-<n>", value)
    return value


def run(client, engine):
    admin = seed_admin(engine, {"knowledge_base": ("create", "read", "update", "delete")})
    clinic = scenario.seed(engine, features=("support_ticket",))
    unplanned = scenario.seed(engine, features=())
    for one in (clinic, unplanned):
        grant(engine, one, {"knowledge_base": ("read",)})
    tag = uuid.uuid4().hex[:8]
    names = {tag: "<tag>"}
    call = AdminRecorder(client, "/api/v1/knowledge-base", admin)
    tenant = scenario.headers(clinic)
    base = {"title": f"  Guide {tag} ", "excerpt": " Short ", "content": " Long text ",
            "category": "billing"}

    call("validation empty", "POST", json={})
    call("validation types", "POST", json={"title": 1, "excerpt": "a", "content": 2, "category": "x",
                                           "status": "y", "tags": "t", "q": 1})
    call("validation long", "POST", json={**base, "title": "t" * 201, "excerpt": "e" * 501,
                                          "tags": ["x" * 61, 5]})
    call("blank", "POST", json={**base, "content": "   "})
    draft = call("create draft", "POST", json={**base, "tags": [" a ", "a", "", "b"],
                                              "status": None})["data"]["id"]
    live = call("create live", "POST", json={**base, "title": f"Live {tag}", "status": "published",
                                             "category": "technical"})["data"]["id"]

    call("list admin", "GET", f"?search={tag}&sortBy=title:ASC")
    call("list filtered", "GET",
         f"?search={tag}&filter.category=$in:technical,billing&filter.status=published&limit=1")
    call("list tenant", "GET", f"?search={tag}", who=tenant)
    call("list unplanned", "GET", who=scenario.headers(unplanned))
    call("get", "GET", f"/{draft}")
    call("tenant get published", "GET", f"/{live}", who=tenant)
    call("tenant get draft", "GET", f"/{draft}", who=tenant)
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("get bad id", "GET", "/abc")
    call("feedback validation", "POST", f"/{live}/feedback", json={})
    call("feedback yes", "POST", f"/{live}/feedback", json={"helpful": True}, who=tenant)
    call("feedback no", "POST", f"/{live}/feedback", json={"helpful": False})
    call("feedback draft", "POST", f"/{draft}/feedback", json={"helpful": True}, who=tenant)

    call("update", "PUT", f"/{draft}", json={"title": " Renamed ", "status": "published"})
    call("update same", "PUT", f"/{draft}", json={})
    call("update nulls", "PUT", f"/{draft}", json={"title": None, "tags": None})
    call("update invalid", "PUT", f"/{draft}", json={"category": "no", "title": "a"})
    call("update blank", "PUT", f"/{draft}", json={"excerpt": "  "})
    call("update missing", "PUT", f"/{uuid.uuid4()}", json={})
    call("tenant create", "POST", json=base, who=tenant)
    call("tenant update", "PUT", f"/{draft}", json={}, who=tenant)
    call("tenant delete", "DELETE", f"/{draft}", who=tenant)
    call("forbidden", "GET", who="nobody")
    call("forbidden create", "POST", json=base, who="nobody")
    call("delete", "DELETE", f"/{draft}")
    call("delete again", "DELETE", f"/{draft}")
    call("delete live", "DELETE", f"/{live}")
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "tenantId" = :t ORDER BY "createdAt"', t=admin["tenant"])))
    return [(s, code, _numbered(scrub(body, names))) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_knowledge_base(results):
    for step in ("list admin", "list filtered", "list tenant", "get", "tenant get published",
                 "update", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["list tenant"][1]["data"], results["list tenant"]
    assert results["feedback yes"][0] == 201 and results["tenant get draft"][0] == 404
    assert results["forbidden"][0] == 403 and results["list unplanned"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
