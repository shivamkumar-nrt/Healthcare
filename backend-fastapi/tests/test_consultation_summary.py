"""Prescription save and send, the printed documents, the meeting retry and the AI routes of an
appointment, alone and against NestJS. PDF pages are text stand-ins, so only status, headers and
the %PDF signature are compared; the AI routes are driven only as far as the model call, with no
provider keys configured. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.pharmacy_support import medicine
from tests.test_appointment_reads import insert, visit
from tests.test_appointment_writes import MONDAY, Run
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


class Calls(Run):
    def call(self, step, method, path, who="director", **kwargs):
        response = self.client.request(method, "/api/v1/appointments" + path,
                                       headers=scenario.headers(self.clinic, who), **kwargs)
        if response.headers.get("content-type", "").startswith("application/pdf"):
            self.log.append((step, response.status_code, self.clean({
                "type": response.headers["content-type"],
                "disposition": response.headers.get("content-disposition"),
                "pdf": response.content.startswith(b"%PDF")})))
            return None
        body = response.json()
        self.log.append((step, response.status_code, self.clean(body)))
        return body.get("data")


def run(client, engine) -> list:
    r = Calls(client, engine)
    ids, call = r.ids, r.call
    t = ids["tenant"]
    ids["gel"] = medicine(engine, t, "Clobetasol Gel", f"G{uuid.uuid4().hex[:5]}",
                          dosageForm="Gel", strength="0.05%")
    r.names[ids["gel"]] = "<gel>"

    def book(step, start, patient="patient", **extra):
        data = call(step, "POST", "", json={
            "patientId": ids[patient], "doctorId": ids["asha"], "departmentId": ids["dept"],
            "branchId": ids["branch"], "appointmentDate": MONDAY, "startTime": start, **extra})
        return data["id"]

    first = book("first", "09:00", reason="Acne")
    second = book("second", "09:15", "second_patient")
    third = book("third", "09:30")
    with engine.begin() as c:
        video = visit(c, ids, MONDAY, "11:00", visitType="Teleconsultation")
        done = visit(c, ids, MONDAY, "11:30", status="completed")
    for key, value in (("video", video), ("done", done)):
        r.names[value] = f"<{key}>"
    missing = str(uuid.uuid4())
    one, two, three = f"/{first}", f"/{second}", f"/{third}"

    # -- PUT :id/prescription ------------------------------------------------------------
    call("save refused", "PUT", one + "/prescription", "nobody", json={"items": []})
    call("save empty", "PUT", one + "/prescription", json={})
    call("save bad", "PUT", one + "/prescription", json={
        "entryMode": "x", "status": "y", "diagnosis": "a", "additionalNotes": 5,
        "items": [{"medication": "", "medicineId": "z", "dosage": 4, "refillCount": 30,
                   "refillValidUntil": "soon", "zz": 1}, 7],
        "dietInclude": {}, "exercises": [{"activity": ""}], "followUpDate": "x",
        "followUpTime": "9:00", "followUpCount": 99, "followUpFrequency": "yearly",
        "advisedProcedures": [{"name": ""}], "aiState": {"reportProgress": 101,
                                                         "suggestions": [{}], "zz": 1}, "yy": 2})
    call("save bad id", "PUT", "/abc/prescription", json={"items": []})
    call("save bad id and body", "PUT", "/abc/prescription", json={})
    call("save unknown", "PUT", f"/{missing}/prescription", json={"items": []})
    call("save completed", "PUT", f"/{done}/prescription", json={"items": []})
    call("save empty list", "PUT", one + "/prescription", json={"items": []})
    items = [
        {"medication": " Clobetasol Gel ", "dosage": " 0.05% ", "frequency": "Twice daily",
         "duration": "7 days", "quantity": "1 tube", "refillCount": 2,
         "refillValidUntil": "2027-12-31", "id": str(uuid.uuid4())},
        {"medication": "Unknown Syrup", "medicineId": str(uuid.uuid4()), "type": "Syrup",
         "instructions": "  after food "},
        {"medication": "   "},
        {"medication": "Linked", "medicineId": ids["gel"], "route": "Topical", "refills": "Nil"},
    ]
    call("save", "PUT", one + "/prescription", json={
        "diagnosis": [" Acne ", "", "Rosacea"], "additionalNotes": " review ", "items": items,
        "dietInclude": ["Water"], "dietAvoid": [" Oily "], "dietNotes": " light ",
        "exercises": [{"activity": " Walk ", "detail": " 30 min "}, {"activity": "  "}],
        "followUpDate": "2027-03-02", "followUpTime": "10:00", "followUpCount": 2,
        "followUpFrequency": "weekly", "followUpTests": ["CBC"], "followUpMonitoring": ["BP"],
        "plannedProcedures": ["Peel", "peel", "Laser"], "procedureInstructions": " careful ",
        "advice": " rest ", "generalInstructions": "after meals", "precautions": ["Sun"],
        "redFlags": ["Swelling"], "entryMode": "manual"})
    call("get saved", "GET", one + "/prescription")
    call("save again", "PUT", one + "/prescription", json={
        "items": items[:1], "followUpDate": "2027-03-02", "followUpTime": "10:00",
        "advisedProcedures": [{"procedureId": str(uuid.uuid4()), "name": " Chemical  Peel ",
                               "instruction": " avoid sun ", "date": "2027-04-01"},
                              {"name": "chemical peel"}, {"name": "Duplicate"},
                              {"name": "Bad date", "date": "2027-02-30"}]})
    call("save moved follow-up", "PUT", one + "/prescription", json={
        "items": items[:1], "followUpDate": "2027-03-03", "followUpTime": "10:15",
        "plannedProcedures": ["Peel"]})
    call("save no follow-up", "PUT", one + "/prescription", json={"items": items[:1]})
    call("save draft", "PUT", two + "/prescription",
         json={"items": items[:1], "status": "drafted", "entryMode": "ai"})
    call("save draft again", "PUT", two + "/prescription",
         json={"items": [], "status": "drafted"})
    call("save ai", "PUT", two + "/prescription", json={
        "entryMode": "ai", "items": items[3:], "aiState": {
            "transcript": ["hello", 5, True], "reportReady": 1 == 1, "reportProgress": "50",
            "reportStep": " done ", "aiReportSections": {"a": 1, "b": 0},
            "reportPayload": {"x": 1}, "suggestions": [
                {"medication": " Gel ", "dosage": "1", "refillCount": "3", "timing": " am "},
                {"medication": "  "}],
            "recording": {"url": "/public/uploads/a.webm", "mimeType": "audio/webm",
                          "fileName": "a.webm", "sizeBytes": 10.4},
            "requestDebug": {"generatedAt": "now", "transcript": "t",
                             "prompts": [{"provider": " p ", "userPrompt": " u "}, {}]}}})
    call("save intake", "PUT", three + "/prescription", json={
        "items": [], "aiState": {"reportPayload": {"prePrescriptionIntake": {
            "chiefComplaint": " itch ", "symptoms": ["a", 1, " b "], "zz": 1}}}})
    call("save intake empty", "PUT", three + "/prescription", json={
        "items": [], "entryMode": "manual", "aiState": {"reportPayload": {}}})
    call("save video", "PUT", f"/{video}/prescription", json={"items": items[:1]})
    r.rows("prescriptions",
           'SELECT "appointmentId"::text, diagnosis::text, "additionalNotes", "dietInclude"::text,'
           ' "dietAvoid"::text, "dietNotes", exercises::text, "followUpDate"::text,'
           ' "followUpTime", "followUpCount", "followUpFrequency", "followUpStatus",'
           ' "followUpAppointmentId" IS NOT NULL, "followUpTests"::text, "followUpMonitoring"::text,'
           ' precautions::text, "redFlags"::text, "plannedProcedures"::text,'
           ' "procedureInstructions", advice, "generalInstructions", "advisedProcedures"::text,'
           ' "entryMode", "aiState"::text, "prescribedAt" IS NOT NULL, "prescribedByUserId"::text'
           ' FROM appointment_prescriptions WHERE "tenantId" = :t ORDER BY "appointmentId"')
    r.rows("items",
           'SELECT p."appointmentId"::text, i.medication, i."medicineId"::text, i.type, i.dosage,'
           ' i.frequency, i.route, i.duration, i.instructions, i.quantity, i.refills,'
           ' i."refillCount", i."refillValidUntil"::text, i."sortOrder" FROM'
           ' appointment_prescription_items i JOIN appointment_prescriptions p ON'
           ' p.id = i."prescriptionId" WHERE p."tenantId" = :t'
           ' ORDER BY p."appointmentId", i."sortOrder", i.medication')
    r.rows("visits",
           'SELECT id::text, "prescriptionStatus", "prescribedAt" IS NOT NULL, reason,'
           ' "appointmentDate"::text, "startTime", "endTime", "tokenNumber", status::text,'
           ' "rescheduledFromAppointmentId" IS NOT NULL FROM appointments WHERE "tenantId" = :t'
           ' ORDER BY "appointmentDate", "startTime", id')
    r.rows("notices",
           'SELECT message, "entityType", type::text FROM patient_notifications'
           ' WHERE "tenantId" = :t AND "entityType" IN (\'patient_follow_up_booked\','
           ' \'patient_prescription_ready\') ORDER BY "entityType", message, "actionLabel"')

    # -- send, documents --------------------------------------------------------------------
    call("send refused", "POST", one + "/prescription/send", "nobody")
    call("send bad id", "POST", "/abc/prescription/send")
    call("send unknown", "POST", f"/{missing}/prescription/send")
    call("send", "POST", one + "/prescription/send")
    call("send twice", "POST", one + "/prescription/send")
    r.rows("send notices",
           'SELECT message, "entityType", "actionLabel", "actionUrl" FROM'
           ' patient_notifications WHERE "tenantId" = :t AND "entityType" = \'patient_prescription_ready\''
           ' ORDER BY "actionLabel"')
    for name in ("prescription", "summary", "lab-orders"):
        path = f"/{{}}/{name}/pdf"
        call(f"{name} pdf", "GET", path.format(first))
        call(f"{name} pdf attachment", "GET", path.format(first) + "?disposition=attachment")
        call(f"{name} pdf bare", "GET", path.format(third))
        call(f"{name} pdf refused", "GET", path.format(first), "nobody")
        call(f"{name} pdf bad id", "GET", path.format("abc"))
        call(f"{name} pdf unknown", "GET", path.format(missing))

    # -- meeting retry -----------------------------------------------------------------------
    call("retry refused", "POST", one + "/meeting/retry", "nobody")
    call("retry bad id", "POST", "/abc/meeting/retry")
    call("retry unknown", "POST", f"/{missing}/meeting/retry")
    call("retry not video", "POST", one + "/meeting/retry")
    call("retry video", "POST", f"/{video}/meeting/retry")
    call("retry video again", "POST", f"/{video}/meeting/retry")
    r.rows("meetings", 'SELECT provider::text, status::text, "joinUrl", "failureReason" FROM'
                       ' appointment_meetings WHERE "tenantId" = :t')

    # -- AI --------------------------------------------------------------------------------------
    dose = "/prescription/dosing-suggestion"
    call("dose refused", "POST", one + dose, "nobody", json={"medicine": "x"})
    call("dose empty", "POST", one + dose, json={})
    call("dose bad", "POST", one + dose, json={
        "medicineId": "x", "medicine": 5, "genericName": "g" * 201, "strength": 1,
        "form": "f" * 101, "diagnoses": [1] + ["d"] * 10, "zz": 1})
    call("dose bad id", "POST", "/abc" + dose, json={"medicine": "x"})
    call("dose bad id and body", "POST", "/abc" + dose, json={})
    call("dose unknown", "POST", f"/{missing}{dose}", json={"medicine": "x"})
    call("dose", "POST", one + dose, json={"medicine": "Gel", "diagnoses": ["Acne"],
                                           "medicineId": ids["gel"]})
    summary = "/clinical-summary"
    call("summary refused", "POST", one + summary, "nobody")
    call("summary bad id", "POST", "/abc" + summary)
    call("summary unknown", "POST", f"/{missing}{summary}")
    call("summary", "POST", one + summary)
    call("summary nothing", "POST", f"/{third}{summary}")
    for section in ("prescriptions", "doctors", "notes", "lab-orders", "procedures", "invoices"):
        path = f"/{{}}/patient-journey/{section}/summary"
        call(f"section {section}", "POST", path.format(first))
        call(f"section {section} nothing", "POST", path.format(video))
    call("section refused", "POST", f"{one}/patient-journey/notes/summary", "nobody")
    call("section bad", "POST", f"{one}/patient-journey/rest/summary")
    call("section bad id", "POST", "/abc/patient-journey/notes/summary")
    call("section bad id and section", "POST", "/abc/patient-journey/rest/summary")
    call("section unknown", "POST", f"/{missing}/patient-journey/notes/summary")
    with engine.begin() as c:
        c.execute(__import__("sqlalchemy").text(
            'UPDATE ai_reporting_settings SET "featureToggles" = \'{"ai_prescription": false,'
            ' "clinical_summary": false}\'::jsonb WHERE "tenantId" = :t'), {"t": t})
    call("dose off", "POST", one + dose, json={"medicine": "x"})
    call("summary off", "POST", one + summary)
    call("section off", "POST", f"{one}/patient-journey/notes/summary")
    with engine.begin() as c:
        c.execute(__import__("sqlalchemy").text(
            'UPDATE ai_reporting_settings SET "featureToggles" = \'{"ai_prescription": true,'
            ' "clinical_summary": true}\'::jsonb WHERE "tenantId" = :t'), {"t": t})

    def audio(step, path, files=None, who="director", **kwargs):
        call(step, "POST", path, who, files=files, **kwargs)

    for name in ("ai-prescription", "ai-intake"):
        path = f"/{{}}/{name}/process"
        call(f"{name} refused", "POST", path.format(first), "nobody")
        call(f"{name} not multipart", "POST", path.format(first), json={})
        call(f"{name} no file", "POST", path.format(first), data={"a": "b"},
             files={"x": (None, "y")})
        audio(f"{name} empty", path.format(first), {"file": ("a.webm", b"", "audio/webm")})
        audio(f"{name} unsupported", path.format(first), {"file": ("a.txt", b"hello", "text/plain")})
        audio(f"{name} bad id", path.format("abc"), {"file": ("a.txt", b"hello", "text/plain")})
        audio(f"{name} unknown", path.format(missing),
              {"file": ("a.txt", b"hello", "text/plain")})
    return r.log


@pytest.fixture(scope="module")
def results(app):
    return {s: (c, b) for s, c, b in run(TestClient(app, raise_server_exceptions=False),
                                         app.state.engine)}


def test_consultation_routes(results):
    for step in ("save", "save again", "save draft", "get saved"):
        assert results[step][0] == 200, (step, results[step])
    assert results["prescription pdf"][0] == 200, results["prescription pdf"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
