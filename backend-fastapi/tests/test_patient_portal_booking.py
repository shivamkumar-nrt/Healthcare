"""Portal booking, rescheduling and cancelling, alone and against NestJS.
Setup: see test_tax_rates.py."""

import os
import re
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import (Calls, as_results, bearer, fresh_ip, link, one, patient,
                                  run_sql)
from tests.portal_visits import appointment
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal/booking/appointments"
DAY = date.today() + timedelta(days=7)
LATER = DAY + timedelta(days=1)


def _desk(engine, clinic) -> None:
    """A front-desk user, and the same booking permission on the doctors' role."""
    permission = run_sql(engine, "SELECT id::text FROM permissions WHERE slug ="
                                 " 'tenant:opd.appointment:booking' AND \"deletedAt\" IS NULL")
    if permission:
        found = permission[0][0]
    else:
        found = one(engine, 'INSERT INTO permissions (slug, permission, "user", feature)'
                            " VALUES ('tenant:opd.appointment:booking', 'booking', 'tenant',"
                            " 'opd.appointment')")
    portal_clinic.doctor(engine, clinic, "Dina", role="Front Desk")
    for role in ("Front Desk", "Doctor"):
        run_sql(engine, 'INSERT INTO role_permissions ("roleId", "permissionId")'
                        " VALUES (:r, :p)", r=clinic["roles"][role], p=found)


def _state(engine, call, patients) -> None:
    """What the calls left behind, for both servers to agree on."""
    def rows(step, sql, **params):
        found = [[re.sub(r"INV-(\d{8}-\d+|[0-9a-f]{10})", "<invoice>", v) if isinstance(v, str) else v
                  for v in row] for row in run_sql(engine, sql, **params)]
        call.note(step, sorted((call.clean(row) for row in found), key=repr))

    for name, who in patients.items():
        p = who["id"]
        rows(f"{name} appointments",
             'SELECT a."appointmentDate"::text, a."startTime", a."endTime", a.status::text,'
             ' a."visitType"::text, a."tokenNumber", a.reason, a.notes,'
             ' a."cancellationReason", a."cancelledAt" IS NOT NULL, a."cancelledByUserId"::text,'
             ' a."tenantId"::text FROM appointments a WHERE a."patientId" = :p', p=p)
        rows(f"{name} invoices",
             'SELECT i.status::text, i.subtotal::text, i.tax::text, i.total::text,'
             ' i."amountDue"::text, i."refundStatus"::text, i."createdByUserId"::text,'
             ' i."paymentDeadlineAt" IS NOT NULL, i."tenantId"::text, (SELECT string_agg('
             " x.description || ' ' || x.amount || ' ' || x.\"gstPercent\" || ' ' ||"
             ' x."taxTreatment", \'; \' ORDER BY x."sortOrder") FROM patient_invoice_items x'
             ' WHERE x."invoiceId" = i.id) FROM patient_invoices i WHERE i."patientId" = :p', p=p)
        rows(f"{name} notices",
             'SELECT title, message, type::text, "entityType", "actionLabel",'
             ' "tenantId"::text FROM patient_notifications WHERE "patientId" = :p'
             ' AND "deletedAt" IS NULL', p=p)
        rows(f"{name} links", 'SELECT "tenantId"::text FROM patient_tenant_links'
                              ' WHERE "patientId" = :p AND "deletedAt" IS NULL', p=p)
        rows(f"{name} refunds",
             'SELECT r.amount::text, r.status::text, r.reason FROM patient_refunds r JOIN'
             ' patient_invoices i ON i.id = r."invoiceId" WHERE i."patientId" = :p', p=p)


def _staff_state(engine, call, clinic, label) -> None:
    def rows(step, sql):
        found = [[re.sub(r"INV-(\d{8}-\d+|[0-9a-f]{10})", "<invoice>", v) if isinstance(v, str) else v
                  for v in row] for row in run_sql(engine, sql, t=clinic["tenant"])]
        call.note(f"{label} {step}", sorted((call.clean(row) for row in found), key=repr))

    rows("staff notices",
         'SELECT split_part(u.email, \'-\', 1), n.title, n.message, n.type::text,'
         ' n."entityType", n."actionLabel" FROM notifications n JOIN users u ON'
         ' u.id = n."userId" WHERE n."tenantId" = :t')
    rows("activity",
         'SELECT action::text, "actorNamespace"::text, "actorUserId"::text, "oldData"::text,'
         ' "newData"::text FROM activity_logs WHERE "tenantId" = :t'
         ' AND "entityType" = \'appointment\'')


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    mine, second, foreign = (portal_clinic.build(engine) for _ in range(3))
    _desk(engine, mine)
    for name, value in (("mine", mine), ("second", second), ("foreign", foreign)):
        portal_clinic.names(call, value, name)
    me = call.person(patient(engine, mine), "me")
    other = call.person(patient(engine, mine), "other")
    loose = call.person(patient(engine), "loose")
    link(engine, me["id"], second)
    types = {name: str(row) for row, name in run_sql(
        engine, 'SELECT id, name FROM staff_consultation_types WHERE "tenantId" = :t',
        t=mine["tenant"])}
    who = bearer(me, mine)

    def send(step, method, path, headers=None, **kwargs):
        sent = {"x-real-ip": fresh_ip(), **(who if headers is None else headers)}
        response = client.request(method, BASE + path, headers=sent, **kwargs)
        body = response.json()
        data = body.get("data")
        if isinstance(data, dict):
            call.alias(data.get("invoiceId"), f"{step}.invoice")
            if "clinicName" in data and data["id"] not in call.names:
                call.alias(data["id"], f"{step}.id")
        call.log.append((step, response.status_code, call.clean(body)))
        return data

    def booking(clinic=mine, start="09:00", day=DAY, **change):
        body = {"tenantId": clinic["tenant"], "doctorId": clinic["doctor"],
                "departmentId": clinic["department"], "branchId": clinic["branch"],
                "appointmentDate": str(day), "startTime": start, **change}
        return {k: v for k, v in body.items() if v != "drop"}

    def create(step, body, headers=None, key=None):
        sent = dict(who if headers is None else headers)
        if key:
            sent["idempotency-key"] = key
        return send(step, "POST", "", sent, json=body)

    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    create("create anonymous", booking(), {})
    create("create staff", booking(), scenario.headers(mine))
    create("create ghost", booking(), bearer(ghost))
    create("create empty", {})
    create("create bad", {"tenantId": 1, "doctorId": "x", "departmentId": None, "branchId": "",
                          "appointmentDate": "tomorrow", "startTime": "9:00", "visitType": "x",
                          "reason": "r" * 1001, "notes": 5, "consultationTypeId": "x",
                          "extra": 1})
    create("create numeric time", booking(start=9))
    create("create unknown clinic", booking(tenantId=str(uuid.uuid4())))
    create("create foreign doctor", booking(doctorId=second["doctor"]))
    create("create foreign branch", booking(branchId=second["branch"]))
    create("create foreign department", booking(departmentId=second["department"]))
    create("create no rota", booking(doctorId=mine["idle"]))
    create("create off session", booking(start="23:00"))
    create("create past", booking(day=date.today() - timedelta(days=7)))
    create("create unknown type", booking(consultationTypeId=str(uuid.uuid4())))
    create("create type of another doctor",
           booking(doctorId=mine["second"], start="12:00",
                   consultationTypeId=types["First"]))

    plain = create("create plain", booking(reason="  Rash ", notes=" new here "))
    create("create repeated", booking())
    # NestJS measures its three minutes in local time against database time.
    run_sql(engine, 'UPDATE appointments SET "createdAt" = :at WHERE id = :id',
            at=datetime.now(), id=plain["id"])
    again = create("create repeated recently", booking())
    create("create slot taken", booking(), bearer(other, mine))
    theirs = create("create other", booking(start="09:30"), bearer(other, mine))
    typed = create("create typed", booking(start="10:00", consultationTypeId=types["First"]),
                   key="k1")
    create("create same key", booking(start="10:30"), key="k1")
    free = create("create free", booking(day=LATER, consultationTypeId=types["Free"]))
    create("create elsewhere", booking(second, start="09:00"))
    create("create unlinked clinic", booking(foreign), bearer(loose))
    assert plain and typed and free and theirs, call.log[-12:]
    assert again, call.log[-12:]

    done = appointment(engine, mine, me, str(LATER), "10:00", status="completed")
    stray = appointment(engine, foreign, me, str(LATER), "09:30")
    paid = appointment(engine, mine, me, str(LATER), "10:30")
    bill = one(engine, 'INSERT INTO patient_invoices ("tenantId", "patientId", "appointmentId",'
                       ' "invoiceNumber", "invoiceDate", subtotal, total, "amountPaid",'
                       ' "amountDue", status) VALUES (:t, :p, :a, :n, now(), 500, 500, 500, 0,'
                       " 'paid')", t=mine["tenant"], p=me["id"], a=paid,
               n=f"INV-{uuid.uuid4().hex[:10]}")
    for value, label in ((done, "done"), (stray, "stray"), (paid, "paid"), (bill, "paid.bill")):
        call.alias(value, label)
    missing, day = str(uuid.UUID(int=0)), {"appointmentDate": str(DAY)}

    def slots(step, appointment_id, params=day, headers=None):
        send(step, "GET", f"/{appointment_id}/availability", headers, params=params)

    slots("slots", plain["id"])
    slots("slots anonymous", plain["id"], headers={})
    slots("slots staff", plain["id"], headers=scenario.headers(mine))
    slots("slots ghost", plain["id"], headers=bearer(ghost))
    slots("slots theirs", theirs["id"])
    slots("slots other asks", plain["id"], headers=bearer(other))
    slots("slots unknown", missing)
    slots("slots completed", done)
    slots("slots bad id", "abc")
    slots("slots no date", plain["id"], {})
    slots("slots bad id and query", "abc", {"appointmentDate": "x", "doctorId": "y"})

    def move(step, appointment_id, body, headers=None):
        send(step, "PATCH", f"/{appointment_id}/reschedule", headers, json=body)

    to = {"appointmentDate": str(DAY), "startTime": "10:30"}
    move("move anonymous", plain["id"], to, {})
    move("move staff", plain["id"], to, scenario.headers(mine))
    move("move theirs", theirs["id"], to)
    move("move other asks", plain["id"], to, bearer(other))
    move("move unknown", missing, to)
    move("move completed", done, to)
    move("move bad id", "abc", to)
    move("move bad id and body", "abc", {"startTime": "25:00", "doctorId": missing})
    move("move empty", plain["id"], {})
    move("move to full", plain["id"], {**to, "startTime": "09:30"})
    move("move off session", plain["id"], {**to, "startTime": "22:00"})
    move("move", plain["id"], to)
    move("move with note", typed["id"],
         {"appointmentDate": str(LATER), "startTime": "09:30", "notes": "  "})

    def cancel(step, appointment_id, headers=None):
        send(step, "PATCH", f"/{appointment_id}/cancel", headers)

    cancel("cancel anonymous", free["id"], {})
    cancel("cancel staff", free["id"], scenario.headers(mine))
    cancel("cancel theirs", theirs["id"])
    cancel("cancel other asks", free["id"], bearer(other))
    cancel("cancel unknown", missing)
    cancel("cancel completed", done)
    cancel("cancel bad id", "abc")
    cancel("cancel free", free["id"])
    cancel("cancel free twice", free["id"])
    cancel("cancel", typed["id"])
    cancel("cancel twice", typed["id"])
    cancel("cancel paid", paid)
    cancel("cancel paid twice", paid)
    cancel("cancel at unlinked clinic", stray)
    move("move cancelled", free["id"], to)
    slots("slots cancelled", free["id"])

    _state(engine, call, {"me": me, "other": other, "loose": loose})
    for label, clinic in (("mine", mine), ("second", second), ("foreign", foreign)):
        _staff_state(engine, call, clinic, label)
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_booking(results):
    for step in ("create plain", "create typed", "create free", "create elsewhere",
                 "create unlinked clinic"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("slots", "move", "move with note", "cancel", "cancel twice", "cancel paid"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create repeated recently"][1]["data"]["id"] == "<create plain.id>"
    for step in ("slots theirs", "slots other asks", "move theirs", "move other asks",
                 "cancel theirs", "cancel other asks"):
        assert results[step][0] == 404, step


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
