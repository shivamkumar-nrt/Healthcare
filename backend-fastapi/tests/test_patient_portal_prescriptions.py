"""Portal dashboard, prescriptions, reorder and the patient's PDFs, alone and against NestJS.
Setup: see test_tax_rates.py. PDF pages are text stand-ins, so only status, headers and the
%PDF signature are compared."""

import os
import re
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, bearer, fresh_ip, link, patient, run_sql
from tests.portal_visits import appointment
from tests.test_patient_portal_records import _chart, _insert, _lab, _vital
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"


def _request(engine, clinic, me, prescription, *, status="Completed", mode="pickup",
             address=None, handled="now()"):
    return _insert(engine, "prescription_reorder_requests", tenantId=clinic["tenant"],
                   patientId=me["id"], prescriptionId=prescription, status=status,
                   fulfilmentMode=mode, deliveryAddress=address, requestedAt="2026-05-02 10:00:00",
                   handledAt="2026-05-03 10:00:00" if status != "Pending" else None)


def _untimed(value):
    """Both servers stamp a request as it is made."""
    if isinstance(value, dict):
        return {k: _untimed(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_untimed(v) for v in value]
    if isinstance(value, str) and re.fullmatch(date.today().isoformat() + r"T[\d:.]+Z", value):
        return "<now>"
    return value


def _answer(call, step, response):
    """JSON as the other portal tests keep it; a PDF as its status, headers and signature."""
    if response.headers.get("content-type", "").startswith("application/pdf"):
        call.log.append((step, response.status_code, call.clean({
            "type": response.headers["content-type"],
            "disposition": response.headers.get("content-disposition"),
            "pdf": response.content.startswith(b"%PDF")})))
    else:
        call.log.append((step, response.status_code, _untimed(call.clean(response.json()))))


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    mine, second, foreign = (portal_clinic.build(engine) for _ in range(3))
    for label, value in (("Alpha", mine), ("Beta", second), ("Gamma", foreign)):
        run_sql(engine, "UPDATE tenants SET name = :n WHERE id = :t", n=f"{label} Clinic",
                t=value["tenant"])  # the list is ordered by name
    for name, value in (("mine", mine), ("second", second), ("foreign", foreign)):
        portal_clinic.names(call, value, name)
    me = call.person(patient(engine, mine), "me")
    other = call.person(patient(engine, mine), "other")
    loose = call.person(patient(engine), "loose")
    link(engine, me["id"], second)
    run_sql(engine, 'INSERT INTO pharmacy_pos_settings ("tenantId", "allowRefillHomeDelivery")'
                    " VALUES (:t, true)", t=mine["tenant"])

    first = appointment(engine, mine, me, "2026-05-01", status="completed", reason="Rash")
    later = appointment(engine, mine, me, "2026-06-01", status="completed")
    draft = appointment(engine, second, me, "2026-07-01")
    signed = appointment(engine, second, me, "2026-02-01", status="completed")
    hidden = appointment(engine, foreign, me, "2026-08-01", status="completed")
    theirs = appointment(engine, mine, other, "2026-05-02", status="completed")
    bare = appointment(engine, mine, me, "2026-04-01", status="completed")
    charts = {
        "first": _chart(engine, mine, me, first, "2026-05-01 12:00:00", diagnosis=["Eczema"],
                        items=(("Cream", "5 days", None), ("Tablet", "30 days", None))),
        "later": _chart(engine, mine, me, later, "2026-06-01 12:00:00", diagnosis=["Acne"],
                        items=(("Gel", "Continue", None),)),
        "draft": _chart(engine, second, me, draft, "2026-07-01 12:00:00", signed="draft",
                        diagnosis=["Secret"]),
        "signed": _chart(engine, second, me, signed, "2026-02-01 12:00:00", signed="dispensed",
                         diagnosis=["Acne"], items=(("Wash", "7 days", None),)),
        "hidden": _chart(engine, foreign, me, hidden, "2026-08-01 12:00:00",
                         diagnosis=["Elsewhere"], items=(("X", "1 day", None),)),
        "theirs": _chart(engine, mine, other, theirs, "2026-05-02 12:00:00",
                         diagnosis=["Private"], items=(("Y", "1 day", None),)),
        "bare": _chart(engine, mine, me, bare, "2026-04-01 12:00:00", diagnosis=["Dry skin"]),
    }
    run_sql(engine, 'UPDATE appointment_prescription_items SET "refillCount" = 2 WHERE'
                    ' "prescriptionId" = :i', i=charts["first"])
    run_sql(engine, 'UPDATE appointment_prescription_items SET refills = \'Nil\' WHERE'
                    ' "prescriptionId" = :i', i=charts["later"])
    _request(engine, mine, me, charts["later"], mode="delivery", address="12 Park Road, Pune")
    readings = {"a": _vital(engine, mine, me, first, notes="fine"),
                "b": _vital(engine, second, me, signed, height=1.6),
                "theirs": _vital(engine, mine, other, theirs)}
    at = "2026-04-01 12:00:00"
    labs = {
        "final": _lab(engine, mine, me, "Report Ready", [(at, "Normal"), (at, "High")], ready=at,
                      day="2026-03-05"),
        "interim": _lab(engine, mine, me, "Processing", [(at, "Normal"), (None, "High")],
                        day="2026-03-04"),
        "none": _lab(engine, mine, me, "Processing", [(None, None)], day="2026-03-03"),
        "sent": _lab(engine, second, me, "Delivered", [(None, None)], day="2026-01-15"),
        "hidden": _lab(engine, foreign, me, "Report Ready", [(at, "Normal")], ready=at),
        "theirs": _lab(engine, mine, other, "Report Ready", [(at, "Normal")], ready=at),
    }
    for group, values in (("a", {"first": first, "later": later, "draft": draft, "signed": signed,
                                 "theirs": theirs, "bare": bare, "hidden": hidden}),
                          ("rx", charts), ("v", readings), ("lab", labs)):
        for label, value in values.items():
            call.alias(value, f"{group}.{label}")
    for index, row in enumerate(run_sql(
            engine, 'SELECT i.id::text FROM appointment_prescription_items i JOIN'
                    ' appointment_prescriptions r ON r.id = i."prescriptionId" WHERE'
                    ' r."patientId" = :p ORDER BY r."prescribedAt", i."sortOrder"', p=me["id"])):
        call.alias(row[0], f"item{index}")
    for who_, label in ((me, "me"), (other, "other")):
        for index, row in enumerate(run_sql(
                engine, 'SELECT l.id::text FROM patient_tenant_links l WHERE l."patientId" = :p'
                        ' ORDER BY l."createdAt", l.id', p=who_["id"])):
            call.alias(row[0], f"link.{label}{index}")
        for index, row in enumerate(run_sql(
                engine, 'SELECT i.id::text FROM appointment_prescription_items i JOIN'
                        ' appointment_prescriptions r ON r.id = i."prescriptionId" WHERE'
                        ' r."patientId" = :p ORDER BY r."prescribedAt", i."sortOrder"',
                p=who_["id"])):
            call.alias(row[0], f"{label}.item{index}")

    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    who = {"me": bearer(me, mine), "other": bearer(other), "loose": bearer(loose),
           "ghost": bearer(ghost), "anonymous": {}, "staff": scenario.headers(mine)}

    def send(step, method, path, headers=None, **kwargs):
        sent = {"x-real-ip": fresh_ip(), **(who["me"] if headers is None else headers)}
        _answer(call, step, client.request(method, BASE + path, headers=sent, **kwargs))

    def everyone(step, method, path, **kwargs):
        for name, headers in who.items():
            send(f"{step} {name}", method, path, headers, **kwargs)

    everyone("dashboard", "GET", "/dashboard")
    everyone("list", "GET", "/prescriptions")
    missing = str(uuid.UUID(int=0))

    for name, key in (("first", "first"), ("later", "later"), ("bare", "bare")):
        send(f"pdf {name}", "GET", f"/prescriptions/{charts[key]}/pdf")
    send("pdf attachment", "GET", f"/prescriptions/{charts['first']}/pdf?disposition=attachment")
    for step, rid in (("draft", charts["draft"]), ("hidden", charts["hidden"]),
                      ("theirs", charts["theirs"]), ("unknown", missing), ("bad id", "abc")):
        send(f"pdf {step}", "GET", f"/prescriptions/{rid}/pdf")
    for name in ("other", "anonymous", "staff", "ghost"):
        send(f"pdf {name}", "GET", f"/prescriptions/{charts['first']}/pdf", who[name])

    for step, path in (("summary", f"/appointments/{first}/summary/pdf"),
                       ("summary second", f"/appointments/{signed}/summary/pdf"),
                       ("summary theirs", f"/appointments/{theirs}/summary/pdf"),
                       ("summary unknown", f"/appointments/{missing}/summary/pdf"),
                       ("summary bad id", "/appointments/abc/summary/pdf"),
                       ("vitals", f"/vitals/{readings['a']}/pdf"),
                       ("vitals second", f"/vitals/{readings['b']}/pdf"),
                       ("vitals legacy", "/vitals/2026-05-01-120-80/pdf"),
                       ("vitals legacy unknown", "/vitals/2026-05-01-99-99/pdf"),
                       ("vitals theirs", f"/vitals/{readings['theirs']}/pdf"),
                       ("vitals unknown", f"/vitals/{missing}/pdf"),
                       ("vitals bad id", "/vitals/abc/pdf"),
                       ("emr", "/emr/pdf"),
                       ("lab final", f"/lab-reports/{labs['final']}/pdf"),
                       ("lab interim", f"/lab-reports/{labs['interim']}/pdf"),
                       ("lab none", f"/lab-reports/{labs['none']}/pdf"),
                       ("lab sent", f"/lab-reports/{labs['sent']}/pdf"),
                       ("lab hidden", f"/lab-reports/{labs['hidden']}/pdf"),
                       ("lab theirs", f"/lab-reports/{labs['theirs']}/pdf"),
                       ("lab unknown", f"/lab-reports/{missing}/pdf"),
                       ("lab bad id", "/lab-reports/abc/pdf")):
        send(step, "GET", path)
    for name in ("other", "loose", "anonymous", "staff", "ghost"):
        send(f"emr {name}", "GET", "/emr/pdf", who[name])
        send(f"lab final {name}", "GET", f"/lab-reports/{labs['final']}/pdf", who[name])
        send(f"vitals {name}", "GET", f"/vitals/{readings['a']}/pdf", who[name])
        send(f"summary {name}", "GET", f"/appointments/{first}/summary/pdf", who[name])

    def reorder(step, rid, body, headers=None):
        send(step, "POST", f"/prescriptions/{rid}/reorder", headers, json=body)

    for name in ("other", "loose", "anonymous", "staff", "ghost"):
        reorder(f"reorder {name}", charts["first"], {}, who[name])
    reorder("reorder bad id", "abc", {})
    reorder("reorder bad body", charts["first"], {"note": 5, "fulfilmentMode": "x", "extra": 1})
    reorder("reorder bad id and body", "abc", {"note": "n" * 501})
    reorder("reorder long note", charts["first"], {"note": "n" * 501})
    reorder("reorder delivery bad", charts["first"], {"fulfilmentMode": "delivery",
                                                      "deliveryAddress": "short",
                                                      "deliveryPhone": "123"})
    reorder("reorder delivery no address", charts["first"], {"fulfilmentMode": "delivery"})
    reorder("reorder delivery blank", charts["first"], {"fulfilmentMode": "delivery",
                                                        "deliveryAddress": "         "})
    reorder("reorder pickup ignores address", charts["bare"],
            {"deliveryAddress": "x", "deliveryPhone": "bad"})
    reorder("reorder draft", charts["draft"], {})
    reorder("reorder hidden", charts["hidden"], {})
    reorder("reorder theirs", charts["theirs"], {})
    reorder("reorder unknown", missing, {})
    reorder("reorder no delivery clinic", charts["signed"],
            {"fulfilmentMode": "delivery", "deliveryAddress": "12 Park Road, Pune"})
    reorder("reorder no repeats", charts["later"], {"note": "again"})
    reorder("reorder", charts["first"], {"note": "  Please  "})
    reorder("reorder again", charts["first"], {"note": "other"})
    reorder("reorder switch to delivery", charts["first"],
            {"fulfilmentMode": "delivery", "deliveryAddress": " 12 Park Road, Pune ",
             "deliveryPhone": "+919876543210"})
    reorder("reorder bare", charts["bare"], {})
    send("list after", "GET", "/prescriptions")
    send("dashboard after", "GET", "/dashboard")

    for index, row in enumerate(run_sql(
            engine, 'SELECT id::text FROM prescription_reorder_requests WHERE "patientId" = :p'
                    ' ORDER BY "requestedAt", "createdAt"', p=me["id"])):
        call.alias(row[0], f"request{index}")
    call.note("requests", [call.clean(list(r)) for r in run_sql(
        engine, 'SELECT status, note, "fulfilmentMode", "deliveryAddress", "deliveryPhone",'
                ' "appointmentId"::text, "tenantId"::text FROM prescription_reorder_requests'
                ' WHERE "patientId" = :p ORDER BY "requestedAt", note', p=me["id"])])
    call.note("messages", [call.clean(list(r)) for r in run_sql(
        engine, 'SELECT channel::text, direction::text, purpose::text, "deliveryStatus"::text,'
                ' title, body, "templateKey" FROM patient_communications WHERE "patientId" = :p'
                ' ORDER BY body', p=me["id"])])
    call.note("staff notices", sorted((call.clean(list(r)) for r in run_sql(
        engine, 'SELECT title, message, "entityType", type::text FROM notifications WHERE'
                ' "tenantId" = :t', t=mine["tenant"])), key=repr))
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_portal_prescriptions(results):
    for step in ("dashboard me", "list me", "pdf first", "summary", "vitals", "emr", "lab final",
                 "reorder"):
        assert results[step][0] == 200 or results[step][0] == 201, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
