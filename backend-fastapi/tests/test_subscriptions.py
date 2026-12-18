"""Subscriptions and add-ons, alone and against NestJS. Setup: see test_tax_rates.py."""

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
    admin = seed_admin(engine, {"tenant": ("read", "update"),
                                "add_on": ("read", "create", "update", "delete")})
    clinic = scenario.seed(engine)
    tag = uuid.uuid4().hex[:8]
    ctag = clinic["slug"].removeprefix("clinic-")
    names = {tag: "<tag>", ctag: "<clinic>"}
    with engine.begin() as c:
        sub = str(c.execute(text('SELECT id FROM subscriptions WHERE "tenantId" = :t'),
                            {"t": clinic["tenant"]}).scalar())
        c.execute(text(
            'UPDATE subscriptions SET "subtotalAmount" = 1200, "totalAmount" = 1416,'
            ' "nextBillingDate" = now() - interval \'2 days\', "paymentStatus" = \'pending\''
            " WHERE id = :s"), {"s": sub})
        invoices = [scenario._one(
            c, 'INSERT INTO subscription_invoices ("tenantId", "subscriptionId", "invoiceNumber",'
               ' "invoiceDate", description, amount, status) VALUES (:t, :s, :n, :d, :x, :a, :st)',
            t=clinic["tenant"], s=sub, n=f"INV-{tag}-{i}", d=f"2026-0{i}-01 10:00:00",
            x=f"Plan {i}", a=100.5 * i, st="paid" if i < 3 else "pending") for i in (1, 2, 3)]
        # Someone in the clinic who hears about subscription events and account changes.
        role = scenario._one(c, "INSERT INTO roles (name, \"tenantId\") VALUES ('Director', :t)",
                             t=clinic["tenant"])
        permission = c.execute(text(
            "SELECT id FROM permissions WHERE slug = 'tenant:subscription:access'")).scalar()
        permission = permission or scenario._one(
            c, 'INSERT INTO permissions (slug, permission, "user", feature) VALUES'
               " ('tenant:subscription:access', 'access', 'tenant', 'subscription')")
        c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                  {"r": role, "p": permission})
        scenario._one(c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                         " VALUES (:e, 'x', 'TENANT', :t, :r)",
                      e=f"boss-{tag}@example.test", t=clinic["tenant"], r=role)
    call = AdminRecorder(client, "/api/v1/subscriptions", admin)
    call("list", "GET", f"?search={ctag}&sortBy=tenant.name:ASC")
    call("list filtered", "GET", f"?filter.tenantId=$eq:{clinic['tenant']}&filter.status=$in:active,x")
    call("get", "GET", f"/{sub}")
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("get bad id", "GET", "/abc")
    call("forbidden", "GET", who="nobody")
    call("tenant user", "GET", who=scenario.headers(clinic))
    call("invoices", "GET", f"/{sub}/invoices")
    for step, path in (("pdf", f"/{sub}/invoices/{invoices[0]}/pdf"),
                       ("pdf missing", f"/{sub}/invoices/{uuid.uuid4()}/pdf")):
        response = client.get("/api/v1/subscriptions" + path,
                              headers=scenario.headers(admin, "director", type="ADMIN"))
        ok = response.status_code == 200
        call.log.append((step, response.status_code, [
            response.headers.get("content-type"), response.headers.get("content-disposition"),
            response.content[:4].decode()] if ok else response.json()))
    base = {"slug": f"sms-{tag}", "name": f" SMS {tag} ", "description": " Texts ",
            "category": "Comms", "icon": "bell", "pricePerMonth": 199.999, "sortOrder": 2}
    for label, body in {
        "empty": {}, "types": {"slug": "A_B", "name": "a", "description": 1, "category": "c" * 81,
                               "icon": 1, "pricePerMonth": -1, "billingCycle": "b" * 31,
                               "isActive": 1, "sortOrder": 1.5, "x": 1},
    }.items():
        call(f"validation {label}", "POST", "/add-ons/catalog", json=body)
    item = call("create", "POST", "/add-ons/catalog", json=base)["data"]["id"]
    call("create second", "POST", "/add-ons/catalog",
         json={**base, "slug": f"wa-{tag}", "name": f"Zed {tag}", "isActive": False,
               "billingCycle": " ", "sortOrder": 1})
    call("duplicate", "POST", "/add-ons/catalog", json=base)
    call("catalog", "GET", f"/add-ons/catalog?search=%20{tag}%20")
    call("catalog inactive", "GET", f"/add-ons/catalog?search={tag}&status=Inactive")
    call("catalog get", "GET", f"/add-ons/catalog/{item}")
    call("catalog missing", "GET", f"/add-ons/catalog/{uuid.uuid4()}")
    call("update bad", "PATCH", f"/add-ons/catalog/{item}", json={"slug": "no", "name": "a"})
    call("update null", "PATCH", f"/add-ons/catalog/{item}", json={"name": None})
    call("update", "PATCH", f"/add-ons/catalog/{item}",
         json={"name": " New ", "pricePerMonth": 5, "billingCycle": "yearly", "isActive": True})
    call("toggle bad", "PATCH", f"/{sub}/add-ons/sms-{tag}", json={"usagePercent": 101})
    call("toggle unknown", "PATCH", f"/{sub}/add-ons/nothing", json={"enabled": True})
    call("toggle missing sub", "PATCH", f"/{uuid.uuid4()}/add-ons/sms-{tag}", json={"enabled": True})

    def mine(step, method, path, **kwargs):
        response = client.request(method, "/api/v1/subscriptions" + path,
                                  headers=scenario.headers(admin, "director", type="ADMIN"), **kwargs)
        body = response.json()
        if response.status_code == 200:  # other runs' add-ons share the catalogue
            body["data"] = [r for r in body["data"] if tag in r["slug"]]
        call.log.append((step, response.status_code, body))

    mine("toggle on", "PATCH", f"/{sub}/add-ons/sms-{tag}",
         json={"enabled": True, "usageLabel": " 5 of 10 ", "usagePercent": 50})
    mine("toggle keep", "PATCH", f"/{sub}/add-ons/sms-{tag}", json={"enabled": True})
    mine("toggle off", "PATCH", f"/{sub}/add-ons/sms-{tag}", json={"enabled": False,
                                                                    "usageLabel": None})
    mine("tenant add-ons", "GET", f"/{sub}/add-ons")
    call("deactivate", "DELETE", f"/add-ons/catalog/{item}")
    call("deactivate missing", "DELETE", f"/add-ons/catalog/{uuid.uuid4()}")
    call("cancel", "PATCH", f"/{sub}/cancel")
    call("cancel again", "PATCH", f"/{sub}/cancel")
    call("cancel missing", "PATCH", f"/{uuid.uuid4()}/cancel")
    call.log.append(("notices", 0, rows(
        engine, {**names, sub: "<sub>"},
        'SELECT title, message, type::text, "entityType", "actionLabel", "actionUrl", "readAt"'
        ' FROM notifications WHERE "tenantId" = :t ORDER BY title, message', t=clinic["tenant"])))
    call.log.append(("admin notices", 0, rows(
        engine, {**names, sub: "<sub>"},
        'SELECT title, "actionUrl" FROM notifications WHERE "tenantId" = :t ORDER BY title',
        t=admin["tenant"])))
    with engine.begin() as c:  # hide this run's catalogue rows from later runs
        c.execute(text('UPDATE subscription_add_on_catalog SET "deletedAt" = now()'
                       " WHERE slug LIKE :s"), {"s": f"%{tag}"})
    return [(s, code, _tidy(scrub(body, names))) for s, code, body in call.log]


def _tidy(value):
    """Due dates are relative to each run's clock."""
    if isinstance(value, dict):
        return {k: "<date>" if k in ("startDate", "endDate", "nextBillingDate", "createdDate")
                else _tidy(v) for k, v in value.items()}
    return [_tidy(v) for v in value] if isinstance(value, list) else value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_subscriptions(results):
    for step in ("list", "get", "invoices", "pdf", "catalog", "catalog get", "update", "toggle on",
                 "tenant add-ons", "deactivate", "cancel"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create"][0] == 201
    assert results["forbidden"][0] == 403 and results["tenant user"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
