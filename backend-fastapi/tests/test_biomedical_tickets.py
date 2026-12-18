"""Biomedical complaint tickets and their notices, against NestJS. Setup: see test_tax_rates.py."""

import os
import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.biomedical_seed import clinic, person, refusals
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

RAISE = "tenant:biomedical.ticket:create"
MANAGE = "tenant:biomedical.ticket:manage"


def run(client, engine):
    s = clinic(client, engine)
    other = clinic(client, engine)
    nothing = str(uuid.uuid4())
    branch, annex = s.ids["branch"], s.ids["annex"]
    person(s, "raiser", "Rita", "Raise", RAISE)
    person(s, "raiser2", "Ravi", "Raise", RAISE)
    person(s, "engineer", "Eli", "Engineer", MANAGE, "tenant:biomedical.equipment:read")
    person(s, "plain", "Pat", "Plain", "tenant:biomedical.equipment:read")
    person(s, "maint", "Mia", "Maint", "tenant:biomedical.maintenance:manage")

    cat = s.data("category", "POST", "/categories", json={"name": "Kit"})["id"]
    vendor = s.data("vendor", "POST", "/vendors", json={"name": "Service Co"})["id"]
    gone = s.data("vendor gone", "POST", "/vendors", json={"name": "Gone Co"})["id"]
    s("vendor retire", "PATCH", f"/vendors/{gone}/active", json={"isActive": False})

    def item(step, name, where=branch, criticality="Normal"):
        return s.data(step, "POST", "/equipment", json={
            "branchId": where, "name": name, "categoryId": cat, "criticality": criticality})

    e1 = item("equipment 1", "Ventilator", criticality="Critical")
    e2 = item("equipment 2", "Pump")
    e3 = item("equipment 3", "Scanner", where=annex)
    e4 = item("equipment 4", "Scrap")
    s("condemn", "POST", f"/equipment/{e4['id']}/condemn", json={"reason": "scrapped"})

    T = "/tickets"
    s("assignees", "GET", f"{T}/assignees")
    s("assignees raiser", "GET", f"{T}/assignees", who="raiser")
    s("list first", "GET", T)
    ticket = {"equipmentId": e1["id"], "problem": "  Alarm keeps ringing ", "priority": "High",
              "equipmentDown": False}
    for label, body in {
        "empty": {}, "types": {"equipmentId": 1, "problem": 2, "priority": "Urgent",
                               "equipmentDown": "yes"},
        "short": {**ticket, "problem": "abc"}, "long": {**ticket, "problem": "p" * 1001},
        "extra": {**ticket, "zz": 1}, "unknown": {**ticket, "equipmentId": nothing},
        "condemned": {**ticket, "equipmentId": e4["id"]},
    }.items():
        s(f"create invalid {label}", "POST", T, json=body)
    s("create foreign", "POST", T, json=ticket, who=other.headers())
    t1 = s.data("create", "POST", T, json=ticket, who="raiser")
    t2 = s.data("create down", "POST", T, json={
        "equipmentId": e1["id"], "problem": "Totally dead", "priority": "Critical",
        "equipmentDown": True}, who="raiser")
    t3 = s.data("create annex", "POST", T, json={
        "equipmentId": e3["id"], "problem": "Image noise", "priority": "Low",
        "equipmentDown": True})
    t4 = s.data("create medium", "POST", T, json={
        "equipmentId": e2["id"], "problem": "Screen flickers", "priority": "Medium",
        "equipmentDown": False}, who="raiser2")
    s("create manager", "POST", T, json={**ticket, "equipmentId": e2["id"]}, who="engineer")
    s("equipment breakdown", "GET", f"/equipment/{e1['id']}")

    s("get bad id", "GET", f"{T}/abc")
    s("get unknown", "GET", f"{T}/{nothing}")
    s("get foreign", "GET", f"{T}/{t1['id']}", who=other.headers())
    s("get", "GET", f"{T}/{t1['id']}")
    s("get raiser", "GET", f"{T}/{t1['id']}", who="raiser")
    for label, query in {
        "open": "", "all": "?status=all", "open word": "?status=open", "assigned": "?status=Assigned",
        "closed": "?status=Closed", "priority": "?priority=Critical", "mine": "?mine=true",
        "mine false": "?mine=false", "equipment": f"?equipmentId={e2['id']}",
        "branch": f"?branchId={annex}", "page": "?status=all&page=2&limit=2",
        "out": "?status=all&page=9&limit=2", "empty": "?branchId=&status=&priority=",
        "bad": "?branchId=1&equipmentId=2&status=x&priority=y&mine=maybe&page=0&limit=101",
        "junk": "?zz=1",
    }.items():
        s(f"list {label}", "GET", f"{T}{query}")
    s("list mine raiser", "GET", f"{T}?mine=true", who="raiser")
    s("list reader", "GET", T, who="plain")
    s("list foreign", "GET", T, who=other.headers())

    note = {"assignedToUserId": s.ids["engineer"], "note": " please check "}
    s("assign bad id and body", "POST", f"{T}/abc/assign", json={"vendorId": 1})
    s("assign bad id", "POST", f"{T}/abc/assign", json=note)
    s("assign body", "POST", f"{T}/{t1['id']}/assign", json={"assignedToUserId": "x", "note": 1})
    s("assign nobody", "POST", f"{T}/{t1['id']}/assign", json={})
    s("assign unknown", "POST", f"{T}/{nothing}/assign", json=note)
    s("assign foreign", "POST", f"{T}/{t1['id']}/assign", json=note, who=other.headers())
    s("assign plain person", "POST", f"{T}/{t1['id']}/assign",
      json={"assignedToUserId": s.ids["plain"]})
    s("assign unknown person", "POST", f"{T}/{t1['id']}/assign",
      json={"assignedToUserId": nothing})
    s("assign unknown vendor", "POST", f"{T}/{t1['id']}/assign", json={"vendorId": nothing})
    s("assign raiser denied", "POST", f"{T}/{t1['id']}/assign", json=note, who="raiser")
    s("assign", "POST", f"{T}/{t1['id']}/assign", json=note)
    s("assign vendor", "POST", f"{T}/{t2['id']}/assign", json={"vendorId": vendor})
    s("assign retired vendor", "POST", f"{T}/{t3['id']}/assign", json={"vendorId": gone})
    s("assign again", "POST", f"{T}/{t1['id']}/assign",
      json={"assignedToUserId": s.ids["director"], "vendorId": vendor})

    s("start bad id and body", "POST", f"{T}/abc/start", json={"note": 1})
    s("start bad id", "POST", f"{T}/abc/start", json={})
    s("start unknown", "POST", f"{T}/{nothing}/start", json={})
    s("start foreign", "POST", f"{T}/{t1['id']}/start", json={}, who=other.headers())
    s("start long note", "POST", f"{T}/{t1['id']}/start", json={"note": "n" * 1001})
    s("start", "POST", f"{T}/{t1['id']}/start", json={"note": " on it "})
    s("start again", "POST", f"{T}/{t1['id']}/start", json={})
    s("close early", "POST", f"{T}/{t1['id']}/close", json={})
    s("start from open", "POST", f"{T}/{t4['id']}/start", json={})

    s("resolve bad id and body", "POST", f"{T}/abc/resolve", json={"actionTaken": "x"})
    s("resolve bad id", "POST", f"{T}/abc/resolve", json={"actionTaken": "replaced"})
    s("resolve empty", "POST", f"{T}/{t1['id']}/resolve", json={})
    s("resolve short", "POST", f"{T}/{t1['id']}/resolve", json={"actionTaken": " ab "})
    s("resolve long", "POST", f"{T}/{t1['id']}/resolve",
      json={"actionTaken": "a" * 1001, "rootCause": "r" * 1001})
    s("resolve unknown", "POST", f"{T}/{nothing}/resolve", json={"actionTaken": "replaced"})
    s("resolve", "POST", f"{T}/{t1['id']}/resolve",
      json={"actionTaken": " replaced probe ", "rootCause": " wear "})
    s("resolve down", "POST", f"{T}/{t2['id']}/resolve", json={"actionTaken": "swapped unit"})
    s("resolve again", "POST", f"{T}/{t1['id']}/resolve", json={"actionTaken": "again"})
    s("reopen", "POST", f"{T}/{t1['id']}/start", json={"note": "back"})
    s("resolve once more", "POST", f"{T}/{t1['id']}/resolve", json={"actionTaken": "fixed it"})
    s("equipment recovered", "GET", f"/equipment/{e1['id']}")
    s("close bad id and body", "POST", f"{T}/abc/close", json={"note": 1})
    s("close bad id", "POST", f"{T}/abc/close", json={})
    s("close unknown", "POST", f"{T}/{nothing}/close", json={})
    s("close", "POST", f"{T}/{t1['id']}/close", json={"note": " done "})
    s("close again", "POST", f"{T}/{t1['id']}/close", json={})
    s("closed start", "POST", f"{T}/{t1['id']}/start", json={})

    s("cancel bad id and body", "POST", f"{T}/abc/cancel", json={"reason": "x"})
    s("cancel bad id", "POST", f"{T}/abc/cancel", json={"reason": "duplicate"})
    s("cancel empty", "POST", f"{T}/{t4['id']}/cancel", json={})
    s("cancel short", "POST", f"{T}/{t4['id']}/cancel", json={"reason": "ab"})
    s("cancel unknown", "POST", f"{T}/{nothing}/cancel", json={"reason": "duplicate"})
    s("cancel by other raiser", "POST", f"{T}/{t4['id']}/cancel", json={"reason": "duplicate"},
      who="raiser")
    s("cancel assigned by raiser", "POST", f"{T}/{t3['id']}/cancel", json={"reason": "dup"},
      who="raiser")
    s("assign medium", "POST", f"{T}/{t4['id']}/assign", json=note)
    s("cancel after assign by raiser", "POST", f"{T}/{t4['id']}/cancel",
      json={"reason": "duplicate"}, who="raiser2")
    s("cancel", "POST", f"{T}/{t4['id']}/cancel", json={"reason": " duplicate "})
    s("cancel again", "POST", f"{T}/{t4['id']}/cancel", json={"reason": "duplicate"})
    t5 = s.data("create withdraw", "POST", T, json={
        "equipmentId": e2["id"], "problem": "Wrong item", "priority": "Low",
        "equipmentDown": False}, who="raiser2")
    s("withdraw", "POST", f"{T}/{t5['id']}/cancel", json={"reason": "wrong item"}, who="raiser2")
    s("cancel annex down", "POST", f"{T}/{t3['id']}/cancel", json={"reason": "not needed"})
    s("equipment annex", "GET", f"/equipment/{e3['id']}")
    s("list all after", "GET", f"{T}?status=all")
    s("list resolved", "GET", f"{T}?status=Closed")

    refusals(s, (("list", "GET", T), ("assignees", "GET", f"{T}/assignees"),
                 ("create", "POST", T), ("assign", "POST", f"{T}/abc/assign"),
                 ("cancel", "POST", f"{T}/abc/cancel")))
    s("maint list", "GET", T, who="maint")
    s("maint create", "POST", T, json=ticket, who="maint")
    s("plain create", "POST", T, json=ticket, who="plain")
    s("plain assignees", "GET", f"{T}/assignees", who="plain")
    s("plain start", "POST", f"{T}/{t1['id']}/start", json={}, who="plain")

    time.sleep(1)
    s.table("tickets stored", 'SELECT "ticketNumber", problem, priority, status, "equipmentDown",'
                              ' "assignedToUserId" IS NULL, "vendorId" IS NULL,'
                              ' "startedAt" IS NULL, "resolvedAt" IS NULL, "closedAt" IS NULL,'
                              ' "rootCause", "actionTaken", "downtimeMinutes" IS NULL,'
                              ' "cancelReason" FROM bme_tickets WHERE "tenantId" = :t'
                              ' ORDER BY "ticketNumber"')
    s.table("events stored", 'SELECT k."ticketNumber", e."fromStatus", e."toStatus", e.note'
                             ' FROM bme_ticket_events e JOIN bme_tickets k ON k.id ='
                             ' e."ticketId" WHERE e."tenantId" = :t ORDER BY'
                             ' k."ticketNumber", e.at, e.id')
    s.table("notices stored", 'SELECT n.title, n.message, n.type, n."entityType", n."actionLabel",'
                              ' n."actionUrl", p."firstName" FROM notifications n JOIN'
                              ' user_profiles p ON p."userId" = n."userId" WHERE'
                              ' n."tenantId" = :t ORDER BY n.title, p."firstName"')
    s.table("equipment states", 'SELECT "assetCode", status FROM bme_equipment WHERE'
                                ' "tenantId" = :t ORDER BY "assetCode"')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("assignees", "list first", "create", "create down", "create annex", "get",
                 "list all", "assign", "assign vendor", "start", "resolve", "resolve down",
                 "close", "cancel", "withdraw", "equipment breakdown", "list resolved"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
