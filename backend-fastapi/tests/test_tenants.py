"""Platform-admin tenants, alone and against NestJS. Setup: see test_tax_rates.py."""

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


def run(client, engine):
    admin = seed_admin(engine, {"tenant": ("create", "read", "update", "delete")})
    tag = uuid.uuid4().hex[:8]
    slug, renamed = f"new-{tag}", f"moved-{tag}"
    with engine.begin() as c:
        plans = []
        for kind, active in (("Basic", True), ("Pro", True), ("Old", False)):
            plan = scenario._one(
                c, 'INSERT INTO plans (name, "isActive", "durationOptions", "storageLimitGb")'
                   " VALUES (:n, :a, CAST(:d AS jsonb), 5)",
                n=f"{kind} {tag}", a=active,
                d=json.dumps([{"durationMonths": 1, "pricePerMonth": 99.99},
                              {"durationMonths": 12, "pricePerMonth": 1000.125}]))
            c.execute(text('INSERT INTO plan_features ("planId", "featureId")'
                           " SELECT :p, id FROM features WHERE \"deletedAt\" IS NULL"
                           " ORDER BY slug LIMIT 3"), {"p": plan})
            plans.append(plan)
    basic, pro, old = plans
    names = {tag: "<tag>"}
    call = AdminRecorder(client, "/api/v1/tenants", admin)
    base = {"tenantName": f"  Clinic {tag} ", "slug": slug, "planId": basic,
            "contactName": " Asha   Devi Rao ", "contactEmail": f"Owner-{tag}@Example.test",
            "contactPhone": " 9876543210 ", "billingEmail": f"Bill-{tag}@example.test",
            "industry": " Health ", "country": "India", "notes": "  ",
            "subscriptionDurationMonths": "12", "subscriptionPaymentStatus": "pending_payment"}

    call("slug free", "GET", f"/slug-availability?slug={slug}", who={})
    call("slug reserved", "GET", "/slug-availability?slug=admin", who={})
    for label, query in (("missing", ""), ("upper", "?slug=AB"), ("short", "?slug=a"),
                         ("extra", f"?slug={slug}&x=1"), ("twice", "?slug=ab&slug=cd")):
        call(f"slug {label}", "GET", f"/slug-availability{query}", who={})
    for label, body in {
        "empty": {},
        "types": {"tenantName": 1, "slug": "A B", "planId": "x", "contactName": "a",
                  "contactEmail": "no", "contactPhone": "1" * 21, "billingEmail": 5,
                  "industry": "i" * 81, "country": 1, "notes": 1,
                  "subscriptionDurationMonths": 0.5, "subscriptionPaymentStatus": "free", "z": 1},
        "months text": {**base, "subscriptionDurationMonths": "abc"},
    }.items():
        call(f"validation {label}", "POST", "/create", json=body)
    call("reserved", "POST", "/create", json={**base, "slug": "www"})
    call("inactive plan", "POST", "/create", json={**base, "planId": old})
    call("unknown plan", "POST", "/create", json={**base, "planId": str(uuid.uuid4())})
    call("bad duration", "POST", "/create", json={**base, "subscriptionDurationMonths": 3})
    created = call("create", "POST", "/create", json=base)
    tenant = created["data"]["tenant"]["id"]
    call("slug taken", "GET", f"/slug-availability?slug={slug}", who={})
    call("duplicate slug", "POST", "/create", json=base)
    for table, sql in {
        "roles": 'SELECT r.name, r.description, r.scope::text, r."isPrimary", (SELECT array_agg('
                 'p.slug ORDER BY p.slug) FROM role_permissions rp JOIN permissions p ON p.id ='
                 ' rp."permissionId" WHERE rp."roleId" = r.id) FROM roles r'
                 ' WHERE r."tenantId" = :t ORDER BY r.name',
        "branch": 'SELECT name, code, type::text, country, email, phone, "managerName",'
                  ' "isPrimary", "isActive" FROM branches WHERE "tenantId" = :t',
        "gateway": 'SELECT "razorpayEnabled", "razorpayTestMode", "razorpayPublishableKey" = \'\''
                   ' FROM payment_gateway_settings WHERE "tenantId" = :t',
        "subscription": 'SELECT status::text, "paymentStatus"::text, "autoRenew", "durationMonths",'
                        ' "billingCycle"::text, "pricePerMonth"::text, "subtotalAmount"::text,'
                        ' "taxAmount"::text, "totalAmount"::text, currency, "paymentProvider"::text,'
                        ' "paymentMethod"::text, ("endDate"::date - "startDate"::date),'
                        ' "entitlementSnapshot" - \'capturedAt\' - \'planId\''
                        ' FROM subscriptions WHERE "tenantId" = :t',
        "invoice": 'SELECT description, amount::text, status::text, "invoiceNumber" FROM'
                   ' subscription_invoices WHERE "tenantId" = :t',
        "users": 'SELECT u.email, u."userType"::text, u."isActive", u."mustChangePassword",'
                 ' u."isTenantOwner", p."firstName", p."lastName", p."phoneNumber" FROM users u'
                 ' JOIN user_profiles p ON p."userId" = u.id WHERE u."tenantId" = :t',
        "otp": "SELECT purpose, \"isUsed\", length(code) FROM otps WHERE \"userId\" IN"
               ' (SELECT id FROM users WHERE "tenantId" = :t)',
    }.items():
        call.log.append((f"db {table}", 0, rows(engine, names, sql, t=tenant)))
    call.log.append(("masters", 0, rows(
        engine, names, "SELECT (SELECT count(*) FROM system_diagnosis_master),"
                       " (SELECT count(*) FROM system_allergy_master)")))

    call("list", "GET", f"?search=%20{tag}%20")
    call("list filtered", "GET", "?filter.profile.country=$eq:India&filter.status=$eq:pending_payment"
                                 f"&sortBy=name:ASC&search={tag}&limit=1")
    call("list long search", "GET", "?search=" + "a" * 101)
    call("options", "GET", f"/options?search={tag}")
    call("options bad", "GET", "/options?foo=1")
    call("get", "GET", f"/{tenant}")
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("get bad id", "GET", "/abc")
    call("forbidden", "GET", f"/{tenant}", who="nobody")
    clinic = scenario.seed(engine)
    call("tenant user", "GET", who=scenario.headers(clinic))

    with engine.begin() as c:
        staff = c.execute(text('SELECT id FROM users WHERE "tenantId" = :t'), {"t": tenant}).scalar()
        c.execute(text('INSERT INTO user_sessions ("userId", "tenantId", "userType", "expiresAt",'
                       ' "lastSeenAt") VALUES (:u, :t, \'TENANT\', now() + interval \'1 day\','
                       " '2026-01-02T03:04:05Z')"), {"u": staff, "t": tenant})
        other = scenario._one(c, 'INSERT INTO users (email, password, "userType", "tenantId")'
                                 " VALUES (:e, 'x', 'TENANT', :t)",
                              e=f"second-{tag}@example.test", t=tenant)
    call("get active", "GET", f"/{tenant}")
    call("update bad", "PUT", f"/{tenant}", json={"status": "s" * 21, "planId": "1", "x": 1})
    call("update bad id", "PUT", "/abc", json={"x": 1})
    call("update missing", "PUT", f"/{uuid.uuid4()}", json={"tenantName": "No"})
    call("update reserved", "PUT", f"/{tenant}", json={"slug": "admin"})
    call("update null name", "PUT", f"/{tenant}", json={"tenantName": None})
    call("update bad plan", "PUT", f"/{tenant}", json={"planId": str(uuid.uuid4())})
    call("update email taken", "PUT", f"/{tenant}", json={"contactEmail": f"second-{tag}@example.test"})
    call("update same", "PUT", f"/{tenant}", json={"slug": slug})
    call("update", "PUT", f"/{tenant}", json={
        "tenantName": " Renamed ", "slug": renamed, "planId": pro, "status": "active",
        "contactName": "Solo", "contactEmail": f"NEW-{tag}@example.test", "contactPhone": " 1 ",
        "billingEmail": f"B2-{tag}@example.test", "industry": "I2", "country": "C2", "notes": "n"})
    call("suspend", "PUT", f"/{tenant}", json={"status": "suspended"})
    call("delete bad id", "DELETE", "/abc")
    call("delete", "DELETE", f"/{tenant}")
    call("delete again", "DELETE", f"/{tenant}")
    call("get deleted", "GET", f"/{tenant}")
    call("list deleted", "GET", f"?filter.status=$eq:deleted&search={tag}")
    call("deleted slug", "PUT", f"/{clinic['tenant']}", json={"slug": renamed})
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" - \'capturedAt\''
                       ' FROM activity_logs WHERE "actorUserId" = :a'
                       ' ORDER BY "createdAt", "entityType", "newData"->>\'name\'',
        a=admin["users"]["director"])))
    call.log.append(("notices", 0, rows(
        engine, names, 'SELECT title, message, type::text, "entityType", "actionUrl" FROM'
                       ' notifications WHERE "tenantId" = :t ORDER BY message', t=tenant)))
    cleaned = [(step, status, scrub(body, names)) for step, status, body in call.log]
    for _, _, body in cleaned:  # snapshot time inside journalled entitlements
        _drop(body, "capturedAt")
    return cleaned


def _drop(value, key):
    if isinstance(value, dict):
        value.pop(key, None)
    for child in value.values() if isinstance(value, dict) else value if isinstance(value, list) else []:
        _drop(child, key)


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_tenants(results):
    assert results["create"][0] == 201, results["create"]
    for step in ("list", "options", "get", "update", "suspend", "delete", "list deleted"):
        assert results[step][0] == 200, (step, results[step])
    assert results["forbidden"][0] == 403 and results["tenant user"][0] == 403
    assert results["get missing"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
