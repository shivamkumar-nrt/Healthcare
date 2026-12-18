"""Announcements, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def run(client, engine):
    admin = seed_admin(engine, {"announcement": ("create", "read", "update", "delete")})
    clinic, other = scenario.seed(engine), scenario.seed(engine)
    fixed = {}  # ids default to UUIDv7; the broadcast list only accepts version 4
    with engine.begin() as c:
        for label, status in (("open", "active"), ("shut", "suspended")):
            fixed[label] = str(uuid.uuid4())
            c.exec_driver_sql(
                "INSERT INTO tenants (id, name, type, slug, status) VALUES"
                f" ('{fixed[label]}', 'Fixed', 'hospital', '{label}-{uuid.uuid4().hex[:10]}', '{status}')")
    tag = uuid.uuid4().hex[:8]
    names = {tag: "<tag>"}
    with engine.connect() as c:
        role = str(c.exec_driver_sql(
            f"SELECT \"roleId\" FROM users WHERE id = '{admin['users']['director']}'").scalar())
    call = AdminRecorder(client, "/api/v1/announcements", admin)
    base = {"title": f"  Hello {tag} ", "message": " Body ", "type": "critical", "status": "active",
            "audience": "all_users", "isPriority": True, "showOnLogin": False,
            "allowDismiss": True}
    later = {"startAt": "2030-01-02T10:00:00.000Z", "endAt": "2030-02-30"}

    call("validation empty", "POST", json={})
    call("validation types", "POST", json={
        "title": "x" * 161, "message": 1, "type": "a", "status": 1, "audience": None,
        "targetRoleIds": 5, "startAt": "soon", "endAt": 4, "isPriority": "y", "showOnLogin": 1,
        "allowDismiss": None, "q": 1})
    call("blank title", "POST", json={**base, "title": "   "})
    call("blank message", "POST", json={**base, "message": " "})
    call("scheduled without dates", "POST", json={**base, "status": "scheduled"})
    call("one date", "POST", json={**base, "startAt": "2030-01-01"})
    call("end first", "POST", json={**base, "startAt": "2030-01-02", "endAt": "2030-01-01"})
    call("week date", "POST", json={**base, "startAt": "2030-W01", "endAt": "2030-02-01"})
    call("no roles", "POST", json={**base, "audience": "specific_role"})
    call("foreign role", "POST",
         json={**base, "audience": "specific_role", "targetRoleIds": [str(uuid.uuid4())]})
    call("bad role id", "POST", json={**base, "audience": "specific_role", "targetRoleIds": "ab"})
    first = call("create", "POST", json={**base, **later, "targetRoleIds": ["ignored"]})["data"]["id"]
    second = call("create for role", "POST", json={
        **base, "title": f"Role {tag}", "type": "info", "status": "draft",
        "audience": "specific_role", "targetRoleIds": [role, role],
        "startAt": "2030-01-02T10:00", "endAt": "2030-01-03 11:30:00+05:30"})["data"]["id"]
    call("create admins", "POST", json={**base, **later, "title": f"Admins {tag}",
                                        "type": "warning", "audience": "admins"})
    call("create tenants", "POST", json={**base, **later, "title": f"Tenants {tag}",
                                         "audience": "tenants"})

    call("list", "GET", "?sortBy=title:ASC")
    call("list filtered", "GET", f"?search={tag}&filter.type=$in:critical,info&filter.isPriority=$eq:true"
                                 "&filter.status=active&sortBy=title:DESC&limit=1&page=2")
    call("get", "GET", f"/{first}")
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("get bad id", "GET", "/abc")

    call("update", "PUT", f"/{first}", json={"title": f" New {tag}", "isPriority": False})
    call("update same", "PUT", f"/{first}", json={})
    call("update null title", "PUT", f"/{first}", json={"title": None, "type": None})
    call("update invalid", "PUT", f"/{first}", json={"type": "x", "startAt": "no"})
    call("update end first", "PUT", f"/{first}", json={"endAt": "2000-01-01"})
    call("update clears roles", "PUT", f"/{second}", json={"targetRoleIds": None})
    call("update keeps roles", "PUT", f"/{second}", json={"message": "Changed"})
    call("update audience", "PUT", f"/{second}", json={"audience": "all_users"})
    call("update missing", "PUT", f"/{uuid.uuid4()}", json={})
    call("delete", "DELETE", f"/{second}")
    call("delete again", "DELETE", f"/{second}")

    call("broadcast empty", "POST", "/platform/broadcast", json={})
    call("broadcast selected empty", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants"})
    call("broadcast selected none", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants", "tenantIds": []})
    call("broadcast not v4", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants",
               "tenantIds": ["00000000-0000-0000-0000-000000000000", 1]})
    call("broadcast role", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "all_tenants", "audience": "specific_role"})
    call("broadcast unknown tenant", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants", "tenantIds": [str(uuid.uuid4())]})
    call("broadcast v7 id", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants", "tenantIds": [clinic["tenant"]]})
    call("broadcast suspended", "POST", "/platform/broadcast",
         json={**base, "deliveryScope": "selected_tenants", "tenantIds": [fixed["shut"]]})
    sent = call("broadcast selected", "POST", "/platform/broadcast", json={
        **base, **later, "deliveryScope": "selected_tenants",
        "tenantIds": [fixed["open"], fixed["open"]]})
    assert sent["data"]["tenantIds"] == [fixed["open"]], sent
    every = call("broadcast all", "POST", "/platform/broadcast",
                 json={**base, **later, "deliveryScope": "all_tenants", "audience": "admins"})
    assert every["data"]["createdCount"] == len(every["data"]["tenantIds"]) > 1, every
    step, code, body = call.log[-1]  # how many tenants exist differs between the two runs
    call.log[-1] = (step, code, {**body, "data": None})

    call("forbidden", "GET", who="nobody")
    call("forbidden create", "POST", who="nobody", json=base)
    call("forbidden broadcast", "POST", "/platform/broadcast", who="nobody", json={})
    call("tenant list", "GET", who=scenario.headers(clinic))
    call("tenant create", "POST", who=scenario.headers(clinic), json=base)
    call("tenant broadcast", "POST", "/platform/broadcast", who=scenario.headers(other), json={})
    call("no token", "GET", who={"x-tenant-subdomain": "admin"})

    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "actorUserId" = :a AND "tenantId" = :t ORDER BY "createdAt"',
        a=admin["users"]["director"], t=admin["tenant"])))
    call.log.append(("journal clinic", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "tenantId" = :t', t=fixed["open"])))
    for label, tenant in (("notices", admin["tenant"]), ("notices open", fixed["open"])):
        call.log.append((label, 0, rows(
            engine, names, 'SELECT title, message, type, "entityType", "actionLabel", "actionUrl",'
                           ' "readAt" IS NULL, "deletedAt" IS NULL FROM notifications'
                           ' WHERE "tenantId" = :t ORDER BY title, message', t=tenant)))
    return [(s, code, scrub(body, names)) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_announcements(results):
    for step in ("list", "list filtered", "get", "update", "delete"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("create", "create for role", "broadcast selected", "broadcast all"):
        assert results[step][0] == 201, (step, results[step])
    assert results["list"][1]["data"], results["list"]
    assert results["forbidden"][0] == 403 and results["tenant list"][0] == 403
    assert results["notices"][1] and results["journal clinic"][1]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
