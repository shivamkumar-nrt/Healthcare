"""Platform overview, alone and against NestJS. Setup: see test_tax_rates.py. Both servers
read the same rows, because the figures cover every tenant in the database."""

import json
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.platform_admin import seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401

PATH = "/api/v1/dashboard/overview"


def _subscriptions(engine):
    """One subscription per kind of activity, dated around now."""
    kinds = (
        ("overdue", "active", "pending", "now() - interval '3 days'", "now() - interval '2 days'"),
        ("cancelled", "cancelled", "paid", "now() - interval '3 days'", "now() + interval '9 days'"),
        ("renewal", "active", "paid", "now() - interval '40 days'", "now() + interval '9 days'"),
        ("fresh", "active", "paid", "now()", "now() + interval '30 days'"),
    )
    with engine.begin() as c:
        plan = scenario._one(
            c, "INSERT INTO plans (name, color) VALUES (:n, '#123456')", n=f"Dash {uuid.uuid4().hex[:8]}")
        for index, (name, status, paid, created, billing) in enumerate(kinds):
            tag = uuid.uuid4().hex[:8]
            tenant = scenario._one(
                c, "INSERT INTO tenants (name, type, slug, status) VALUES (:n, 'clinic', :s,"
                   " 'active')", n=f"{name} {tag}", s=f"dash-{tag}")
            c.execute(text(
                'INSERT INTO subscriptions ("subscriptionId", "tenantId", "planId", status, "paymentStatus",'
                ' "startDate", "endDate", "nextBillingDate", "totalAmount", "durationMonths",'
                ' "createdAt", "updatedAt") VALUES (:code, :t, :p, :status, :paid,'
                " now() - interval '50 days', now() + interval '50 days',"
                f" {billing}, :amount, 3, {created}, now() + interval '{index + 3000} days')"),
                {"code": f"DASH-{tag}", "t": tenant, "p": plan, "status": status, "paid": paid,
                 "amount": 900000 + index})


def _call(client, headers):
    response = client.get(PATH, headers=headers)
    body = response.json()
    if body.get("data"):
        body["data"]["generatedAt"] = "<time>"
    return response.status_code, body


def run(client, engine, admin, clinic):
    log = []
    for step, headers in (
        ("overview", scenario.headers(admin, "director", type="ADMIN")),
        ("forbidden", scenario.headers(admin, "nobody", type="ADMIN")),
        ("tenant", scenario.headers(clinic)),
        ("anonymous", {"x-tenant-subdomain": "admin"}),
    ):
        status, body = _call(client, headers)
        log.append((step, status, body))
    return log


@pytest.fixture(scope="module")
def world(app):  # noqa: F811
    admin = seed_admin(app.state.engine, {"tenant": ("read",)})
    clinic = scenario.seed(app.state.engine)
    _subscriptions(app.state.engine)
    return admin, clinic


@pytest.fixture(scope="module")
def results(app, world):  # noqa: F811
    client = TestClient(app, raise_server_exceptions=False)
    return run(client, app.state.engine, *world)


def test_dashboard(results):
    steps = {step: (status, body) for step, status, body in results}
    status, body = steps["overview"]
    assert status == 200, body
    assert len(body["data"]["revenueTrend"]) == 6 and body["data"]["topTenants"]
    assert steps["forbidden"][0] == 403 and steps["tenant"][0] == 403
    assert steps["anonymous"][0] == 401


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, world, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine, *world)
    report = differences(theirs, {step: (status, body) for step, status, body in results})
    assert not report, report
    data = results[0][2]["data"]
    print(json.dumps({k: data[k] for k in ("recentActivity", "stats", "topTenants")}))
