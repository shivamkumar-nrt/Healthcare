"""Plans, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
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


def _tidy(value):
    """Feature order within a plan is whatever the join returns; snapshot times differ."""
    if isinstance(value, dict):
        return {k: sorted(v, key=lambda f: f["slug"]) if k == "features" and isinstance(v, list)
                else _tidy(v) for k, v in value.items() if k != "capturedAt"}
    return [_tidy(v) for v in value] if isinstance(value, list) else value


def run(client, engine):
    admin = seed_admin(engine, {"plan": ("create", "read", "update", "delete")})
    clinic = scenario.seed(engine)
    tag = uuid.uuid4().hex[:8]
    names = {tag: "<tag>", clinic["slug"].removeprefix("clinic-"): "<clinic>"}
    with engine.begin() as c:
        features = [str(v) for v in c.execute(text(
            'SELECT id FROM features WHERE "deletedAt" IS NULL AND "isActive" ORDER BY slug LIMIT 4')
        ).scalars()]
    call = AdminRecorder(client, "/api/v1", admin)
    base = {"name": f"  Gold {tag} ", "description": " d ", "basePrice": 99.5, "usersLimit": 5,
            "featureIds": features[:2] + features[:1], "popularFeatures": [" a ", "a", " "],
            "durationOptions": [{"durationMonths": 1, "pricePerMonth": 99.0},
                                {"durationMonths": 12, "pricePerMonth": 80.25}]}
    for label, body in {
        "empty": {},
        "types": {"name": 1, "description": 1, "type": "t" * 31, "isActive": "y",
                  "assignedTenantId": "x", "billingCycle": 1, "basePrice": -1, "usersLimit": 1.5,
                  "branchesLimit": -2, "storageLimitGb": 0, "aiCreditsIncluded": "1",
                  "color": "red", "featureIds": "x", "popularFeatures": [1],
                  "durationOptions": "x", "totalSubscriptions": -1, "totalRevenue": "a", "q": 1},
        "nested": {**base, "durationOptions": [{"durationMonths": 0, "pricePerMonth": -1, "z": 1}]},
        "nested scalar": {**base, "durationOptions": [1]},
        "storage": {**base, "storageLimitGb": 0},
    }.items():
        call(f"validation {label}", "POST", "/plans", json=body)
    call("twice", "POST", "/plans", json={**base, "durationOptions": [base["durationOptions"][0]] * 2})
    call("unknown feature", "POST", "/plans", json={**base, "featureIds": [str(uuid.uuid4())]})
    call("custom without tenant", "POST", "/plans", json={**base, "type": "custom"})
    call("custom for platform", "POST", "/plans",
         json={**base, "type": "custom", "assignedTenantId": admin["tenant"]})
    created = call("create", "POST", "/plans", json=base)
    plan = created["data"]["id"]
    custom = call("create custom", "POST", "/plans", json={
        "name": f"Own {tag}", "type": " custom ", "assignedTenantId": clinic["tenant"],
        "isActive": False})["data"]["id"]
    call("duplicate", "POST", "/plans", json=base)
    with engine.begin() as c:
        c.execute(text('UPDATE subscriptions SET "planId" = :p, "entitlementSnapshot" = NULL'
                       ' WHERE "tenantId" = :t'), {"p": plan, "t": clinic["tenant"]})

    def snapshot(step):
        call.log.append((step, 0, rows(
            engine, names, "SELECT \"entitlementSnapshot\" - 'capturedAt' - 'planId' FROM"
                           ' subscriptions WHERE "tenantId" = :t', t=clinic["tenant"])))

    call("list", "GET", f"/plans?search={tag}&sortBy=name:ASC")
    call("list filtered", "GET", f"/plans?search={tag}&filter.isActive=$eq:false&limit=1")
    call("get", "GET", f"/plans/{plan}")
    call("get custom", "GET", f"/plans/{custom}")
    call("get missing", "GET", f"/plans/{uuid.uuid4()}")
    call("get bad id", "GET", "/plans/abc")
    call("forbidden", "GET", f"/plans/{plan}", who="nobody")
    call("tenant user", "GET", "/plans", who=scenario.headers(clinic))
    public = client.get("/api/v1/plans/public", headers={"x-tenant-subdomain": "admin"})
    onboarding = client.get("/api/v1/onboarding/plans", headers={"x-tenant-subdomain": "admin"})
    for step, response in (("public", public), ("onboarding", onboarding)):
        body = response.json()
        # Ties in price make the cut-off order unstable, so only shape and prices compare.
        call.log.append((step, response.status_code, {
            "message": body["message"], "keys": sorted(body["data"][0]),
            "prices": sorted(p["basePrice"] for p in body["data"])}))
    call("update bad", "PUT", f"/plans/{plan}", json={"name": "a", "applyToExistingSubscribers": 1})
    call("update missing", "PUT", f"/plans/{uuid.uuid4()}", json={"name": "Nope"})
    call("update null name", "PUT", f"/plans/{plan}", json={"name": None})
    call("update duplicate", "PUT", f"/plans/{plan}", json={"name": f"Own {tag}"})
    call("update freeze", "PUT", f"/plans/{plan}", json={"featureIds": features[1:2]})
    snapshot("frozen")
    call("update apply", "PUT", f"/plans/{plan}", json={
        "featureIds": features[1:4], "usersLimit": 9, "applyToExistingSubscribers": True})
    snapshot("applied")
    call("update remove", "PUT", f"/plans/{plan}", json={
        "featureIds": features[3:4], "removeFromExistingSubscribers": True, "name": f"Gold2 {tag}"})
    snapshot("removed")
    call("update to custom", "PUT", f"/plans/{plan}", json={"type": "custom"})
    call("assign", "PUT", f"/plans/{plan}", json={
        "type": "custom", "assignedTenantId": clinic["tenant"], "description": "", "storageLimitGb": 3,
        "basePrice": 10, "color": "#abc", "durationOptions": []})
    call("back to standard", "PUT", f"/plans/{plan}", json={"type": "Standard"})
    call("delete", "DELETE", f"/plans/{custom}")
    call("delete again", "DELETE", f"/plans/{custom}")
    call("name of deleted", "POST", "/plans", json={"name": f"Own {tag}"})
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "actorUserId" = :a ORDER BY "createdAt"',
        a=admin["users"]["director"])))
    with engine.begin() as c:  # keep the public list small for later runs
        c.execute(text('UPDATE plans SET "deletedAt" = now() WHERE name LIKE :n'), {"n": f"%{tag}%"})
    return [(s, code, _tidy(scrub(body, names))) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_plans(results):
    assert results["create"][0] == 201, results["create"]
    for step in ("list", "get", "update apply", "update remove", "delete", "public", "onboarding"):
        assert results[step][0] == 200, (step, results[step])
    assert results["forbidden"][0] == 403 and results["tenant user"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
