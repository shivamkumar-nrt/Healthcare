"""IPD theatre cases, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import re
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

SOON = str(date.today() + timedelta(days=30))


def at(hour: str, day: str = SOON) -> str:
    return f"{day}T{hour}:00.000Z"


def seed(s: Ipd) -> None:
    for key, name in (("one", "Stay One"), ("two", "Stay Two"), ("three", "Stay Three")):
        s.admit(key, name)
    s.admit("gone", "Gone Four", status="Discharged", dischargedOn=ago(days=1))
    s.admit("far", "Far Five", branch="annex")
    with s.engine.begin() as c:
        for key, kind, branch, active in (("theatre", "OT", "branch", True),
                                          ("minor", "Minor OT", "branch", True),
                                          ("shut", "OT", "branch", False),
                                          ("annex_theatre", "OT", "annex", True)):
            s.name(key, insert(
                c, "procedure_rooms", tenantId=s.tenant, name=f"{key} room", code=key,
                type=kind, floor="G", building="Block", isActive=active,
                floorId=c.exec_driver_sql(
                    f"SELECT \"floorId\" FROM procedure_rooms WHERE id = '{s.ids['room']}'"
                ).scalar(), branchId=s.ids[branch]))
        s.name("surgeon", s.staff(c, "Sam", "Cutter", "Doctors"))
        s.name("sleeper", s.staff(c, "Ana", "Gas", "Doctors"))


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    nothing = str(uuid.uuid4())
    cases = f"/admissions/{s.ids['one']}/ot-cases"
    team = [{"role": "Surgeon", "userId": s.ids["surgeon"]},
            {"role": "Anaesthetist", "userId": s.ids["sleeper"]}]

    s("checklists", "GET", "/ot/checklists")
    s("rooms", "GET", "/ot/rooms")
    s("rooms active branch", "GET", "/ot/rooms",
      who={**s.headers(), "x-active-branch-id": s.ids["annex"]})
    s("staff", "GET", "/ot/staff")
    s("staff branch", "GET", f"/ot/staff?branchId={s.ids['branch']}")
    s("staff junk", "GET", "/ot/staff?branchId=abc")

    for label, path, method in (("book", "/admissions/abc/ot-cases", "POST"),
                                ("update", "/ot/cases/abc", "PATCH"),
                                ("cancel", "/ot/cases/abc/cancel", "POST"),
                                ("list", "/ot/cases/abc/checklists/zzz", "PUT"),
                                ("anaesthesia", "/ot/cases/abc/anaesthesia", "PUT"),
                                ("intra", "/ot/cases/abc/intra-op", "PUT"),
                                ("complete", "/ot/cases/abc/complete", "POST")):
        s(f"bad id and body {label}", method, path, json={"zz": 1})
    s("bad id start", "POST", "/ot/cases/abc/start")
    s("bad id get", "GET", "/ot/cases/abc")
    s("unknown case", "GET", f"/ot/cases/{nothing}")
    s("none yet", "GET", cases)

    booking = {"roomId": s.ids["theatre"], "procedureName": " Appendectomy ",
               "scheduledStart": at("09:00"), "scheduledEnd": at("10:00"), "team": team}
    for label, body in {
        "empty": {}, "types": {"roomId": 1, "procedureName": "ab", "priority": "x",
                               "scheduledStart": "soon", "scheduledEnd": 4,
                               "anaesthesiaType": "x", "notes": 1, "team": "x"},
        "team": {**booking, "team": [{"role": "Boss", "userId": "1", "zz": 1}, 4]},
        "crowd": {**booking, "team": [team[0]] * 13},
    }.items():
        s(f"book invalid {label}", "POST", cases, json=body)
    for label, change in {
        "order": {"scheduledEnd": at("08:00")}, "long": {"scheduledEnd": at("10:00", "2099-01-01")},
        "early": {"scheduledStart": "2020-01-01T09:00:00Z",
                  "scheduledEnd": "2020-01-01T10:00:00Z"},
        "twice": {"team": [team[0], team[0]]},
        "surgeons": {"team": [{"role": "Surgeon", "userId": s.ids[k]}
                              for k in ("surgeon", "sleeper", "nurse", "doctor")]},
        "ward room": {"roomId": s.ids["room"]}, "shut": {"roomId": s.ids["shut"]},
        "annex room": {"roomId": s.ids["annex_theatre"]},
        "stranger": {"team": [{"role": "Surgeon", "userId": other.director}]},
    }.items():
        s(f"book refused {label}", "POST", cases, json={**booking, **change})
    s("book discharged", "POST", f"/admissions/{s.ids['gone']}/ot-cases", json=booking)
    s("book foreign", "POST", cases, json=booking, who=other.headers())
    first = s.data("book", "POST", cases, json={**booking, "notes": " fasting "})
    case = f"/ot/cases/{first['id']}"
    two = f"/admissions/{s.ids['two']}/ot-cases"
    s("clash room", "POST", two, json={**booking, "team": []})
    s("clash patient", "POST", cases, json={**booking, "roomId": s.ids["minor"], "team": []})
    s("clash person", "POST", two, json={**booking, "roomId": s.ids["minor"]})
    second = s.data("book two", "POST", two, json={
        "roomId": s.ids["minor"], "procedureName": "Hernia", "priority": "Urgent",
        "scheduledStart": at("11:00"), "scheduledEnd": at("12:00"), "anaesthesiaType": "Local"})
    s("book annex", "POST", f"/admissions/{s.ids['far']}/ot-cases", json={
        "roomId": s.ids["annex_theatre"], "procedureName": "Graft",
        "scheduledStart": at("09:00"), "scheduledEnd": at("10:00")})

    for label, body in {"types": {"roomId": "1", "procedureName": "a", "team": [{}]},
                        "order": {"scheduledEnd": at("08:00")},
                        "room": {"roomId": s.ids["room"]},
                        "clash": {"scheduledStart": at("11:30"), "scheduledEnd": at("12:30"),
                                  "roomId": s.ids["minor"]}}.items():
        s(f"update invalid {label}", "PATCH", case, json=body)
    s("update", "PATCH", case, json={"notes": "  ", "priority": "Emergency",
                                     "scheduledEnd": at("10:30")})
    s("update team", "PATCH", case, json={"team": team + [
        {"role": "ScrubNurse", "userId": s.ids["nurse"]}]})

    everything = {p: {i["key"]: True for i in d["items"]}
                  for p, d in s.data("checklists again", "GET", "/ot/checklists").items()}
    s("start unready", "POST", f"{case}/start")
    s("checklist unknown", "PUT", f"{case}/checklists/zzz", json={"items": {}})
    for label, body in {"empty": {}, "list": {"items": []}, "text": {"items": "x"}}.items():
        s(f"checklist invalid {label}", "PUT", f"{case}/checklists/preOp", json=body)
    s("checklist early", "PUT", f"{case}/checklists/timeOut", json={"items": {}})
    s("preop partial", "PUT", f"{case}/checklists/preOp",
      json={"items": {"siteMarked": True, "consentVerified": "yes", "zz": True}})
    s("preop", "PUT", f"{case}/checklists/preOp", json={"items": everything["preOp"]})
    s("preop locked", "PUT", f"{case}/checklists/preOp", json={"items": {}})
    s("signin", "PUT", f"{case}/checklists/signIn", json={"items": everything["signIn"]})
    s("start no anaesthesia", "POST", f"{case}/start")
    s("anaesthesia invalid", "PUT", f"{case}/anaesthesia",
      json={"anaesthesiaType": "x", "asaGrade": "7", "agents": 1, "startedAt": "x"})
    s("anaesthesia", "PUT", f"{case}/anaesthesia",
      json={"anaesthesiaType": "Spinal", "asaGrade": "2", "agents": " bupivacaine ",
            "startedAt": at("09:05"), "airwayNotes": "  "})
    s("intra early", "PUT", f"{case}/intra-op", json={"findings": "x"})
    s("complete early", "POST", f"{case}/complete", json={})
    s("start", "POST", f"{case}/start")
    s("start again", "POST", f"{case}/start")
    s("cancel started", "POST", f"{case}/cancel", json={"reason": "no time"})
    s("update started", "PATCH", case, json={"notes": "x"})
    s("complete unready", "POST", f"{case}/complete", json={})
    s("timeout", "PUT", f"{case}/checklists/timeOut", json={"items": everything["timeOut"]})
    s("signout", "PUT", f"{case}/checklists/signOut", json={"items": everything["signOut"]})
    s("complete no record", "POST", f"{case}/complete", json={})
    s("intra invalid", "PUT", f"{case}/intra-op", json={
        "swabCountCorrect": "y", "bloodLossMl": 1.5, "implants": [{"name": "", "zz": 1}],
        "findings": 1})
    s("intra bad counts", "PUT", f"{case}/intra-op", json={
        "swabCountCorrect": False, "instrumentCountCorrect": True,
        "procedurePerformed": " Lap appendectomy ", "bloodLossMl": "50",
        "implants": [{"name": " Clip ", "serialNumber": " "}, {"name": "Mesh"}]})
    s("complete counts", "POST", f"{case}/complete", json={})
    s("intra", "PUT", f"{case}/intra-op", json={"countDiscrepancyNote": "found it"})
    for label, body in {"types": {"postOpInstructions": 1, "charges": [{}]},
                        "values": {"charges": [{"description": "ab", "qty": 0, "rate": -1,
                                                "gstPercent": 101}]},
                        "many": {"charges": [{"description": "abc", "qty": 1, "rate": 1}] * 11}
                        }.items():
        s(f"complete invalid {label}", "POST", f"{case}/complete", json=body)
    s("complete", "POST", f"{case}/complete", json={
        "postOpInstructions": " nil by mouth ", "charges": [
            {"description": " Theatre ", "qty": "2", "rate": 500.5, "gstPercent": 18},
            {"description": "Surgeon fee", "qty": 1, "rate": 1000}]})
    s("complete again", "POST", f"{case}/complete", json={})
    s("checklist final", "PUT", f"{case}/checklists/signOut", json={"items": {}})
    s("anaesthesia final", "PUT", f"{case}/anaesthesia", json={})

    s("cancel invalid", "POST", f"/ot/cases/{second['id']}/cancel", json={"reason": "x"})
    s("cancel", "POST", f"/ot/cases/{second['id']}/cancel", json={"reason": " postponed "})
    s("cancel again", "POST", f"/ot/cases/{second['id']}/cancel", json={"reason": "again"})

    s("board today", "GET", "/ot/cases")
    s("board day", "GET", f"/ot/cases?date={SOON}&zz=1")
    s("board room", "GET", f"/ot/cases?date={SOON}&roomId={s.ids['theatre']}&status=Completed")
    s("board status", "GET", f"/ot/cases?date={SOON}&status=Cancelled&roomId=x")
    s("board branch", "GET", f"/ot/cases?date={SOON}",
      who={**s.headers(), "x-active-branch-id": s.ids["annex"]})
    s("admission cases", "GET", cases)
    s("case", "GET", case)
    s("case foreign", "GET", case, who=other.headers())
    s("start foreign", "POST", f"{case}/start", who=other.headers())

    s("no token", "GET", "/ot/rooms", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (
            ("checklists", "GET", "/ot/checklists"), ("rooms", "GET", "/ot/rooms"),
            ("staff", "GET", "/ot/staff"), ("board", "GET", "/ot/cases"),
            ("list", "GET", cases), ("book", "POST", cases), ("get", "GET", case),
            ("update", "PATCH", case), ("cancel", "POST", f"{case}/cancel"),
            ("tick", "PUT", f"{case}/checklists/preOp"), ("gas", "PUT", f"{case}/anaesthesia"),
            ("intra", "PUT", f"{case}/intra-op"), ("start", "POST", f"{case}/start"),
            ("complete", "POST", f"{case}/complete")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("cases", 'SELECT "procedureName", priority, status, "anaesthesiaType", notes,'
                     ' "postOpInstructions", "cancelReason", "scheduledStart",'
                     ' "chargesPostedAt" IS NULL FROM ipd_ot_cases WHERE "tenantId" = :t ORDER'
                     ' BY "procedureName"')
    s.table("team", 'SELECT role, "userId" FROM ipd_ot_team WHERE "tenantId" = :t ORDER BY role')
    s.table("charges", 'SELECT "chargeType", description, qty, rate, "gstPercent", amount,'
                       ' "taxAmount", status, note, "serviceDate" FROM ipd_charges WHERE'
                       ' "tenantId" = :t ORDER BY description')
    s.journal()
    return [(step, status, _stable(step, body)) for step, status, body in s.log]


def _stable(step, body):
    """Staff with the same name have no tie-break in NestJS, so order them by role too.
    Charge notes quote the start of a random id, which differs between runs."""
    body = json.loads(re.sub(r"OT case [0-9a-f]{8}", "OT case <id>", json.dumps(body, default=str)))
    if step.startswith("board") and isinstance(body.get("data"), list):
        # Cases booked for the same moment have no tie-break either.
        data = sorted(body["data"], key=lambda v: (str(v.get("scheduledStart")),
                                                  str(v.get("procedureName"))))
        return {**body, "data": data}
    if step.startswith("staff") and isinstance(body.get("data"), list):
        data = sorted(body["data"], key=lambda v: (str(v.get("name")), str(v.get("role"))))
        return {**body, "data": [{k: v for k, v in item.items() if k != "id"} for item in data]}
    return body


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("rooms", "staff", "book", "book two", "update", "update team", "preop", "signin",
                 "anaesthesia", "start", "timeout", "signout", "intra", "complete", "cancel",
                 "board day", "admission cases", "case"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
