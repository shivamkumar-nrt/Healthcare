"""GET appointments/:id/summary (the printed sheet as data), alone and against NestJS, and the
patient's booking confirmation that POST /appointments writes. Setup: see test_tax_rates.py."""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import differences
from tests.test_appointment_reads import GRANTS, insert, visit
from tests.test_appointment_writes import MONDAY
from tests.test_appointments import doctor
from tests.test_consultation_summary import Calls
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

NOTES = ("Itchy rash for a week\n\n[START_CONSULTATION_SYMPTOMS]\nItching\n  Redness \n"
         "[START_CONSULTATION_ALLERGIES]\nPenicillin\nDust\n"
         "[START_CONSULTATION_FOLLOW_UP_NOTES]\nBring the old report\n"
         "[START_CONSULTATION_EXAMINATION]\nPatches on both forearms ≈ 6% body surface\n")


def sql(engine, statement, **params):
    with engine.begin() as c:
        result = c.execute(text(statement), params)
        return [dict(r) for r in result.mappings()] if result.returns_rows else None


def run(client, engine) -> list:
    r = Calls(client, engine)
    ids, call = r.ids, r.call
    t = ids["tenant"]
    other = clinic_with(engine, *GRANTS)
    with engine.begin() as c:
        c.execute(text('UPDATE patients SET gender = \'Female\', "bloodGroup" = \'O+\','
                       ' "dateOfBirth" = \'1990-06-15\', allergies = ARRAY[\'Latex\', \'dust\']'
                       ' WHERE id = :p'), {"p": ids["patient"]})
        insert(c, "branding_settings", returning=False, tenantId=t, appName="  Skin ‘Care’ ",
               tagline="Healthy skin", website="skin.example.test", metaTitle="Skin Care Pvt Ltd",
               primaryColor="#112233")
        c.execute(text('UPDATE branches SET city = \'Pune\', state = \'MH\', street = \'1 Road\','
                       ' zip = \'411001\', code = \'MAIN\' WHERE id = :b'), {"b": ids["branch"]})
        c.execute(text("UPDATE branches SET code = 'ANX' WHERE id = :b"), {"b": ids["second"]})

        video = visit(c, ids, MONDAY, "11:00", visitType="Teleconsultation")
        done = visit(c, ids, MONDAY, "11:30", status="completed")
    r.names.update({video: "<video>", done: "<done>"})
    missing = str(uuid.uuid4())

    def book(step, start, patient="patient", **extra):
        data = call(step, "POST", "", json={
            "patientId": ids[patient], "doctorId": ids["asha"], "departmentId": ids["dept"],
            "branchId": ids["branch"], "appointmentDate": MONDAY, "startTime": start, **extra})
        return data["id"]

    full = book("book full", "09:00", reason="Acne check")
    bare = book("book bare", "09:15", "second_patient")
    call("vitals", "PUT", f"/{full}/vitals", json={"bp": "120/80", "pulse": 72, "temp": 98.6,
                                                  "spo2": 99, "weight": 60.5, "height": 165})
    call("bare before", "GET", f"/{bare}/summary")
    items = [
        {"medication": "Clobetasol Gel", "dosage": "0.05%", "frequency": "Twice daily",
         "duration": "7 days", "type": "Gel", "route": "Topical", "quantity": "30 g"},
        {"medication": "Cetirizine", "dosage": "10 mg", "instructions": " at night "}]
    call("save", "PUT", f"/{full}/prescription", json={
        "diagnosis": ["Acne vulgaris (L70.0)", "Rosacea", "Eczema (not a code)"],
        "additionalNotes": NOTES, "items": items,
        "dietInclude": ["Water", "Fruit"], "dietAvoid": ["Oily food"], "dietNotes": "Light meals",
        "exercises": [{"activity": "Walk", "detail": "30 min"}],
        "followUpDate": "2027-03-22", "followUpTime": "10:00", "followUpCount": 2,
        "followUpFrequency": "weekly", "followUpTests": ["CBC", "cbc", "LFT"],
        "followUpMonitoring": ["BP"], "precautions": ["Avoid sun"], "redFlags": [],
        "advice": "1. Wash face\n- Use sunscreen\n• Sleep well", "generalInstructions": "After food",
        "advisedProcedures": [{"name": "Chemical Peel", "instruction": "Mild", "date": "2027-04-01"}]})
    call("full", "GET", f"/{full}/summary")
    for template in ("classic", "minimal", "rx-pad", "bold", "nonsense", ""):
        call(f"template {template or 'empty'}", "GET", f"/{full}/summary?template={template}")
    call("template twice", "GET", f"/{full}/summary?template=bold&template=minimal")
    sql(engine, 'INSERT INTO appointment_diagnosis_gradings ("tenantId", "appointmentId",'
                ' "patientId", "diagnosisDescription", scores, "generatedText",'
                ' "severeByDefinition", "assessedAt") VALUES (:t, :a, :p, \'Acne\','
                ' CAST(:scores AS jsonb), \'Body surface area involved ~ 6%\', true,'
                ' \'2027-03-01\')', t=t, a=full, p=ids["patient"],
        scores=json.dumps([{"kind": "lesion", "field": "Papules", "value": 4},
                           {"kind": "location", "field": "Face", "value": 0},
                           {"kind": "associated", "field": "Scarring", "value": 2}]))
    call("graded", "GET", f"/{full}/summary")
    sql(engine, 'UPDATE appointment_diagnosis_gradings SET "generatedText" = \'about 6%\','
                ' "severeByDefinition" = false WHERE "tenantId" = :t', t=t)
    call("graded other text", "GET", f"/{full}/summary")
    sql(engine, 'DELETE FROM appointment_diagnosis_gradings WHERE "tenantId" = :t', t=t)
    with engine.begin() as c:
        insert(c, "patient_diagnosis_assessments", returning=False, tenantId=t,
               patientId=ids["patient"], appointmentId=full, diagnosisName="Acne",
               severityTier="MODERATE", grade=3.5, gradeScale="IGA", notes="Stable",
               assessedAt="2027-03-01")
    call("assessed", "GET", f"/{full}/summary")
    sql(engine, "UPDATE appointments SET \"tokenNumber\" = 'T-009' WHERE id = :a", a=full)

    # A paid bill, a partial one and none.
    call("bill pending", "GET", f"/{full}/summary")
    sql(engine, 'UPDATE patient_invoices SET status = \'paid\', "amountPaid" = total,'
                ' "amountDue" = 0, "paymentMethod" = \'UPI\' WHERE "appointmentId" = :a', a=full)
    call("bill paid", "GET", f"/{full}/summary")
    sql(engine, 'UPDATE patient_invoices SET status = \'partial\', "amountPaid" = 100,'
                ' "amountDue" = 1234567.5, total = 1234667.5 WHERE "appointmentId" = :a', a=full)
    call("bill partial", "GET", f"/{full}/summary")
    sql(engine, 'DELETE FROM patient_invoices WHERE "appointmentId" = :a', a=full)
    call("bill none", "GET", f"/{full}/summary")

    # The clinic's own print settings: a default design and sections left off the sheet.
    sql(engine, "INSERT INTO consultation_layout_settings (\"tenantId\", sections, \"printTemplate\")"
                " VALUES (:t, CAST(:s AS jsonb), 'bold')",
        t=t, s=json.dumps({name: {"enabled": True, "defaultOpen": True, "showInPrint": False,
                                  "order": i} for i, name in enumerate((
            "symptoms", "diagnosisGrading", "allergies", "followUp"))}))
    call("layout default design", "GET", f"/{full}/summary")
    call("layout override design", "GET", f"/{full}/summary?template=rx-pad")
    sql(engine, "UPDATE consultation_layout_settings SET sections = CAST(:s AS jsonb)"
                " WHERE \"tenantId\" = :t",
        t=t, s=json.dumps({name: {"enabled": True, "defaultOpen": True, "showInPrint": False,
                                  "order": i} for i, name in enumerate((
            "chiefComplaint", "diagnosis", "prescriptions", "clinicalNotes", "labOrders",
            "procedures", "notes", "referral", "doctorNote"))}))
    call("layout everything off", "GET", f"/{full}/summary")
    sql(engine, "UPDATE consultation_layout_settings SET sections = '{}'::jsonb,"
                " \"printTemplate\" = 'classic' WHERE \"tenantId\" = :t", t=t)
    call("layout reset", "GET", f"/{full}/summary")

    # Other visits, and the refusals.
    call("bare", "GET", f"/{bare}/summary")
    call("video", "GET", f"/{video}/summary")
    call("completed", "GET", f"/{done}/summary")
    call("refused", "GET", f"/{full}/summary", "nobody")
    call("bad id", "GET", "/abc/summary")
    call("unknown", "GET", f"/{missing}/summary")
    foreign = client.get(f"/api/v1/appointments/{full}/summary",
                         headers=scenario.headers(other, "director"))
    r.log.append(("foreign clinic", foreign.status_code, r.clean(foreign.json())))
    return _plain(r.log)


def _plain(log: list) -> list:
    """Patient numbers are unique across the database, so the two runs cannot share them."""
    return [(step, status, json.loads(re.sub(r"P-[0-9a-f]{6}", "P-<n>", json.dumps(body))))
            for step, status, body in log]


# -- POST /appointments tells the patient their booking is confirmed -------------------------

def booking_run(client, engine) -> list:
    r = Calls(client, engine)
    ids, call = r.ids, r.call
    t = ids["tenant"]
    with engine.begin() as c:
        c.execute(text("UPDATE patients SET email = 'patient@example.test', phone = '9000000001'"
                       " WHERE id = :p"), {"p": ids["patient"]})
        c.execute(text("UPDATE tenants SET name = 'Skin Clinic' WHERE id = :t"), {"t": t})
        c.execute(text("UPDATE users SET email = 'asha@example.test' WHERE id = :d"),
                  {"d": ids["asha"]})

    def book(step, start, **extra):
        return call(step, "POST", "", json={
            "patientId": ids["patient"], "doctorId": ids["asha"], "departmentId": ids["dept"],
            "branchId": ids["branch"], "appointmentDate": MONDAY, "startTime": start, **extra})

    first = book("book", "09:00")
    book("book second", "09:15")
    r.names[first["id"]] = "<first>"
    book("refused slot", "09:00")  # taken: nothing may be written for it
    call("cancel", "PUT", f"/{first['id']}/status", json={"status": "cancelled",
                                                          "cancellationReason": "x"})
    r.rows("patient notices",
           'SELECT title, message, type::text, "entityType", "actionLabel", "actionUrl"'
           ' FROM patient_notifications WHERE "tenantId" = :t'
           ' ORDER BY "entityType", message')
    r.rows("staff notices",
           'SELECT title, "entityType" FROM notifications WHERE "tenantId" = :t'
           ' ORDER BY "entityType", title')
    return [(step, status, json.loads(re.sub(r"INV-\d{8}-\d{4}", "INV-<n>", json.dumps(body))))
            for step, status, body in r.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return {s: (c, b) for s, c, b in run(TestClient(app, raise_server_exceptions=False),
                                         app.state.engine)}


@pytest.fixture(scope="module")
def booked(app):  # noqa: F811
    return {s: (c, b) for s, c, b in booking_run(TestClient(app, raise_server_exceptions=False),
                                                 app.state.engine)}


def test_summary_view_answers(results):
    for step in ("full", "template minimal", "template rx-pad", "template bold", "graded",
                 "assessed", "bill paid", "layout default design", "bare", "video", "completed"):
        assert results[step][0] == 200, (step, results[step])
    data = results["full"][1]["data"]
    assert data["template"] == "classic" and data["title"] == "SKIN CONSULTATION"
    assert results["template bold"][1]["data"]["template"] == "bold"
    assert results["template nonsense"][1]["data"]["template"] == "classic"
    assert results["layout default design"][1]["data"]["template"] == "bold"
    assert data["diagnoses"][0] == {"name": "Acne vulgaris", "code": "L70.0"}
    assert data["content"]["symptoms"] == ["Itching", "Redness"]
    assert results["refused"][0] == 403 and results["foreign clinic"][0] == 404
    assert results["bad id"][0] == 400 and results["unknown"][0] == 404


def test_booking_writes_patient_notice(booked):
    notices = booked["patient notices"][1]
    assert any(n["entityType"] == "patient_appointment_created" for n in notices), notices
    assert booked["book"][0] == 201 and booked["refused slot"][0] >= 400


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_summary_view_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_booking_notice_matches_nestjs(app, booked):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = booking_run(client, app.state.engine)
    report = differences(theirs, booked)
    assert not report, report
