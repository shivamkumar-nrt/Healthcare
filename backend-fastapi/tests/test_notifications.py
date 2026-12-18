"""Notifications, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import re
import threading
import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.notifications.service import notifications_notices_service as notices
from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401

BASE = "/api/v1/notifications"
ALL = ("read", "update", "delete")


def _add(engine, clinic, title, kind="info", read=False, user="editor", created="2026-01-06"):
    with engine.begin() as c:
        return scenario._one(
            c, 'INSERT INTO notifications (title, message, type, "userId", "tenantId", "readAt",'
               ' "createdAt", "updatedAt", "entityType", "entityId") VALUES'
               " (:title, :m, :k, :u, :t, :r, :c, :c, 'thing', 'x')",
            title=title, m=f"about {title}", k=kind, u=clinic["users"][user], t=clinic["tenant"],
            r="2026-02-01 10:00:00" if read else None, c=created)


def _listen(client, headers, clinic, act):
    """Reads the stream, which closes when the token expires, while `act` runs."""
    short = scenario.headers(clinic, exp=int(time.time()) + 4) | {
        "x-tenant-subdomain": headers["x-tenant-subdomain"]}
    seen = {}

    def read():
        response = client.get(BASE + "/stream", headers=short)
        seen["status"] = response.status_code
        seen["type"] = response.headers.get("content-type", "").split(";")[0]
        seen["cache"] = response.headers.get("cache-control")
        seen["body"] = response.text

    thread = threading.Thread(target=read)
    thread.start()
    time.sleep(1)
    act()
    thread.join(20)
    events = []
    for block in seen.get("body", "").split("\n\n"):
        if block.startswith("event: "):
            name, data = block.split("\n", 1)
            data = json.loads(data.removeprefix("data: "))
            data["timestamp"] = "<time>"
            events.append([name.removeprefix("event: "), data])
    return [seen.get("status"), seen.get("type"), seen.get("cache"), events]


def run(client, engine):
    clinic = scenario.seed(engine, features=("administration.notifications",))
    other = scenario.seed(engine, features=("administration.notifications",))
    admin = seed_admin(engine, {"notification": ALL})
    for one in (clinic, other):
        grant(engine, one, {"notification": ALL})
    one = _add(engine, clinic, "Alpha", created="2026-01-01")
    two = _add(engine, clinic, "Beta", "warning", read=True, created="2026-01-02")
    _add(engine, clinic, "Gamma", "error", created="2026-01-03")
    theirs = _add(engine, clinic, "Colleague", user="reader")
    call = AdminRecorder(client, BASE, admin)
    me = scenario.headers(clinic)

    def tenant(step, method, path="", **kwargs):
        return call(step, method, path, who=me, **kwargs)

    tenant("list", "GET")
    tenant("list page", "GET", "?limit=2&page=2")
    tenant("list search", "GET", "?search=alph")
    tenant("list type", "GET", "?filter.type=$eq:warning")
    tenant("list unread", "GET", "?filter.readAt=$null&sortBy=title:ASC")
    tenant("list read", "GET", "?filter.readAt=$not:$null")
    tenant("list readAt eq", "GET", "?filter.readAt=$eq:2020-01-01")
    tenant("list message sort", "GET", "?sortBy=message:ASC")
    tenant("count", "GET", "/unread-count")
    tenant("read", "PATCH", f"/{one}/read")
    tenant("read again", "PATCH", f"/{one}/read")
    tenant("read already", "PATCH", f"/{two}/read")
    tenant("read colleague", "PATCH", f"/{theirs}/read")
    tenant("read missing", "PATCH", f"/{uuid.uuid4()}/read")
    tenant("read bad id", "PATCH", "/abc/read")
    call("read other clinic", "PATCH", f"/{one}/read", who=scenario.headers(other))
    call("delete other clinic", "DELETE", f"/{one}", who=scenario.headers(other))
    tenant("read all", "PATCH", "/read-all")
    tenant("read all again", "PATCH", "/read-all")
    tenant("count after", "GET", "/unread-count")
    tenant("delete", "DELETE", f"/{two}")
    tenant("delete again", "DELETE", f"/{two}")
    tenant("delete colleague", "DELETE", f"/{theirs}")
    tenant("list after", "GET")
    for step, method, path in (("list", "GET", ""), ("count", "GET", "/unread-count"),
                               ("stream", "GET", "/stream"), ("read all", "PATCH", "/read-all"),
                               ("read", "PATCH", f"/{one}/read"), ("delete", "DELETE", f"/{one}")):
        call(f"forbidden {step}", method, path, who=scenario.headers(clinic, "nobody"))
    call("admin list", "GET")
    call("admin count", "GET", "/unread-count")
    call("no token", "GET", who={"x-tenant-subdomain": clinic["slug"]})
    call("foreign subdomain", "GET", who=scenario.headers(clinic, subdomain=other["slug"]))

    fresh = _add(engine, clinic, "Delta", created="2026-01-04")
    last = _add(engine, clinic, "Epsilon", created="2026-01-05")

    def change():
        client.patch(f"{BASE}/{fresh}/read", headers=me)
        client.delete(f"{BASE}/{fresh}", headers=me)
        client.patch(f"{BASE}/read-all", headers=me)

    names = {clinic["tenant"]: "<tenant>", clinic["users"]["editor"]: "<editor>",
             fresh: "<fresh>", last: "<last>", one: "<one>", two: "<two>"}
    call.log.append(("stream", 0, scrub(_listen(client, me, clinic, change), names)))
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "entityId"::text, "oldData", "newData"'
                       ' FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt"',
        t=clinic["tenant"])))
    call.log.append(("table", 0, rows(
        engine, names, 'SELECT title, "readAt" IS NULL, "deletedAt" IS NULL,'
                       ' "updatedAt" = "createdAt" FROM notifications WHERE "tenantId" = :t'
                       " ORDER BY title", t=clinic["tenant"])))
    return [(s, code, scrub(body, names)) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_notifications(results):
    for step in ("list", "list unread", "count", "read", "read all", "delete", "admin list"):
        assert results[step][0] == 200, (step, results[step])
    assert results["list"][1]["data"], results["list"]
    assert results["forbidden stream"][0] == 403 and results["read colleague"][0] == 404
    status, kind, cache, events = results["stream"][1]
    assert status == 200 and kind == "text/event-stream" and cache == "no-cache, no-transform"
    assert [e[1].get("reason") for e in events] == [None, "read", "deleted", "read_all"], events


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_producers(app):  # noqa: F811
    """The notices other modules raise. No route drives them, so FastAPI only."""
    engine = app.state.engine
    clinic = scenario.seed(engine, features=("administration.notifications",))
    admin = seed_admin(engine, {})
    grant(engine, clinic, {"pharmacy.dispensing": ("issue",), "pharmacy.inventory": ("stock",)})
    grant(engine, clinic, {"patient.registration": ("create",)}, kind="reader")
    tenant, editor, reader = (clinic["tenant"], clinic["users"]["editor"],
                              clinic["users"]["reader"])
    with engine.begin() as c:
        c.execute(text("UPDATE roles SET name = 'Director' WHERE id ="
                       ' (SELECT "roleId" FROM users WHERE id = :u)'), {"u": editor})
        c.execute(text("UPDATE roles SET name = 'Senior Doctor' WHERE id ="
                       ' (SELECT "roleId" FROM users WHERE id = :u)'), {"u": reader})
        branch = scenario._one(
            c, 'INSERT INTO branches ("tenantId", name, code) VALUES (:t, \'B\', :c)',
            t=tenant, c=uuid.uuid4().hex[:8])

    def got(kind, user=None):
        with engine.connect() as c:
            return [dict(r) for r in c.execute(text(
                'SELECT title, message, type, "actionLabel", "actionUrl", "userId"::text AS u'
                ' FROM notifications WHERE "entityType" = :k AND "deletedAt" IS NULL AND'
                ' "tenantId" = :t ORDER BY title, "userId"'),
                {"k": kind, "t": user or tenant}).mappings()]

    entity = str(uuid.uuid4())
    notices.tenant_registered(engine, tenant, "Acme")
    assert got("tenant_lifecycle_registered", admin["tenant"])
    notices.support_ticket(engine, "status_changed", tenant, entity, "T-1", "Broken",
                           [editor, editor], "in_progress")
    assert [n["message"] for n in got("support_ticket_status_changed")] == [
        "Ticket status changed to in progress"]
    notices.support_ticket_admins(engine, "created", entity, "T-1", "Broken")
    assert got("support_ticket_created", admin["tenant"])[0]["title"] == "New Ticket T-1"
    notices.notify_staff(engine, tenant, "support_ticket_updated", title="S", message="m",
                         entity_type="staff", entity_id=entity, user_ids=[reader],
                         directors=True, branch_id=branch, actor_id=None,
                         broadcast_excludes_doctors=True, include_actor=False)
    notices.notify_tenant_users(engine, tenant, [editor, None, editor], title="U", message="m",
                                entity_type="users", entity_id=entity)
    assert len(got("users")) == 1
    notices.prescription_reorder(engine, tenant, "p1", "Asha", entity, ["A", "", "B"])
    reorder = {n["u"]: n for n in got("prescription_reorder")}
    assert reorder[editor]["actionLabel"] == "Open Rx queue"
    assert reorder[reader]["actionUrl"] == "/patients/all-patients/p1"
    assert reorder[reader]["message"] == "Asha asked to reorder A, B."
    notices.pharmacy_online_order(engine, tenant, entity, "R-1", 1, "delivery")
    assert got("pharmacy_online_order")[0]["message"] == "R-1: 1 item for home delivery."
    notices.pharmacy_stock_alert(engine, tenant, entity, "M 1&", "Med", "Out of Stock", 0, 5, "")
    assert notices.pharmacy_alert(
        engine, tenant, "pharmacy_low_stock", title="P", message="m", entity_type="alert",
        entity_id=entity, action_url=None,
        permission_slugs=["tenant:pharmacy.inventory:stock"]) == {"recipients": 1}
    assert notices.mark_entity_read(engine, editor, "users", entity) == 1
    assert notices.mark_entity_read(engine, editor, "users", entity) == 0
