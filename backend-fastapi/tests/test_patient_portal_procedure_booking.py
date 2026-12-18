"""POST patient-portal/booking/procedures, alone and against NestJS.
Setup: see test_tax_rates.py."""

import os
import re
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, bearer, fresh_ip, link, patient, run_sql
from tests.test_patient_portal_booking import _desk, _staff_state, _state
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal/booking/procedures"
DAY = date.today() + timedelta(days=7)
LATER = DAY + timedelta(days=1)


def _bookings(engine, call, patients, tenant) -> None:
    for name, who in patients.items():
        found = [[re.sub(r"INV-(\d{8}-\d+|[0-9a-f]{10})", "<invoice>", v)
                  if isinstance(v, str) else v for v in row] for row in run_sql(
            engine,
            'SELECT k."bookingType"::text, k."scheduledDate"::text, k."scheduledTime",'
            ' k."totalCost"::text, k."sourceSnapshot"::text, k."createdBy"::text,'
            ' k."procedureId" IS NOT NULL, k."packageId" IS NOT NULL, a."visitType"::text,'
            ' a.reason, a.notes, a.status::text, a."endTime", k."tenantId"::text,'
            ' (SELECT count(*) FROM procedure_scheduled_cases c WHERE c."procedureBookingId" ='
            ' k.id) FROM procedure_bookings k JOIN appointments a ON a.id = k."appointmentId"'
            ' WHERE k."patientId" = :p', p=who["id"])]
        call.note(f"{name} procedure bookings", sorted((call.clean(r) for r in found), key=repr))
        invoices = run_sql(
            engine, 'SELECT i.notes IS NOT NULL, i.status::text, i.total::text,'
                    ' i."appointmentId" IS NOT NULL, (SELECT string_agg(x.description || \' \' ||'
                    ' x.amount, \'; \' ORDER BY x."sortOrder") FROM patient_invoice_items x'
                    ' WHERE x."invoiceId" = i.id) FROM patient_invoices i WHERE i."patientId" = :p',
            p=who["id"])
        call.note(f"{name} procedure invoices", sorted((call.clean(list(r)) for r in invoices),
                                                       key=repr))
    call.note("procedure activity", sorted(run_sql(
        engine, 'SELECT action::text, "actorNamespace"::text, "newData"->>\'displayName\''
                ' FROM activity_logs WHERE "entityType" = \'procedure_booking\' AND "tenantId" = :t',
        t=tenant), key=repr))


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    mine, second = (portal_clinic.build(engine) for _ in range(2))
    _desk(engine, mine)
    for name, value in (("mine", mine), ("second", second)):
        portal_clinic.names(call, value, name)
    me = call.person(patient(engine, mine), "me")
    other = call.person(patient(engine, mine), "other")
    loose = call.person(patient(engine), "loose")
    link(engine, me["id"], second)
    codes = {code: str(row) for row, code in run_sql(
        engine, 'SELECT id, code FROM procedure_catalog WHERE "tenantId" = :t', t=mine["tenant"])}
    for code, value in codes.items():
        call.alias(value, f"mine.code{code}")
    packages = {code: str(row) for row, code in run_sql(
        engine, 'SELECT id, code FROM procedure_packages WHERE "tenantId" = :t', t=mine["tenant"])}
    for code, value in packages.items():
        call.alias(value, f"mine.pack{code}")
    who = bearer(me, mine)

    def send(step, body, headers=None):
        sent = {"x-real-ip": fresh_ip(), **(who if headers is None else headers)}
        response = client.request("POST", BASE, headers=sent, json=body)
        body = response.json()
        data = body.get("data")
        if isinstance(data, dict):
            call.alias(data.get("invoiceId"), f"{step}.invoice")
            if data.get("id") and data["id"] not in call.names:
                call.alias(data["id"], f"{step}.id")
                call.alias(data.get("appointmentId"), f"{step}.appointment")
        call.log.append((step, response.status_code, call.clean(body)))
        return data

    def booking(clinic=mine, start="09:00", day=DAY, kind="catalog", **change):
        body = {"tenantId": clinic["tenant"], "doctorId": clinic["doctor"],
                "branchId": clinic["branch"], "appointmentDate": str(day), "startTime": start,
                "bookingType": kind, **change}
        if kind == "catalog" and "procedureId" not in change:
            body["procedureId"] = clinic["peel"]
        return {k: v for k, v in body.items() if v != "drop"}

    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    send("anonymous", booking(), {})
    send("staff", booking(), scenario.headers(mine))
    send("ghost", booking(), bearer(ghost))
    send("empty", {})
    send("bad", {"tenantId": 1, "doctorId": "x", "branchId": "", "appointmentDate": "tomorrow",
                 "startTime": "9:00", "bookingType": "x", "procedureId": "x", "packageId": 4,
                 "notes": 5, "extra": 1})
    send("long notes", booking(notes="n" * 2001))
    send("numeric time", booking(start=9))
    send("unknown clinic", booking(tenantId=str(uuid.uuid4())))
    send("foreign doctor", booking(doctorId=second["doctor"]))
    send("foreign branch", booking(branchId=second["branch"]))
    send("no rota", booking(doctorId=mine["idle"]))
    send("unknown procedure", booking(procedureId=str(uuid.uuid4())))
    for code in "DEF":
        send(f"procedure {code}", booking(procedureId=codes[code]))
    send("catalog without procedure", booking(procedureId="drop"))
    send("catalog with package", booking(packageId=mine["glow"]))
    send("package without id", booking(kind="package"))
    send("package with procedure", booking(kind="package", packageId=mine["glow"],
                                           procedureId=mine["peel"]))
    send("package off", booking(kind="package", packageId=mine["off"]))
    send("package unknown", booking(kind="package", packageId=str(uuid.uuid4())))
    send("off session", booking(start="23:00"))
    send("past", booking(day=date.today() - timedelta(days=7)))

    first = send("peel", booking(notes="  bring reports "))
    send("peel again", booking())
    send("slot taken", booking(start="09:00", procedureId=mine["laser"]), bearer(other, mine))
    send("laser", booking(start="09:30", procedureId=mine["laser"]))
    send("glow", booking(start="10:00", kind="package", packageId=mine["glow"], day=LATER))
    send("glow again", booking(start="10:00", kind="package", packageId=mine["glow"], day=LATER))
    send("elsewhere", booking(second, start="09:00"))
    send("unlinked clinic", booking(mine, start="10:30"), bearer(loose))
    assert first, call.log[-12:]

    _state(engine, call, {"me": me, "other": other, "loose": loose})
    _bookings(engine, call, {"me": me, "other": other, "loose": loose}, mine["tenant"])
    for label, clinic in (("mine", mine), ("second", second)):
        _staff_state(engine, call, clinic, label)
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_procedure_booking(results):
    for step in ("peel", "laser", "glow", "elsewhere", "unlinked clinic"):
        assert results[step][0] == 201, (step, results[step])
    assert results["peel again"][1]["data"]["id"] == "<peel.id>"
    assert results["glow again"][1]["data"]["id"] == "<glow.id>"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
