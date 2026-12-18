"""Biomedical PM plans, visits and calibrations, against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.biomedical_seed import clinic, refusals
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def day(offset: int) -> str:
    return str(date.today() + timedelta(days=offset))


def run(client, engine):
    s = clinic(client, engine)
    other = clinic(client, engine)
    nothing = str(uuid.uuid4())
    branch, annex = s.ids["branch"], s.ids["annex"]

    timed = s.data("category", "POST", "/categories", json={
        "name": "Timed", "pmIntervalDays": 30, "calibrationIntervalDays": 100})["id"]
    plain = s.data("category plain", "POST", "/categories", json={"name": "Plain"})["id"]
    vendor = s.data("vendor", "POST", "/vendors", json={"name": "Service Co"})["id"]
    file = s.add("file_manager_files", tenantId=s.tenant, name="report.pdf",
                 storagePath="x/report.pdf", mimeType="application/pdf", size=10)
    s.ids["file"] = file

    def item(step, name, cat=timed, where=branch, **more):
        return s.data(step, "POST", "/equipment", json={
            "branchId": where, "name": name, "categoryId": cat, "criticality": "Normal", **more})

    e1 = item("equipment 1", "Monitor A")
    e2 = item("equipment 2", "Monitor B", where=annex)
    e3 = item("equipment 3", "Monitor C", cat=plain)
    e4 = item("equipment 4", "Monitor D")
    s("condemn", "POST", f"/equipment/{e4['id']}/condemn", json={"reason": "scrapped"})

    base = {"equipmentId": e1["id"], "title": "  Quarterly check ", "intervalDays": 90,
            "nextDueDate": day(10), "checklist": [" Clean ", "Test "]}
    for label, body in {
        "empty": {}, "types": {"equipmentId": 1, "title": 2, "intervalDays": "x",
                               "checklist": "x", "nextDueDate": 5},
        "short": {**base, "title": "ab"}, "interval": {**base, "intervalDays": 0},
        "interval high": {**base, "intervalDays": 1826},
        "checklist items": {**base, "checklist": ["a", 1, "x" * 201]},
        "checklist long": {**base, "checklist": ["a"] * 31},
        "date": {**base, "nextDueDate": "10/10/2030"}, "extra": {**base, "zz": 1},
        "unknown equipment": {**base, "equipmentId": nothing},
        "condemned": {**base, "equipmentId": e4["id"]},
        "foreign": {**base, "equipmentId": e1["id"]},
    }.items():
        who = other.headers() if label == "foreign" else s.headers()
        s(f"pm invalid {label}", "POST", "/pm", json=body, who=who)
    p1 = s.data("pm add", "POST", "/pm", json=base)
    s("pm duplicate", "POST", "/pm", json=base)
    p2 = s.data("pm add 2", "POST", "/pm", json={
        "equipmentId": e2["id"], "title": "Annual", "intervalDays": 365, "nextDueDate": day(-3)})
    p3 = s.data("pm add 3", "POST", "/pm", json={
        "equipmentId": e3["id"], "title": "Monthly", "intervalDays": 30, "nextDueDate": day(2),
        "checklist": []})
    s("pm add time stamp", "POST", "/pm", json={
        "equipmentId": e1["id"], "title": "Stamped", "intervalDays": 30,
        "nextDueDate": "2030-01-01T10:00:00Z"})

    upd = {"title": "Quarterly", "intervalDays": 60, "nextDueDate": day(20), "isActive": True}
    s("pm bad id and body", "PUT", "/pm/abc", json={"title": 1})
    s("pm bad id", "PUT", "/pm/abc", json=upd)
    s("pm empty", "PUT", f"/pm/{p1['id']}", json={})
    s("pm active bad", "PUT", f"/pm/{p1['id']}", json={**upd, "isActive": "yes"})
    s("pm unknown", "PUT", f"/pm/{nothing}", json=upd)
    s("pm foreign", "PUT", f"/pm/{p1['id']}", json=upd, who=other.headers())
    s("pm save", "PUT", f"/pm/{p1['id']}", json={**upd, "checklist": [" One "]})
    s("pm save same", "PUT", f"/pm/{p1['id']}", json={**upd, "checklist": ["One"]})
    s("pm off", "PUT", f"/pm/{p3['id']}", json={**upd, "isActive": False})

    for label, query in {
        "all": "", "overdue": "?due=Overdue", "due": "?due=Due", "every": "?due=All",
        "branch": f"?branchId={annex}", "equipment": f"?equipmentId={e1['id']}",
        "page": "?page=2&limit=1", "out": "?page=9&limit=1", "empty": "?branchId=&due=",
        "bad": "?branchId=1&equipmentId=2&due=x&page=0&limit=101", "junk": "?zz=1",
    }.items():
        s(f"pm list {label}", "GET", f"/pm{query}")

    visit = {"doneOn": day(-1), "result": "Pass"}
    for label, body in {
        "empty": {}, "types": {"doneOn": 1, "doneByName": 2, "vendorId": 3, "result": "Maybe",
                               "checklistResults": "x", "notes": 4, "nextDueDate": 5,
                               "reportFileId": 6},
        "checklist": {**visit, "checklistResults": [{"item": "", "ok": "x", "remark": 1}, 5]},
        "checklist long": {**visit, "checklistResults": [{"item": "a", "ok": True}] * 31},
        "date": {**visit, "doneOn": "yesterday"}, "extra": {**visit, "zz": 1},
        "future": {**visit, "doneOn": day(5)}, "fail no notes": {**visit, "result": "Fail"},
        "fail short": {**visit, "result": "Fail", "notes": " ab "},
        "unknown vendor": {**visit, "vendorId": nothing},
        "next before": {**visit, "nextDueDate": day(-1)},
        "unknown file": {**visit, "reportFileId": nothing},
    }.items():
        s(f"visit invalid {label}", "POST", f"/pm/{p1['id']}/visits", json=body)
    s("visit bad id and body", "POST", "/pm/abc/visits", json={"result": "x"})
    s("visit bad id", "POST", "/pm/abc/visits", json=visit)
    s("visit unknown", "POST", f"/pm/{nothing}/visits", json=visit)
    s("visit foreign", "POST", f"/pm/{p1['id']}/visits", json=visit, who=other.headers())
    s("visit off plan", "POST", f"/pm/{p3['id']}/visits", json=visit)
    s("visit", "POST", f"/pm/{p1['id']}/visits", json={
        "doneOn": day(-2), "doneByName": " Ravi ", "vendorId": vendor, "result": "Pass",
        "checklistResults": [{"item": " Clean ", "ok": True, "remark": " fine "},
                             {"item": "Test", "ok": False}], "notes": " all ok ",
        "reportFileId": file})
    s("visit later", "POST", f"/pm/{p1['id']}/visits", json={
        "doneOn": day(-1), "result": "Fail", "notes": "pump leaking", "nextDueDate": day(7)})
    s("visit older", "POST", f"/pm/{p1['id']}/visits", json={"doneOn": day(-30), "result": "Pass"})
    s("visit second plan", "POST", f"/pm/{p2['id']}/visits", json={
        "doneOn": day(0), "result": "Pass"})
    s("visit time stamp", "POST", f"/pm/{p2['id']}/visits", json={
        "doneOn": "2026-01-01T10:00:00Z", "result": "Pass"})
    s("visits list", "GET", f"/pm-visits?equipmentId={e1['id']}")
    s("visits list 2", "GET", f"/pm-visits?equipmentId={e2['id']}")
    s("visits none", "GET", "/pm-visits")
    s("visits bad", "GET", "/pm-visits?equipmentId=1")
    s("visits unknown", "GET", f"/pm-visits?equipmentId={nothing}")
    s("visits foreign", "GET", f"/pm-visits?equipmentId={e1['id']}", who=other.headers())
    s("pm list after", "GET", "/pm")

    cal = {"equipmentId": e1["id"], "calibratedOn": day(-5), "agencyName": " NABL Lab ",
           "result": "Pass"}
    for label, body in {
        "empty": {}, "types": {"equipmentId": 1, "calibratedOn": 2, "validUntil": 3,
                               "vendorId": 4, "agencyName": 5, "result": "x"},
        "long": {**cal, "agencyName": "a" * 201, "certificateNumber": "c" * 81,
                 "notes": "n" * 1001},
        "date": {**cal, "calibratedOn": "soon"}, "extra": {**cal, "zz": 1},
        "unknown equipment": {**cal, "equipmentId": nothing},
        "condemned": {**cal, "equipmentId": e4["id"]},
        "future": {**cal, "calibratedOn": day(3)},
        "no source": {"equipmentId": e1["id"], "calibratedOn": day(-5), "result": "Pass"},
        "no interval": {**cal, "equipmentId": e3["id"]},
        "before": {**cal, "validUntil": day(-6)},
        "unknown vendor": {**cal, "vendorId": nothing},
        "unknown file": {**cal, "certificateFileId": nothing},
    }.items():
        s(f"calibration invalid {label}", "POST", "/calibrations", json=body)
    s("calibration foreign", "POST", "/calibrations", json=cal, who=other.headers())
    s("calibration", "POST", "/calibrations", json={
        **cal, "certificateNumber": " C-1 ", "notes": " ok ", "certificateFileId": file})
    s("calibration vendor", "POST", "/calibrations", json={
        "equipmentId": e2["id"], "calibratedOn": day(-200), "validUntil": day(-100),
        "vendorId": vendor, "result": "Fail"})
    s("calibration plain", "POST", "/calibrations", json={
        "equipmentId": e3["id"], "calibratedOn": day(-10), "validUntil": day(10),
        "agencyName": "Lab", "result": "Pass"})
    s("calibration time stamp", "POST", "/calibrations", json={
        **cal, "equipmentId": e3["id"], "validUntil": "2030-01-01T10:00:00Z"})
    s("calibrations list", "GET", f"/calibrations?equipmentId={e1['id']}")
    s("calibrations list 2", "GET", f"/calibrations?equipmentId={e2['id']}")
    s("calibrations none", "GET", "/calibrations")
    s("calibrations bad", "GET", "/calibrations?equipmentId=1")
    s("calibrations unknown", "GET", f"/calibrations?equipmentId={nothing}")
    s("calibrations foreign", "GET", f"/calibrations?equipmentId={e1['id']}",
      who=other.headers())
    for state in ("Expired", "Expiring", "Valid", "Never", "Attention"):
        s(f"status {state}", "GET", f"/calibrations/status?state={state}")
    s("status", "GET", "/calibrations/status")
    s("status branch", "GET", f"/calibrations/status?branchId={annex}&page=1&limit=1")
    s("status out", "GET", "/calibrations/status?page=9&limit=1")
    s("status empty", "GET", "/calibrations/status?branchId=&state=")
    s("status bad", "GET", "/calibrations/status?branchId=1&state=x&page=0&limit=101")

    refusals(s, (("pm", "GET", "/pm"), ("pm add", "POST", "/pm"), ("pm save", "PUT", "/pm/abc"),
                 ("visit", "POST", "/pm/abc/visits"), ("visits", "GET", "/pm-visits"),
                 ("status", "GET", "/calibrations/status"),
                 ("calibrations", "GET", "/calibrations"),
                 ("calibration", "POST", "/calibrations")))
    for name, grants in {"reader": ("tenant:biomedical.equipment:read",),
                         "ticketer": ("tenant:biomedical.ticket:create",),
                         "reporter": ("tenant:biomedical.reports:read",)}.items():
        t = clinic(client, engine, grants)
        t(f"{name} pm", "GET", "/pm")
        t(f"{name} status", "GET", "/calibrations/status")
        t(f"{name} add", "POST", "/pm", json=base)
        t(f"{name} calibration", "POST", "/calibrations", json=cal)
        s.log.extend(t.log)

    s.table("plans stored", 'SELECT title, "intervalDays", checklist, "nextDueDate",'
                            ' "lastDoneDate", "isActive" FROM bme_pm_schedules WHERE'
                            ' "tenantId" = :t ORDER BY title')
    s.table("visits stored", 'SELECT "doneOn", "doneByName", result, "checklistResults", notes,'
                             ' "nextDueDate", "vendorId" IS NULL, "reportFileId" IS NULL FROM'
                             ' bme_pm_visits WHERE "tenantId" = :t ORDER BY "doneOn", result')
    s.table("calibrations stored", 'SELECT "calibratedOn", "validUntil", "agencyName",'
                                   ' "certificateNumber", result, notes, "vendorId" IS NULL,'
                                   ' "certificateFileId" IS NULL FROM bme_calibrations WHERE'
                                   ' "tenantId" = :t ORDER BY "calibratedOn", result')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("pm add", "pm add 2", "pm add 3", "pm save", "pm off", "pm list all",
                 "pm list overdue", "pm list due", "visit", "visit later", "visit second plan",
                 "visits list", "pm list after", "calibration", "calibration vendor",
                 "calibrations list", "status", "status Never", "status Attention",
                 "reader pm", "ticketer status"):
        want = (200, 201) if step != "ticketer status" else (403,)
        assert results[step][0] in want, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
