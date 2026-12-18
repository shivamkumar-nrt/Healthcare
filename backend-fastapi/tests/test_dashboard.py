"""The dashboard, alone and against NestJS. Setup: see test_tax_rates.py."""

import asyncio
import datetime as dt
import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.common.filters.errors import ApiError
from app.modules.dashboard.controller import dashboard_controller as dashboard
from tests import scenario
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("dashboard.access",)


def _seed(engine, clinic):
    """Appointments, invoices, payments and patients around a fixed day."""
    t, branch = clinic["tenant"], clinic["branch"]
    second = one(engine, 'INSERT INTO branches ("tenantId", name, code, "isActive") VALUES'
                         " (:t, 'Annex', :c, true)", t=t, c=uuid.uuid4().hex[:8])

    def department(name):
        return one(engine, 'INSERT INTO departments ("tenantId", name, code) VALUES'
                           " (:t, :n, :c)", t=t, n=name, c=uuid.uuid4().hex[:8])

    derm, ent = department("Derm"), department("ENT")
    ana = member(engine, clinic, "ana", "Doctor", branch, first="Ana", consultationFee=500.5)
    ben = member(engine, clinic, "ben", "Physio", second, first="Ben", specialization="Skin",
                 consultationFee=900)
    member(engine, clinic, "gone", "Doctor", branch)
    run_sql(engine, 'UPDATE users SET "deletedAt" = now() WHERE id = :u', u=clinic["users"]["gone"])
    patients = []
    for n, name in enumerate(("Pia", "Quin", "Ravi")):
        patient = one(engine, 'INSERT INTO patients ("fullName") VALUES (:n)', n=name)
        patients.append(patient)
        run_sql(engine, 'INSERT INTO patient_tenant_links ("tenantId", "patientId", "createdAt")'
                        " VALUES (:t, :p, :at)", t=t, p=patient,
                at=dt.datetime(2026, 5, 2 + n * 2, 12))
    rows = (
        ("2026-05-06", "09:00", "completed", ana, derm, branch, 0, None, "In-person", "follow up"),
        ("2026-05-06", "13:30", "checked_in", ben, ent, second, 1, None, "Teleconsultation", None),
        ("2026-05-06", "00:15", "in_consultation", ana, derm, branch, 2, "a procedure", None, None),
        ("2026-05-06", "12:00", "scheduled", clinic["users"]["gone"], derm, branch, 0,
         "vaccine", None, None),
        ("2026-05-05", "10:00", "cancelled", ana, derm, branch, 1, "check-up", None, None),
        ("2026-05-04", "10:00", "completed", ben, ent, second, 1, None, None, None),
        ("2026-05-01", "10:00", "no_show", ben, ent, second, 2, None, None, None),
        ("2026-03-10", "10:00", "completed", ana, derm, branch, 2, None, None, None),
    )
    appointments = []
    for n, (day, start, status, doctor, dep, where, who, reason, visit, notes) in enumerate(rows):
        appointments.append(one(
            engine, 'INSERT INTO appointments ("tenantId", "patientId", "doctorId",'
                    ' "departmentId", "branchId", "appointmentDate", "startTime", "endTime",'
                    ' status, reason, "visitType", notes, "updatedAt") VALUES (:t, :p, :d, :dep,'
                    " :b, :day, :s, '23:00', :st, :r, COALESCE(:v, 'In-person'), :no, :at)",
            t=t, p=patients[who], d=doctor, dep=dep, b=where, day=day, s=start, st=status,
            r=reason, v=visit, no=notes, at=dt.datetime(2026, 5, 6, 10, n)))
    for n, (when, total, due, appointment) in enumerate((
            ("2026-05-03T10:00:00Z", 1234567.5, 100.5, appointments[0]),
            ("2026-04-30T23:00:00Z", 200, 50, appointments[5]),
            ("2026-02-15T10:00:00Z", 300, 0, None))):
        invoice = one(engine, 'INSERT INTO patient_invoices ("tenantId", "patientId",'
                              ' "appointmentId", "invoiceNumber", "invoiceDate", total,'
                              ' "amountDue") VALUES (:t, :p, :a, :n, :d, :total, :due)',
                      t=t, p=patients[n], a=appointment, n=f"INV-{uuid.uuid4().hex[:10]}",
                      d=when, total=total, due=due)
        run_sql(engine, 'UPDATE patient_invoices SET "invoiceNumber" = :n WHERE id = :id',
                n=f"INV-{n}-{t[-12:]}", id=invoice)
        run_sql(engine, 'INSERT INTO patient_payments ("tenantId", "invoiceId", amount, method,'
                        ' status, "paidAt") VALUES (:t, :i, :a, \'cash\', \'success\', :at)',
                t=t, i=invoice, a=total, at=f"2026-05-06T1{n}:30:00Z")
    return second, appointments


def run(client, engine):
    clinic = director_clinic(engine, "dashboard", ("read",), PLAN)
    other = director_clinic(engine, "dashboard", ("read",), PLAN)
    t = clinic["tenant"]
    second, _ = _seed(engine, clinic)
    call = Rec(client, "/api/v1/dashboard", clinic, names={t: "<tenant>"})
    call("guide empty", "GET", "/setup-guide", who="director")
    call("overview", "GET", "/tenant-overview?appointmentDate=2026-05-06")
    call("overview branch", "GET", f"/tenant-overview?appointmentDate=2026-05-06&branchId={second}")
    call("overview today", "GET", "/tenant-overview")
    # A record removed afterwards: a department, then a patient.
    run_sql(engine, 'UPDATE departments SET "deletedAt" = now() WHERE "tenantId" = :t'
                    " AND name = 'ENT'", t=t)
    call("overview lost department", "GET", "/tenant-overview?appointmentDate=2026-05-05")
    call("overview lost department today", "GET", "/tenant-overview?appointmentDate=2026-05-06")
    run_sql(engine, 'UPDATE patients SET "deletedAt" = now() WHERE "fullName" = \'Quin\' AND id IN'
                    ' (SELECT "patientId" FROM patient_tenant_links WHERE "tenantId" = :t)', t=t)
    call("overview lost patient", "GET", "/tenant-overview?appointmentDate=2026-05-05")
    for label, query in (
        ("bad", "?appointmentDate=May&branchId=1&x=2"), ("month only", "?appointmentDate=2026-05"),
        ("no such day", "?appointmentDate=2026-02-30"),
        ("foreign branch", f"?branchId={other['branch']}"),
    ):
        call(f"overview {label}", "GET", "/tenant-overview" + query)
    call("guide", "GET", "/setup-guide")
    for label, path in (("overview", "/tenant-overview"), ("guide", "/setup-guide"),
                        ("stream", "/setup-guide/stream")):
        call(f"no permission {label}", "GET", path, who="nobody")

    # Everything required is done: the guide hides itself.
    run_sql(engine, 'INSERT INTO payment_gateway_settings ("tenantId", "razorpayEnabled",'
                    ' "razorpayPublishableKey", "razorpaySecretKey") VALUES (:t, true, \'k\','
                    " 's')", t=t)
    schedule = one(engine, 'INSERT INTO schedules ("tenantId", "doctorId", "departmentId",'
                           ' "branchId") SELECT "tenantId", "doctorId", "departmentId",'
                           ' "branchId" FROM appointments WHERE "tenantId" = :t AND status ='
                           " 'checked_in'", t=t)
    run_sql(engine, 'INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime",'
                    ' type, "slotDuration") VALUES (:s, \'Monday\', \'09:00\', \'10:00\','
                    " 'OPD', 15)", s=schedule)
    call("guide done", "GET", "/setup-guide")
    call("guide hidden", "GET", "/setup-guide")
    call.rows(engine, "hidden", 'SELECT "isSetupGuideHidden" FROM tenants WHERE id = :t', t=t)
    return [(step, status, _stable(step, body)) for step, status, body in call.log]


def _stable(step, body):
    """Invoice numbers carry the clinic's id, and "n hr ago" moves with the clock."""
    body = json.loads(re.sub(r"(INV-[0-9])-[0-9a-f]{12}", r"\1", json.dumps(body)))
    if step == "overview today" and body.get("data"):
        for item in body["data"]["recentActivity"]:
            item["time"] = "<ago>"
    return body


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_dashboard(results):
    for step in ("overview", "overview branch", "overview today", "guide", "guide done"):
        assert results[step][0] == 200, (step, results[step])
    data = results["overview"][1]["data"]
    assert data["todaySchedule"] and data["recentActivity"] and data["topDoctors"]
    assert results["guide done"][1]["data"]["isHidden"] is True
    assert results["no permission stream"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)


class _Connected:
    """The parts of a request the event stream reads."""

    def __init__(self, app, headers):
        self.app, self.headers, self.gone = app, headers, False
        self.cookies, self.state = {}, type("State", (), {})()

    async def is_disconnected(self):
        return self.gone


def _data(chunk: str) -> dict:
    lines = chunk.split("\n")
    assert lines[0] == "event: setup-guide.snapshot" and lines[2:] == ["", ""]
    found = json.loads(lines[1].removeprefix("data: "))
    found.pop("timestamp")
    return found


def test_stream(app, monkeypatch):  # noqa: F811
    """The first event, then one more when something changes."""
    engine = app.state.engine
    clinic = director_clinic(engine, "dashboard", ("read",), PLAN)
    monkeypatch.setattr(dashboard, "authenticate", lambda request: None)
    request = _Connected(app, scenario.headers(clinic, "director"))

    async def watch():
        stream = dashboard.events(request, clinic["tenant"], poll=0.01, heartbeat=0.02)
        first = await anext(stream)
        beat = await anext(stream)
        one(engine, 'INSERT INTO departments ("tenantId", name, code) VALUES (:t, \'X\', \'X\')',
            t=clinic["tenant"])
        changed = await anext(stream)
        while changed.startswith(":"):
            changed = await anext(stream)
        request.gone = True
        rest = [chunk async for chunk in stream]
        return first, beat, changed, rest

    first, beat, changed, rest = asyncio.run(watch())
    assert beat == ": keep-alive\n\n" and rest == []
    assert _data(changed)["data"]["completedRequiredSteps"] \
        == _data(first)["data"]["completedRequiredSteps"] + 1
    if not os.environ.get("NEST_URL"):
        return
    fresh = director_clinic(engine, "dashboard", ("read",), PLAN)
    url = os.environ["NEST_URL"] + "/api/v1/dashboard/setup-guide/stream"
    with httpx.stream("GET", url, headers=scenario.headers(fresh, "director"),
                      timeout=30) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        text = ""
        for part in response.iter_text():
            text += part
            if "\n\n" in text:
                break

    async def ours():
        return await anext(dashboard.events(request, fresh["tenant"]))

    mine, theirs = _data(asyncio.run(ours())), _data(text[:text.index("\n\n") + 2])
    assert mine == theirs


def test_stream_route(app, monkeypatch):  # noqa: F811
    """Over HTTP, ending when the session does."""
    clinic = director_clinic(app.state.engine, "dashboard", ("read",), PLAN)
    events = dashboard.events

    def revoked(request):
        raise ApiError(401, "Session has ended")

    monkeypatch.setattr(dashboard, "authenticate", revoked)
    monkeypatch.setattr(dashboard, "events",
                        lambda request, tenant: events(request, tenant, poll=0.01))
    response = TestClient(app).get("/api/v1/dashboard/setup-guide/stream",
                                   headers=scenario.headers(clinic, "director"))
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert _data(response.text)["tenantId"] == clinic["tenant"]
