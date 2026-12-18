"""AI usage reports and prices, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.ai_usage.service.ai_usage_record_service import record_usage
from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def _event(clinic, tag, **more):
    now = datetime.now(UTC) - timedelta(days=1)
    return {
        "tenantId": clinic["tenant"], "userId": clinic["users"]["editor"], "userType": "TENANT",
        "feature": "scribe", "purpose": "appointment_intake", "sourceModule": "appointments",
        "provider": f"prov-{tag}", "model": "m1", "operation": "generate",
        "appointmentId": str(uuid.uuid4()), "patientId": str(uuid.uuid4()),
        "inputTokens": 1200, "outputTokens": 300, "status": "success",
        "startedAt": now, "completedAt": now + timedelta(milliseconds=1500), **more}


def run(client, engine):
    admin = seed_admin(engine, {"ai_usage": ("read", "update")})
    clinic = scenario.seed(engine, features=("support_ticket",))
    grant(engine, clinic, {"ai_usage": ("read",)})
    tag = uuid.uuid4().hex[:8]
    provider = f"prov-{tag}"
    names = {tag: "<tag>", clinic["slug"].split("-")[1]: "<clinic>"}
    call = AdminRecorder(client, "/api/v1", admin)
    tenant = scenario.headers(clinic)
    mine = f"provider={provider}"
    price = {"provider": f" {provider} ", "model": "m1", "purpose": "default",
             "currency": " inr ", "inputTokenRatePerMillion": "100",
             "outputTokenRatePerMillion": 200, "fixedRequestCharge": 0.5}

    def priced():
        with engine.connect() as c:
            return [str(v) for v in c.execute(text(
                "SELECT id FROM ai_model_pricing WHERE provider = :p ORDER BY model, purpose"),
                {"p": provider}).scalars()]

    call("create validation", "POST", "/admin/ai-usage/pricing", json={})
    call("create types", "POST", "/admin/ai-usage/pricing", json={
        "provider": 1, "model": 2, "purpose": 3, "currency": 4, "inputTokenRatePerMillion": "a",
        "outputTokenRatePerMillion": -1, "fixedRequestCharge": None, "isActive": "yes", "x": 1})
    call("create", "POST", "/admin/ai-usage/pricing", json=price)
    call("create again", "POST", "/admin/ai-usage/pricing",
         json={**price, "fixedRequestCharge": 1, "isActive": True})
    with engine.begin() as c:
        c.execute(text(
            "INSERT INTO ai_model_pricing (provider, model, purpose) VALUES (:p, 'm2', 'a'),"
            " (:p, 'm2', 'b')"), {"p": provider})
    call("create new purpose", "POST", "/admin/ai-usage/pricing",
         json={**price, "model": "m2", "purpose": "c"})
    one = priced()[0]
    listed = call("pricing list", "GET", "/admin/ai-usage/pricing")
    # The price list is shared by every run, so only this run's rows are compared.
    where, code, _ = call.log[-1]
    call.log[-1] = (where, code, [r for r in listed["data"] if r["provider"] == provider])
    call("update", "PATCH", f"/admin/ai-usage/pricing/{one}",
         json={"currency": "usd", "inputTokenRatePerMillion": "3.5", "isActive": "true"})
    call("update off", "PATCH", f"/admin/ai-usage/pricing/{one}", json={"isActive": "no"})
    call("update empty", "PATCH", f"/admin/ai-usage/pricing/{one}", json={})
    call("update invalid", "PATCH", f"/admin/ai-usage/pricing/{one}",
         json={"currency": 1, "fixedRequestCharge": -2, "model": "z"})
    call("update null", "PATCH", f"/admin/ai-usage/pricing/{one}", json={"currency": None})
    call("update missing", "PATCH", f"/admin/ai-usage/pricing/{uuid.uuid4()}", json={})
    call("update bad id", "PATCH", "/admin/ai-usage/pricing/abc", json={})
    call("price back on", "POST", "/admin/ai-usage/pricing", json=price)

    assert record_usage(engine, _event(clinic, tag))
    assert record_usage(engine, _event(
        clinic, tag, model="m2", feature="rag", purpose="rag_context", status="failed",
        errorCode="bad code!", inputTokens=10, fileMimeType="audio/wav", fileSizeBytes=12,
        audioInputSeconds=1.5, requestCount=3))

    for side, path, kwargs in (("tenant", "/ai-usage", {"who": tenant}),
                               ("admin", "/admin/ai-usage", {})):
        call(f"{side} summary", "GET", f"{path}/summary?{mine}", **kwargs)
        call(f"{side} summary tenant", "GET",
             f"{path}/summary?{mine}&tenantId={clinic['tenant']}&period=weekly", **kwargs)
        call(f"{side} summary filtered", "GET",
             f"{path}/summary?{mine}&model=m1&purpose=appointment_intake&period=daily", **kwargs)
        call(f"{side} events", "GET", f"{path}/events?{mine}", **kwargs)
        call(f"{side} events paged", "GET", f"{path}/events?{mine}&limit=1&page=2", **kwargs)
        call(f"{side} events range", "GET",
             f"{path}/events?{mine}&from=2020-01-01&to=2020-02-01", **kwargs)
        call(f"{side} invalid", "GET",
             f"{path}/summary?period=x&page=0&limit=101&tenantId=1&junk=1", **kwargs)
        call(f"{side} bad date", "GET", f"{path}/summary?from=abc", **kwargs)
    call("admin tenant missing", "GET", f"/admin/ai-usage/summary?tenantId={uuid.uuid4()}")
    call("admin events tenant missing", "GET",
         f"/admin/ai-usage/events?tenantId={uuid.uuid4()}")
    call("tenant on admin", "GET", "/admin/ai-usage/pricing", who=tenant)
    call("admin on tenant", "GET", "/ai-usage/summary")
    call("forbidden", "GET", "/admin/ai-usage/pricing", who="nobody")
    call("forbidden update", "POST", "/admin/ai-usage/pricing", json=price, who="nobody")
    call.log.append(("state", 0, rows(
        engine, names, 'SELECT model, purpose, currency, "inputTokenRatePerMillion"::text,'
                       ' "fixedRequestCharge"::text, "isActive" FROM ai_model_pricing'
                       " WHERE provider = :p ORDER BY model, purpose", p=provider)))
    call.log.append(("recorded", 0, rows(
        engine, names, 'SELECT "totalCharge"::text, "durationMs", "errorCode",'
                       ' "requestCount" FROM ai_usage_events WHERE provider = :p ORDER BY model',
        p=provider)))
    with engine.begin() as c:
        c.execute(text("DELETE FROM ai_model_pricing WHERE provider = :p"), {"p": provider})
    return [(s, code, scrub(body, names)) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_ai_usage(results):
    for step in ("pricing list", "update", "tenant summary", "tenant events", "admin summary",
                 "admin events"):
        assert results[step][0] == 200, (step, results[step])
    assert results["tenant events"][1]["data"]["totalItems"] == 2
    assert results["admin events"][1]["data"]["items"][0]["patientId"] is None
    assert results["create"][0] == 201 and results["forbidden"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
