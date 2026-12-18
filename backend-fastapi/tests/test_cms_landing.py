"""CMS landing page and menus, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences, director_clinic
from tests.platform_admin import rows, scrub, seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete")
NOTHING = "01890000-0000-7000-8000-000000000000"
BASE = "/api/v1/cms"


def run(client, engine):
    clinic = director_clinic(engine, "cms_page", GRANTS, ("administration.cms",))
    other = director_clinic(engine, "cms_page", GRANTS, ("administration.cms",))
    unplanned = director_clinic(engine, "cms_page", GRANTS)
    platform = seed_admin(engine, {"cms_page": GRANTS})
    me = scenario.headers(clinic, "director")
    admin = scenario.headers(platform, "director", type="ADMIN")
    public = {"x-tenant-subdomain": clinic["slug"]}
    names = {clinic["slug"]: "<slug>"}
    log = []

    def call(step, method, path, who=me, **kwargs):
        response = client.request(method, BASE + path, headers=who, **kwargs)
        body = response.json()
        log.append((step, response.status_code, scrub(body, names)))
        return body

    call("public before", "GET", "/landing/public", who=public)
    call("public nav before", "GET", "/navigation/public", who=public)
    call("public by host", "GET", "/landing/public",
         who={"host": f"{clinic['slug']}.klinivate.com"})
    call("public unknown", "GET", "/landing/public",
         who={"x-tenant-subdomain": f"none-{uuid.uuid4().hex[:8]}"})
    call("public nav unknown", "GET", "/navigation/public",
         who={"x-tenant-subdomain": f"none-{uuid.uuid4().hex[:8]}"})
    landing = call("landing", "GET", "/landing")["data"]["sections"]
    call("landing again", "GET", "/landing")
    navigation = call("navigation", "GET", "/navigation")["data"]["items"]
    hero = landing[0]["content"]

    call("content none", "PATCH", "/landing/sections/hero", json={})
    call("content string", "PATCH", "/landing/sections/hero", json={"content": "x", "y": 1})
    call("content array", "PATCH", "/landing/sections/hero", json={"content": []})
    call("content bad key and body", "PATCH", "/landing/sections/nope", json={"zz": 1})
    call("content bad key", "PATCH", "/landing/sections/nope", json={"content": {}})
    for label, content in {
        "missing": {}, "blank": {**hero, "badge": "  "}, "stats": {**hero, "stats": 1},
        "stat items": {**hero, "stats": [1]},
    }.items():
        call(f"hero {label}", "PATCH", "/landing/sections/hero", json={"content": content})
    call("hero same", "PATCH", "/landing/sections/hero", json={"content": hero})
    call("hero change", "PATCH", "/landing/sections/hero",
         json={"content": {**hero, "title": "Hi", "extra": {"n": 1}, "stats": [[], {}]}})
    call("services", "PATCH", "/landing/sections/services",
         json={"content": {"badge": "a", "title": "b", "description": "c", "items": []}})
    call("doctors bad", "PATCH", "/landing/sections/doctors",
         json={"content": {"badge": "a", "title": "b", "featuredDoctorIds": None}})
    call("doctors", "PATCH", "/landing/sections/doctors",
         json={"content": {"badge": "a", "title": "b"}})
    for key, content in {"about": {"sectionBadge": "a", "title": "b"},
                         "testimonials": {"badge": "a", "title": "b", "items": {}},
                         "cta": {"title": "a", "subtitle": "b", "ctaPrimary": "c",
                                 "ctaSecondary": "d"}}.items():
        call(f"{key} bad", "PATCH", f"/landing/sections/{key}", json={"content": content})

    call("visibility bad", "PATCH", "/landing/sections/cta/visibility", json={"enabled": "no"})
    call("visibility empty", "PATCH", "/landing/sections/cta/visibility", json={})
    call("visibility key", "PATCH", "/landing/sections/x/visibility", json={"enabled": True})
    call("visibility", "PATCH", "/landing/sections/cta/visibility", json={"enabled": False})

    for label, body in {
        "empty": {}, "string": {"items": "x"}, "item": {"items": [1]},
        "fields": {"items": [{"sectionKey": "zz", "sortOrder": 0, "q": 1}]},
        "big": {"items": [{"sectionKey": "hero", "sortOrder": 1}] * 21},
    }.items():
        call(f"order {label}", "PATCH", "/landing/sections/order", json=body)
    call("order", "PATCH", "/landing/sections/order", json={"items": [
        {"sectionKey": "hero", "sortOrder": 50}, {"sectionKey": "about", "sortOrder": 7}]})
    call("public after", "GET", "/landing/public", who=public)

    item = {"area": "header", "label": " Blog ", "url": " /blog ", "linkType": "internal"}
    call("item empty", "POST", "/navigation/items", json={})
    call("item types", "POST", "/navigation/items", json={
        "area": "x", "label": 1, "url": 2, "linkType": "y", "sortOrder": 1.5, "enabled": "a",
        "openInNewTab": 1, "z": 1})
    for label, change in {"label": {"label": " "}, "url": {"url": "  "},
                          "internal": {"url": "blog"},
                          "external": {"linkType": "external", "url": "ftp://x"},
                          "long": {"label": "x" * 81}}.items():
        call(f"item {label}", "POST", "/navigation/items", json={**item, **change})
    made = call("item", "POST", "/navigation/items", json=item)["data"]["id"]
    call("item external made", "POST", "/navigation/items", json={
        **item, "linkType": "external", "url": "HTTPS://example.test/a", "sortOrder": 9,
        "enabled": False})
    change = {**item, "label": "News", "sortOrder": 3, "openInNewTab": True}
    call("update", "PATCH", f"/navigation/items/{made}", json=change)
    call("update same", "PATCH", f"/navigation/items/{made}", json=change)
    call("update missing", "PATCH", f"/navigation/items/{NOTHING}", json=change)
    call("update bad id", "PATCH", "/navigation/items/abc", json=change)
    call("update bad id and body", "PATCH", "/navigation/items/abc", json={"zz": 1})
    call("update foreign", "PATCH", f"/navigation/items/{made}",
         who=scenario.headers(other, "director"), json=change)
    call("reorder bad", "PATCH", "/navigation/items/order", json={"items": [{"id": 1}]})
    first = next(i for i in navigation if i["area"] == "header" and i["label"] == "Home")
    call("reorder", "PATCH", "/navigation/items/order", json={"items": [
        {"id": first["id"], "sortOrder": 999}, {"id": NOTHING, "sortOrder": 2}]})
    call("delete foreign", "DELETE", f"/navigation/items/{made}",
         who=scenario.headers(other, "director"))
    call("delete", "DELETE", f"/navigation/items/{made}")
    call("delete again", "DELETE", f"/navigation/items/{made}")
    call("delete bad id", "DELETE", "/navigation/items/abc")
    call("public nav after", "GET", "/navigation/public", who=public)

    call("admin landing", "GET", "/landing", who=admin)
    call("admin nav", "GET", "/navigation", who=admin)
    call("admin visibility", "PATCH", "/landing/sections/cta/visibility", who=admin,
         json={"enabled": False})
    paths = [("GET", "/landing"), ("GET", "/navigation"), ("PATCH", "/landing/sections/order"),
             ("PATCH", "/landing/sections/hero"), ("PATCH", "/landing/sections/hero/visibility"),
             ("POST", "/navigation/items"), ("PATCH", "/navigation/items/order"),
             ("PATCH", f"/navigation/items/{NOTHING}"), ("DELETE", f"/navigation/items/{NOTHING}")]
    for method, path in paths:
        call(f"nobody {method} {path}", method, path, who=scenario.headers(clinic, "nobody"))
        call(f"no plan {method} {path}", method, path,
             who=scenario.headers(unplanned, "director"))
    call("wrong subdomain", "GET", "/landing",
         who={**me, "x-tenant-subdomain": other["slug"]})
    call("anonymous", "GET", "/landing", who={})

    journal = rows(engine, names,
                   'SELECT action::text, "entityType", "actorNamespace"::text, "oldData",'
                   ' "newData" FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", id',
                   t=clinic["tenant"])
    log.append(("journal", 0, json.loads(json.dumps(journal))))
    log.append(("stored", 0, rows(
        engine, names,
        'SELECT area, label, url, "sortOrder", enabled, "openInNewTab", "deletedAt" IS NOT NULL,'
        ' "updatedAt" > "createdAt" FROM cms_navigation_items WHERE "tenantId" = :t'
        " ORDER BY area, \"sortOrder\", label", t=clinic["tenant"])))
    log.append(("sections stored", 0, rows(
        engine, names,
        'SELECT "sectionKey", enabled, "sortOrder", "updatedAt" > "createdAt"'
        ' FROM cms_landing_sections WHERE "tenantId" = :t ORDER BY "sectionKey"',
        t=clinic["tenant"])))
    return log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_cms_landing(results):
    for step in ("public before", "landing", "navigation", "hero change", "visibility", "order",
                 "update", "reorder", "delete", "admin landing", "admin nav"):
        assert results[step][0] == 200, (step, results[step])
    assert results["item"][0] == 201
    assert results["public unknown"][1]["data"] is None
    assert results["nobody GET /landing"][0] == 403
    assert results["no plan GET /landing"][0] == 403
    assert results["update foreign"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
