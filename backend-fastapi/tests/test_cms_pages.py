"""CMS pages, alone and against NestJS. Setup: see test_tax_rates.py."""

import os

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete")


def run(client, engine):
    clinic = director_clinic(engine, "cms_page", GRANTS, ("administration.cms",))
    other = director_clinic(engine, "cms_page", GRANTS, ("administration.cms",))
    call = Recorder(client, "/api/v1/cms-pages", clinic,
                    names={clinic["users"]["director"]: "<director>"})
    with engine.connect() as c:
        email = c.execute(text("SELECT email FROM users WHERE id = :id"),
                          {"id": clinic["users"]["director"]}).scalar_one()
    call.names[email] = "<email>"
    page = {"title": " About ", "slug": "about-us", "content": " <p>Hello&nbsp;there  world</p> ",
            "metaTitle": " m ", "ogDescription": "   "}
    call("empty", "GET")
    call("create", "POST", json=page)
    call("create second", "POST", json={"title": "Terms", "slug": "terms", "content": "ok",
                                        "status": "published", "ogType": "blog"})
    call("duplicate slug", "POST", json=page)
    for label, body in {
        "empty": {}, "types": {"title": 1, "slug": "Bad Slug", "content": 2, "status": "x",
                               "featuredImage": 3},
        "long": {"title": "t" * 201, "slug": "s", "content": "c", "metaTitle": "m" * 61},
        "unknown": {**page, "tenantId": "z"}, "blank": {"title": "  ", "slug": "ab", "content": "cc"},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("list", "GET", "?sortBy=title:ASC&search=about&filter.status=$in:draft,published")
    with engine.connect() as c:
        first = str(c.execute(text('SELECT id FROM cms_pages WHERE "tenantId" = :t AND slug = :s'),
                              {"t": clinic["tenant"], "s": "about-us"}).scalar_one())
    call.ids["first"] = first
    call("get", "GET", f"/{first}")
    call("get foreign", "GET", f"/{first}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("update nothing", "PUT", f"/{first}", json={})
    call("update", "PUT", f"/{first}", json={"title": "Us", "metaTitle": "", "status": "published",
                                             "content": "one two three"})
    call("update null", "PUT", f"/{first}", json={"title": None, "slug": None})
    call("update clash", "PUT", f"/{first}", json={"slug": "terms"})
    call("needs permission", "GET", who="nobody")
    call("delete", "DELETE", f"/{first}")
    call("delete again", "DELETE", f"/{first}")
    call("reuse deleted slug", "POST", json=page)
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t AND "entityId" = :e ORDER BY "createdAt", id'),
            {"t": clinic["tenant"], "e": first}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_cms_pages(results):
    assert results["create"][0] == 201
    assert results["create"][1]["data"]["wordCount"] == 3
    assert results["duplicate slug"][0] == 409
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
