"""Opening a visit for editing and sending its confirmation, against NestJS."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder
from tests.harness import differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def run(client, engine):
    clinic = director_clinic(engine, "opd.appointment", ("booking",), ("opd.appointment.booking",))
    other = director_clinic(engine, "opd.appointment", ("booking",), ("opd.appointment.booking",))
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:8]
    day = date.today() + timedelta(days=4)
    ids = {}
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        ids["doctor"] = add('INSERT INTO users (email, password, "userType", "tenantId") VALUES'
                            " (:e, 'unused', 'TENANT', :t)", e=f"doc-{tag}@example.test")
        ids["dept"] = add('INSERT INTO departments ("tenantId", name, type) VALUES'
                          " (:t, 'Skin', 'Clinical')")
        ids["patient"] = scenario._one(
            c, 'INSERT INTO patients ("patientNumber", "fullName", phone) VALUES'
               " (:n, 'Ravi', '9000000000')", n=f"p-{tag}")
        ids["peel"] = add(
            'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost") VALUES (:t, \'P1\', \'Peel\', \'Minor\','
            " 45, 1000)")

        def group(key, message, sent=False):
            ids[key] = add(
                'INSERT INTO booking_groups ("tenantId", "patientId", "branchId", reference,'
                ' "timingMode", "confirmationMessage", "confirmationSentAt") VALUES (:t, :p, :b,'
                " :ref, 'independent', :m, CASE WHEN :sent THEN now() END)", p=ids["patient"],
                b=branch, ref=f"{key[:2]}-{tag}", m=message, sent=sent)

        group("both", "Namaste")
        group("silent", None)
        group("told", "Hi", True)
        for key, notes, visit, end in (
                ("full", "Consult type: Follow up • bring reports", ids["both"], "10:20"),
                ("typed", "Consult type: New", None, "10:00"), ("plain", "  note ", None, "10:30"),
                ("empty", None, None, "10:30")):
            ids[key] = add(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
                ' "branchId", "appointmentDate", "startTime", "endTime", status, "visitType",'
                ' notes, "bookingGroupId") VALUES (:t, :p, :d, :dep, :b, :day, \'10:00\', :end,'
                " 'scheduled', 'OPD', :notes, :g)", p=ids["patient"], d=ids["doctor"],
                dep=ids["dept"], b=branch, day=day, end=end, notes=notes, g=visit)
        add('INSERT INTO appointment_services ("tenantId", "appointmentId", name, "unitPrice",'
            ' quantity, "sortOrder", "procedureCatalogId") VALUES (:t, :a, \'Dressing\', 150.5, 2,'
            " 0, :c)", a=ids["full"], c=ids["peel"])
        for key, visit, source, lines in (
                ("sitting", ids["both"], None,
                 '[{"name": "Therapist Fee (Spa)", "unitPrice": 100, "quantity": 1},'
                 ' {"name": "Mask", "unitPrice": "50"}]'),
                ("own", None, ids["plain"], "[]")):
            ids[key] = add(
                'INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
                ' "branchId", "procedureId", "scheduledDate", "scheduledTime", "totalCost",'
                ' "bookingGroupId", "sourceAppointmentId", "additionalServices") VALUES (:t, :p,'
                " :d, :b, :proc, :day, '11:00', 1200.5, :g, :s, CAST(:lines AS jsonb))",
                p=ids["patient"], d=ids["doctor"], b=branch, proc=ids["peel"], day=day, g=visit,
                s=source, lines=lines)
    names = {value: f"<{key}>" for key, value in ids.items()} | {tag: "<tag>", branch: "<main>"}
    call = DeepRecorder(client, "/api/v1/booking/visits", clinic, names=names)
    nothing = str(uuid.uuid4())
    for key in ("full", "typed", "plain", "empty"):
        call(f"open {key}", "GET", f"/by-appointment/{ids[key]}")
    call("open missing", "GET", f"/by-appointment/{nothing}")
    call("open bad id", "GET", "/by-appointment/abc")
    call("open foreign", "GET", f"/by-appointment/{ids['full']}",
         who=scenario.headers(other, "director"))
    call("open nobody", "GET", f"/by-appointment/{ids['full']}", who="nobody")
    call("confirm bad id", "POST", "/abc/confirm")
    call("confirm missing", "POST", f"/{nothing}/confirm")
    call("confirm foreign", "POST", f"/{ids['both']}/confirm",
         who=scenario.headers(other, "director"))
    call("confirm silent", "POST", f"/{ids['silent']}/confirm")
    call("confirm told", "POST", f"/{ids['told']}/confirm")
    call("confirm resend", "POST", f"/{ids['told']}/confirm?resend=true")
    call("confirm", "POST", f"/{ids['both']}/confirm")
    call("confirm again", "POST", f"/{ids['both']}/confirm?resend=1")
    with engine.connect() as c:
        logs = c.execute(text(
            'SELECT "eventId", channel::text, status::text FROM communication_logs WHERE'
            ' "tenantId" = :t ORDER BY 1, 2, 3'), {"t": t}).all()
    call.log.append(("logs", 0, [list(row) for row in logs]))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_visit_reads(results):
    for step in ("open full", "open plain", "confirm", "confirm resend"):
        assert results[step][0] in (200, 201), results[step]
    assert results["open full"][1]["data"]["procedure"]["therapistFeeType"] == "Spa"
    assert results["open foreign"][0] == 404
    assert results["open nobody"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
