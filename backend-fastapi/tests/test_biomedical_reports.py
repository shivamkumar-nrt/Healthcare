"""Biomedical dashboard and reports, against NestJS. Setup: see test_tax_rates.py.

Tickets and visits sit at fixed past instants so that the figures do not move with the clock.
"""

import os
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.biomedical_seed import clinic, person, refusals
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def day(offset: int) -> str:
    return str(date.today() + timedelta(days=offset))


def at(d: int, h: int = 9, m: int = 0) -> datetime:
    return datetime(2025, 3, d, h, m)


def run(client, engine):
    s = clinic(client, engine)
    other = clinic(client, engine)
    nothing = str(uuid.uuid4())
    branch, annex = s.ids["branch"], s.ids["annex"]
    person(s, "reporter", "Rex", "Report", "tenant:biomedical.reports:read")
    person(s, "reader", "Rea", "Der", "tenant:biomedical.equipment:read")
    person(s, "engineer", "Eli", "Engineer", "tenant:biomedical.ticket:manage")
    person(s, "maint", "Mia", "Maint", "tenant:biomedical.maintenance:manage")
    person(s, "raiser", "Rita", "Raise", "tenant:biomedical.ticket:create")

    s("dashboard empty", "GET", "/dashboard")
    s("report empty", "GET", "/reports?from=2025-03-01&to=2025-03-31")
    timed = s.data("category", "POST", "/categories", json={
        "name": "Timed", "pmIntervalDays": 30, "calibrationIntervalDays": 100})["id"]
    plain = s.data("category plain", "POST", "/categories", json={"name": "Plain"})["id"]

    def item(step, name, cat=timed, where=branch, criticality="Normal", **more):
        return s.data(step, "POST", "/equipment", json={
            "branchId": where, "name": name, "categoryId": cat, "criticality": criticality,
            **more})

    e1 = item("equipment 1", "Ventilator", criticality="Critical", wardId=s.ids["ward"])
    e2 = item("equipment 2", "Defib", criticality="Critical")
    e3 = item("equipment 3", "Pump", cat=plain, wardId=s.ids["ward"])
    e4 = item("equipment 4", "Scanner", where=annex, wardId=s.ids["annex_ward"])
    e5 = item("equipment 5", "Scrap")
    s("condemn", "POST", f"/equipment/{e5['id']}/condemn", json={"reason": "scrapped"})
    s("breakdown", "POST", f"/equipment/{e2['id']}/status", json={"status": "Out of Service"})

    def ticket(key, equipment, number, status, priority, down, reported, resolved=None,
               minutes=None, where=branch, ward=None):
        return s.add("bme_tickets", tenantId=s.tenant, branchId=where, ticketNumber=number,
                     equipmentId=equipment["id"], wardId=ward, problem=f"Problem {key}",
                     priority=priority, status=status, equipmentDown=down,
                     reportedByUserId=s.director, reportedAt=reported, resolvedAt=resolved,
                     downtimeMinutes=minutes,
                     closedAt=resolved if status == "Closed" else None,
                     actionTaken="Fixed it" if status in ("Resolved", "Closed") else None,
                     cancelReason="Not needed" if status == "Cancelled" else None)

    ticket("a", e1, "BMT-900001", "Closed", "High", True, at(3, 8), at(3, 10), 120,
           ward=s.ids["ward"])
    ticket("b", e1, "BMT-900002", "Resolved", "Critical", True, at(10, 6), at(10, 7, 30), 90,
           ward=s.ids["ward"])
    ticket("c", e3, "BMT-900003", "Resolved", "Low", False, at(12), at(13))
    ticket("d", e3, "BMT-900004", "Cancelled", "Medium", True, at(14), None)
    ticket("e", e4, "BMT-900005", "Closed", "Medium", True, at(20, 22), at(21, 4), 360,
           where=annex, ward=s.ids["annex_ward"])
    ticket("f", e1, "BMT-900006", "Resolved", "High", True, at(31, 20), datetime(2025, 4, 1, 3), 400,
           ward=s.ids["ward"])
    ticket("g", e2, "BMT-900007", "In Progress", "Critical", True, at(18, 12), ward=None)
    ticket("h", e1, "BMT-900008", "Assigned", "High", False, at(25))

    plan = s.data("pm plan", "POST", "/pm", json={
        "equipmentId": e1["id"], "title": "Quarterly", "intervalDays": 30,
        "nextDueDate": day(3)})
    plan2 = s.data("pm plan 2", "POST", "/pm", json={
        "equipmentId": e4["id"], "title": "Annual", "intervalDays": 365, "nextDueDate": day(-4)})
    s.data("pm plan 3", "POST", "/pm", json={
        "equipmentId": e3["id"], "title": "Monthly", "intervalDays": 30, "nextDueDate": day(5)})
    s("pm visit", "POST", f"/pm/{plan['id']}/visits", json={
        "doneOn": "2025-03-05", "result": "Pass", "nextDueDate": day(2)})
    s("pm visit fail", "POST", f"/pm/{plan2['id']}/visits", json={
        "doneOn": "2025-03-20", "result": "Fail", "notes": "worn belt", "nextDueDate": day(-1)})
    s("calibration", "POST", "/calibrations", json={
        "equipmentId": e1["id"], "calibratedOn": "2025-03-07", "validUntil": day(40),
        "agencyName": "Lab", "result": "Pass"})
    s("calibration expired", "POST", "/calibrations", json={
        "equipmentId": e2["id"], "calibratedOn": "2025-03-08", "validUntil": day(-20),
        "agencyName": "Lab", "result": "Pass"})
    s("calibration failed", "POST", "/calibrations", json={
        "equipmentId": e4["id"], "calibratedOn": "2025-03-09", "validUntil": day(300),
        "agencyName": "Lab", "result": "Fail"})
    s("contract expiring", "POST", "/contracts", json={
        "equipmentId": e1["id"], "contractType": "AMC", "startDate": day(-300),
        "endDate": day(12)})
    s("contract active", "POST", "/contracts", json={
        "equipmentId": e4["id"], "contractType": "CMC", "startDate": day(-30),
        "endDate": day(300)})
    s("settings", "PUT", "/settings", json={"expiryAlertDays": 45, "pmDueSoonDays": 10})

    s.sql("UPDATE bme_equipment SET status = 'Breakdown', \"updatedAt\" = :at WHERE id = :e",
          e=e2["id"], at=at(18, 12))
    s("dashboard", "GET", "/dashboard")
    s("dashboard branch", "GET", f"/dashboard?branchId={annex}")
    s("dashboard empty branch filter", "GET", "/dashboard?branchId=")
    s("dashboard unknown branch", "GET", f"/dashboard?branchId={nothing}")
    s("dashboard foreign branch", "GET", f"/dashboard?branchId={other.ids['branch']}")
    s("dashboard bad", "GET", "/dashboard?branchId=1&from=x&to=y")
    s("dashboard junk", "GET", "/dashboard?zz=1")
    s("dashboard other clinic", "GET", "/dashboard", who=other.headers())
    s("dashboard active branch", "GET", "/dashboard",
      who={**s.headers(), "x-active-branch-id": annex})

    march = "from=2025-03-01&to=2025-03-31"
    s("report", "GET", f"/reports?{march}")
    s("report branch", "GET", f"/reports?{march}&branchId={annex}")
    s("report week", "GET", "/reports?from=2025-03-03&to=2025-03-09")
    s("report one day", "GET", "/reports?from=2025-03-10&to=2025-03-10")
    s("report spill", "GET", "/reports?from=2025-03-31&to=2025-04-02")
    s("report quiet", "GET", "/reports?from=2024-01-01&to=2024-01-31")
    s("report year", "GET", "/reports?from=2024-03-01&to=2025-02-28")
    s("report too long", "GET", "/reports?from=2024-01-01&to=2025-06-30")
    s("report reversed", "GET", "/reports?from=2025-03-10&to=2025-03-01")
    s("report bad", "GET", "/reports?from=x&to=2025/03/01&branchId=1")
    s("report time stamp", "GET", "/reports?from=2025-03-01T00:00:00Z&to=2025-03-31")
    s("report empty values", "GET", "/reports?from=&to=&branchId=")
    s("report unknown branch", "GET", f"/reports?{march}&branchId={nothing}")
    s("report foreign", "GET", f"/reports?{march}", who=other.headers())
    s("report junk", "GET", "/reports?zz=1")

    refusals(s, (("dashboard", "GET", "/dashboard"), ("report", "GET", "/reports")))
    for name in ("reporter", "reader", "engineer", "maint", "raiser"):
        s(f"{name} dashboard", "GET", "/dashboard", who=name)
        s(f"{name} report", "GET", f"/reports?{march}", who=name)

    s.table("tickets stored", 'SELECT "ticketNumber", status, "downtimeMinutes" FROM bme_tickets'
                              ' WHERE "tenantId" = :t ORDER BY "ticketNumber"')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("dashboard empty", "report empty", "dashboard", "dashboard branch", "report",
                 "report branch", "report week", "report one day", "report spill",
                 "report quiet", "report year", "reporter report", "engineer report",
                 "maint report", "reader dashboard", "engineer dashboard"):
        assert results[step][0] == 200, (step, results[step])
    assert results["reader report"][0] == 403
    assert results["raiser dashboard"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
