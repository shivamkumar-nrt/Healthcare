"""Portal records, medical summary and health record, alone and against NestJS.
Setup: see test_tax_rates.py."""

import json
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import (Calls, as_results, bearer, link, one, patient, run_sql)
from tests.portal_visits import appointment, invoice, number_of
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"


def _insert(engine, table: str, **values) -> str:
    names = ", ".join(f'"{key}"' for key in values)
    marks = ", ".join(f":{key}" for key in values)
    return one(engine, f"INSERT INTO {table} ({names}) VALUES ({marks})", **values)


def _chart(engine, clinic, me, visit, when, *, signed="prescribed", diagnosis, notes=None,
           items=(), advice=None) -> str:
    run_sql(engine, 'UPDATE appointments SET "prescriptionStatus" = :s WHERE id = :i',
            s=signed, i=visit)
    made = _insert(engine, "appointment_prescriptions", tenantId=clinic["tenant"],
                   appointmentId=visit, patientId=me["id"], doctorId=clinic["doctor"],
                   diagnosis=list(diagnosis), additionalNotes=notes, prescribedAt=when,
                   advice=advice)
    for order, (name, duration, start) in enumerate(items):
        _insert(engine, "appointment_prescription_items", prescriptionId=made, medication=name,
                duration=duration, startFrom=start, sortOrder=order,
                dosage="1 tab" if order else None)
    return made


def _vital(engine, clinic, me, visit, **columns) -> str:
    values = {"bp": "120/80", "pulse": 72, "temp": 98.6, "spo2": 99, "weight": 70,
              "height": 175, "respiratoryRate": 16, "painScore": 0, **columns}
    return _insert(engine, "appointment_vitals", tenantId=clinic["tenant"], appointmentId=visit,
                   patientId=me["id"], **values)


def _document(engine, clinic, me, title, kind, source, mime, **columns) -> str:
    stored = f"/public/uploads/{uuid.uuid4().hex}.bin"
    file = _insert(engine, "file_manager_files", tenantId=clinic["tenant"], storagePath=stored,
                   mimeType=mime, **_file_columns(engine))
    run_sql(engine, "UPDATE file_manager_files SET \"storagePath\" = :s WHERE id = :i",
            s=stored, i=file)
    return _insert(engine, "patient_documents", tenantId=clinic["tenant"], patientId=me["id"],
                   fileId=file, title=title, documentType=kind, source=source,
                   createdAt="2026-04-02 20:00:00", **columns)


def _file_columns(engine) -> dict:
    """The other required columns of a stored file."""
    needed = run_sql(engine, "SELECT column_name, data_type FROM information_schema.columns WHERE"
                             " table_name = 'file_manager_files' AND is_nullable = 'NO' AND"
                             " column_default IS NULL AND column_name NOT IN ('tenantId',"
                             " 'storagePath', 'mimeType')")
    return {name: 1 if kind in ("integer", "bigint", "numeric") else "x" for name, kind in needed}


def _lab(engine, clinic, me, status, tests, **columns) -> str:
    order = f"LAB-{uuid.uuid4().hex[:8]}"
    run_sql(engine, 'INSERT INTO lab_orders (id, "tenantId", "patientId", "doctorId",'
                    ' "orderDate", status, "reportReadyAt", "reportSentAt") VALUES (:id, :t, :p,'
                    " :d, :day, :s, :ready, :sent)", id=order, t=clinic["tenant"], p=me["id"],
            d=clinic["doctor"], day=columns.get("day", "2026-03-01"), s=status,
            ready=columns.get("ready"), sent=columns.get("sent"))
    for index, (verified, flag) in enumerate(tests):
        test = run_sql(engine, "SELECT column_name, data_type FROM information_schema.columns"
                               " WHERE table_name = 'lab_tests' AND is_nullable = 'NO' AND"
                               " column_default IS NULL")
        values = {name: 1 if kind in ("integer", "numeric") else "x" for name, kind in test}
        values |= {"id": f"{order}-{index}", "tenantId": clinic["tenant"], "shortName": f"{order}-{index}"}
        _insert(engine, "lab_tests", **values)
        item = one(engine, 'INSERT INTO lab_order_items ("orderId", "testId", "testName",'
                           ' "shortName", "verifiedAt") VALUES (:o, :t, :n, :n, :v)', o=order,
                   t=f"{order}-{index}", n=f"Test {index}", v=verified)
        if flag:
            _insert(engine, "lab_result_entries", orderItemId=item, paramName="p", flag=flag)
    return order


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

    first = appointment(engine, mine, me, "2026-05-01", status="completed", reason="Rash",
                        notes="itchy")
    later = appointment(engine, mine, me, "2026-06-01", status="completed")
    draft = appointment(engine, second, me, "2026-07-01")
    signed = appointment(engine, second, me, "2026-02-01", status="completed", reason="")
    hidden = appointment(engine, foreign, me, "2026-08-01", status="completed")
    theirs = appointment(engine, mine, other, "2026-05-02", status="completed")
    notes = ("Clinical\n[START_CONSULTATION_SYMPTOMS]\nitch\nred\n"
             "[START_CONSULTATION_ALLERGIES]\ndust\n[START_CONSULTATION_FOLLOW_UP_NOTES]\nsoon")
    charts = {
        "first": _chart(engine, mine, me, first, "2026-05-01 12:00:00", notes=notes,
                        diagnosis=["Eczema", " eczema ", "Acne vulgaris!"], advice=" rest ",
                        items=(("Old cream", "5 days", None), ("Keep", None, None),
                               ("Long", "2 years", "Day 3"))),
        "later": _chart(engine, mine, me, later, "2026-06-01 12:00:00", diagnosis=[],
                        notes="[START_CONSULTATION_EXAMINATION]\nclear",
                        items=(("Keep", "Continue", None), ("Weeks", "x two weeks", None),
                               ("Soon", "1 month", "After 3 years"))),
        "draft": _chart(engine, second, me, draft, "2026-07-01 12:00:00", signed="draft",
                        diagnosis=["Secret"]),
        "signed": _chart(engine, second, me, signed, None, signed="dispensed",
                         diagnosis=["Acne vulgaris!"]),
        "hidden": _chart(engine, foreign, me, hidden, "2026-08-01 12:00:00",
                         diagnosis=["Elsewhere"]),
        "theirs": _chart(engine, mine, other, theirs, "2026-05-02 12:00:00",
                         diagnosis=["Private"]),
    }
    run_sql(engine, 'UPDATE appointment_prescriptions SET "createdAt" = \'2026-02-01 10:00:00\''
                    " WHERE id = :i", i=charts["signed"])
    readings = {
        "first": _vital(engine, mine, me, first, notes="fine"),
        "small": _vital(engine, second, me, signed, height=1.6, weight=55.55, temp=99),
        "none": _vital(engine, mine, me, later, height=0),
        "theirs": _vital(engine, mine, other, theirs),
    }
    documents = {
        "mine": _document(engine, mine, me, "Upload", "UPLOADED_DOCUMENT", "PATIENT_PORTAL",
                          "application/pdf"),
        "outside": _document(engine, second, me, "Blood", "EXTERNAL_LAB_REPORT",
                             "PATIENT_PORTAL", "image/png", externalLabName="Acme"),
        "hidden": _document(engine, foreign, me, "Hidden", "UPLOADED_DOCUMENT", "PATIENT_PORTAL",
                            "image/png"),
    }
    at = "2026-04-01 12:00:00"
    labs = {
        "final": _lab(engine, mine, me, "Report Ready", [(at, "Normal"), (at, "High")], ready=at,
                      day="2026-03-05"),
        "interim": _lab(engine, mine, me, "Processing", [(at, "Normal"), (None, "High")],
                        day="2026-03-04"),
        "none": _lab(engine, mine, me, "Processing", [(None, None)], day="2026-03-03"),
        "sent": _lab(engine, second, me, "Delivered", [(None, None)], day="2026-01-15"),
        "hidden": _lab(engine, foreign, me, "Report Ready", [(at, "Normal")], ready=at),
    }
    bill = invoice(engine, mine, me, "2026-05-01 01:00:00", appointmentId=first)
    plan = {"tenantId": mine["tenant"], "patientId": me["id"], "estimateNo": "E-1",
            "planType": "PROCEDURE", "name": "Glow plan", "advisedByUserId": mine["doctor"],
            "advisedByName": "Asha", "advisedOn": "2026-05-01", "validTill": "2099-01-01",
            "items": json.dumps([{"name": "Peel", "sessions": 2, "rate": 100, "gstPercent": 18,
                                  "hidden": "x"}])}
    required = run_sql(engine, "SELECT column_name, data_type FROM information_schema.columns"
                               " WHERE table_name = 'patient_advised_plans' AND is_nullable = 'NO'"
                               " AND column_default IS NULL")
    for name, kind in required:
        plan.setdefault(name, 1 if kind in ("integer", "numeric") else "x")
    plans = [_insert(engine, "patient_advised_plans", **{**plan, "status": status,
                                                         "estimateNo": f"E-{status}"})
             for status in ("ADVISED", "SUPERSEDED", "DECLINED")]

    for group, values in (("a", {"first": first, "later": later, "draft": draft,
                                 "signed": signed, "theirs": theirs}), ("rx", charts),
                          ("v", readings), ("doc", documents), ("lab", labs),
                          ("plan", dict(enumerate(plans)))):
        for label, value in values.items():
            call.alias(value, f"{group}.{label}")
    call.alias(bill, "bill")
    call.alias(number_of(engine, bill), "bill.number")
    for index, row in enumerate(run_sql(
            engine, 'SELECT i.id::text FROM appointment_prescription_items i JOIN'
                    ' appointment_prescriptions r ON r.id = i."prescriptionId" WHERE'
                    ' r."patientId" = :p ORDER BY r."prescribedAt", i."sortOrder"', p=me["id"])):
        call.alias(row[0], f"item{index}")
    for index, row in enumerate(run_sql(
            engine, 'SELECT "storagePath" FROM file_manager_files f JOIN patient_documents d'
                    ' ON d."fileId" = f.id WHERE d."patientId" = :p ORDER BY d.title',
            p=me["id"])):
        call.alias(row[0], f"file{index}")

    for path in ("/records", "/emr", "/health-record"):
        name = path[1:]
        call(f"{name} me", "GET", path, bearer(me, mine))
        call(f"{name} other", "GET", path, bearer(other))
        call(f"{name} unlinked", "GET", path, bearer(loose))
        call(f"{name} ghost", "GET", path,
             bearer({"id": str(uuid.uuid4()), "email": "g@example.test"}))
        call(f"{name} anonymous", "GET", path, {})
        call(f"{name} staff", "GET", path, scenario.headers(mine))
    return _timeless(call.log)


def _timeless(value):
    """Readings are stamped by the database as each run inserts them."""
    if isinstance(value, dict):
        return {k: "<time>" if k == "recordedAt" else _timeless(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_timeless(v) for v in value]
    return value


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_own_linked_records_only(results):
    for name in ("records", "emr", "health-record"):
        assert results[f"{name} me"][0] == 200, results[f"{name} me"]
        mine = json.dumps(results[f"{name} me"][1])
        # As in NestJS the health record also shows the clinic's unsigned drafts.
        unsigned = () if name == "health-record" else ("Secret",)
        for secret in ("Private", "Elsewhere", *unsigned, "<a.theirs>", "Hidden"):
            assert secret not in mine, (name, secret)


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
