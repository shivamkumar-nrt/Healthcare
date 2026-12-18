"""Portal appointments and invoices, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, bearer, fresh_ip, link, one, patient, run_sql
from tests.portal_visits import appointment, invoice, number_of
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    mine, second, foreign = (portal_clinic.build(engine) for _ in range(3))
    for name, value in (("mine", mine), ("second", second), ("foreign", foreign)):
        portal_clinic.names(call, value, name)
    me = call.person(patient(engine, mine), "me")
    other = call.person(patient(engine, mine), "other")
    loose = call.person(patient(engine), "loose")
    link(engine, me["id"], second)

    ids = {
        "plain": appointment(engine, mine, me, "2026-05-01", "09:00", reason="follow up"),
        "done": appointment(engine, mine, me, "2026-05-01", "11:00", status="completed",
                            visitType="Teleconsultation", notes="new patient"),
        "missed": appointment(engine, second, me, "2026-04-01", status="no_show"),
        "gone": appointment(engine, mine, me, "2026-06-01"),
        "hidden": appointment(engine, foreign, me, "2026-07-01"),
        "theirs": appointment(engine, mine, other, "2026-05-02"),
    }
    run_sql(engine, 'UPDATE appointments SET "deletedAt" = now() WHERE id = :i', i=ids["gone"])
    one(engine, 'INSERT INTO appointment_prescriptions ("tenantId", "appointmentId", "patientId",'
                ' "doctorId") VALUES (:t, :a, :p, :d)', t=mine["tenant"], a=ids["done"],
        p=me["id"], d=mine["doctor"])
    ids["rx"] = run_sql(engine, 'SELECT id::text FROM appointment_prescriptions WHERE'
                                ' "appointmentId" = :a', a=ids["done"])[0][0]
    bills = {
        "paid": invoice(engine, mine, me, "2026-05-01 01:00:00", appointmentId=ids["done"],
                        status="paid", amountPaid=500, amountDue=0, discount=10.5,
                        items=(("Consultation", 500), ("Dressing", 99.5)),
                        refundStatus="pending"),
        "cash": invoice(engine, mine, me, "2026-04-01 12:00:00", status="paid",
                        paymentMethod="cash", paidAt="2026-04-02 23:45:00", dueDate="2026-04-09"),
        "open": invoice(engine, second, me, "2026-03-01 12:00:00", appointmentId=ids["missed"]),
        "hidden": invoice(engine, foreign, me, "2026-02-01 12:00:00"),
        "theirs": invoice(engine, mine, other, "2026-02-02 12:00:00"),
    }
    for amount, state, at, method in ((200, "success", "2026-05-01 20:00:00", "upi"),
                                      (300, "success", "2026-05-02 20:00:00", "card"),
                                      (1, "failed", "2026-05-03 20:00:00", "upi")):
        one(engine, 'INSERT INTO patient_payments ("tenantId", "invoiceId", amount, method,'
                    ' status, "paidAt") VALUES (:t, :i, :a, :m, :s, :at)', t=mine["tenant"],
            i=bills["paid"], a=amount, m=method, s=state, at=at)
    one(engine, 'INSERT INTO patient_refunds ("tenantId", "invoiceId", amount, reason, status,'
                ' "createdAt") VALUES (:t, :i, 50, \'r\', \'pending\', \'2026-05-04 10:00:00\')',
        t=mine["tenant"], i=bills["paid"])
    for label, value in {**{f"a.{k}": v for k, v in ids.items()},
                         **{f"i.{k}": v for k, v in bills.items()}}.items():
        call.alias(value, label)
    for label, value in bills.items():
        call.alias(number_of(engine, value), f"n.{label}")

    who = bearer(me, mine)

    def get(step, path, headers=None):
        return call(step, "GET", path, who if headers is None else headers)

    get("appointments", "/appointments")
    get("appointments other", "/appointments", bearer(other))
    get("appointments unlinked", "/appointments", bearer(loose))
    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    for path in ("/appointments", "/invoices", f"/appointments/{ids['plain']}"):
        label = path.split("/")[1] + ("/ID" if path.count("/") > 1 else "")
        get(f"ghost {label}", path, bearer(ghost))
        get(f"anonymous {label}", path, {})
        get(f"staff {label}", path, scenario.headers(mine))
    for name in ("done", "plain", "hidden", "theirs", "gone"):
        get(f"appointment {name}", f"/appointments/{ids[name]}")
    get("appointment bad id", "/appointments/abc")
    get("invoices", "/invoices")
    get("invoices other", "/invoices", bearer(other))
    get("invoices unlinked", "/invoices", bearer(loose))
    for name, value in bills.items():
        get(f"invoice {name}", f"/invoices/{value}")
    get("invoice bad id", "/invoices/abc")

    def document(step, path, headers=None):
        sent = {**(who if headers is None else headers), "x-real-ip": fresh_ip()}
        response = client.request("GET", BASE + path, headers=sent)
        if response.status_code == 200:
            call.note(step, [response.status_code, response.headers["content-type"],
                             response.headers["content-disposition"],
                             response.content[:4].decode()])
        else:
            call.log.append((step, response.status_code, call.clean(response.json())))

    document("pdf", f"/invoices/{bills['paid']}/pdf")
    document("pdf attachment", f"/invoices/{bills['cash']}/pdf?disposition=attachment")
    document("pdf odd disposition", f"/invoices/{bills['open']}/pdf?disposition=x")
    document("pdf theirs", f"/invoices/{bills['theirs']}/pdf")
    document("pdf unknown", f"/invoices/{uuid.UUID(int=0)}/pdf")
    document("pdf bad id", "/invoices/abc/pdf")
    document("pdf anonymous", f"/invoices/{bills['paid']}/pdf", {})
    document("pdf staff", f"/invoices/{bills['paid']}/pdf", scenario.headers(mine))
    # An own invoice stays downloadable after the patient leaves that clinic.
    document("pdf former clinic", f"/invoices/{bills['hidden']}/pdf")
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_own_records_only(results):
    assert len(results["appointments"][1]["data"]) == 3
    assert len(results["invoices"][1]["data"]) == 3
    assert results["appointment done"][0] == results["invoice paid"][0] == 200
    for step in ("appointment hidden", "appointment theirs", "invoice theirs", "invoice hidden",
                 "pdf theirs"):
        assert results[step][0] == 404, step
    assert results["pdf"][1][0] == 200 and results["pdf"][1][3] == "%PDF"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
