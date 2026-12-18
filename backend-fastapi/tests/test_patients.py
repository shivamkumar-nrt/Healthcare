"""Clinic patients, alone and against NestJS. Setup: see test_tax_rates.py.

No AI key is set on either server, so the intake reader never leaves the machine.
"""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PLAN = ("patient.registration.search", "patient.registration.create",
        "patient.registration.documents", "opd.consultation.emr", "opd.consultation.view")
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40
PDF = b"%PDF-1.4 test"
TIMES = ("createdAt", "updatedAt", "intakeCapturedAt")


class Calls(Recorder):
    """Also hides the capture time and the time-salted file names."""

    def _clean(self, value):
        if isinstance(value, dict):
            return {k: "<number>" if k == "patientNumber" else
                    ("<time>" if v else v) if k in TIMES else self._clean(v)
                    for k, v in value.items()}
        value = super()._clean(value)
        if isinstance(value, str):
            value = re.sub(r"\b[0-9a-f]{20}\.", "<hash>.", value)
        return value


def clinic_with_grants(engine):
    clinic = director_clinic(engine, "patient.registration", ("search", "create", "documents"),
                             PLAN)
    with engine.begin() as c:
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                         {"u": clinic["users"]["director"]}).scalar_one()
        for action in ("emr", "view"):
            slug = f"tenant:opd.consultation:{action}"
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                   {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', 'opd.consultation')", s=slug, a=action)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                           " VALUES (:r, :p)"), {"r": role, "p": str(permission)})
        c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
                       " VALUES (:u, 'Dee', 'Rector')"), {"u": clinic["users"]["director"]})
    return clinic


def history(engine, clinic, patient):
    """Appointments, prescription, vitals, invoice and lab order for one patient."""
    t, p = clinic["tenant"], patient
    with engine.begin() as c:
        one = lambda sql, **v: scenario._one(c, sql, t=t, **v)
        run = lambda sql, **v: c.execute(text(sql), {"t": t, "p": p, **v})
        department = one('INSERT INTO departments ("tenantId", name, type)'
                         " VALUES (:t, 'Skin', 'Clinical')")
        doctor = one('INSERT INTO users (email, password, "userType", "tenantId")'
                     " VALUES (:e, 'unused', 'TENANT', :t)", e=f"doc-{uuid.uuid4().hex}@x.test")
        run('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
            " VALUES (:d, ' Asha ', 'Rao')", d=doctor)
        made = {}
        for key, date, start, status, reason, notes, visit in (
                ("old", "2024-01-05", "09:00", "completed", "Follow up visit", None, "OPD"),
                ("done", "2025-03-02", "14:30", "completed", None, "  walk-in  ", "OPD"),
                ("now", "2025-06-01", "00:15", "in_consultation", None, None, "Teleconsultation"),
                ("past", "2025-07-01", "10:00", "scheduled", None, None, "OPD"),
                ("soon", "2099-02-01", "10:00", "confirmed", None, None, "OPD"),
                ("later", "2099-05-01", "10:00", "scheduled", None, None, "OPD"),
                ("gone", "2025-08-01", "10:00", "cancelled", None, None, "OPD")):
            made[key] = one(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
                ' "branchId", "appointmentDate", "startTime", "endTime", status, reason, notes,'
                ' "visitType") VALUES (:t, :p, :d, :dep, :b, :date, :start, :start, :status,'
                " :reason, :notes, :visit)", p=p, d=doctor, dep=department, b=clinic["branch"],
                date=date, start=start, status=status, reason=reason, notes=notes, visit=visit)
        rx = one('INSERT INTO appointment_prescriptions ("tenantId", "appointmentId",'
                 ' "patientId", "doctorId") VALUES (:t, :a, :p, :d)', a=made["done"], p=p, d=doctor)
        for order, (medication, dosage) in enumerate((("Cetirizine ", " 10mg "),)):
            run('INSERT INTO appointment_prescription_items ("prescriptionId", medication, dosage,'
                ' "sortOrder") VALUES (:r, :m, :d, :o)', r=rx, m=medication, d=dosage, o=order)
        run('INSERT INTO appointment_vitals ("tenantId", "appointmentId", "patientId", bp, pulse,'
            ' temp, spo2, weight, height, "respiratoryRate", "painScore", "recordedByUserId")'
            " VALUES (:t, :a, :p, '120/80', 72, 98.6, 99, 70, 170.5, 16, 0, :u)",
            a=made["done"], u=clinic["users"]["director"])
        number = f"INV-{uuid.uuid4().hex[:8]}"
        invoice = one(
            'INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
            ' "invoiceDate", total, status) VALUES (:t, :p, :n, \'2025-03-02T20:00:00Z\', 500.50,'
            " 'refunded_pending')", p=p, n=number)
        run('INSERT INTO patient_invoice_items ("tenantId", "invoiceId", description)'
            " VALUES (:t, :i, ' Consultation ')", i=invoice)
        order_id = f"LAB{uuid.uuid4().hex[:8]}"
        run('INSERT INTO lab_orders (id, "tenantId", "patientId", "doctorId", "orderDate")'
            " VALUES (:o, :t, :p, :d, '2025-03-02')", o=order_id, d=doctor)
        test = f"T{uuid.uuid4().hex[:8]}"
        run('INSERT INTO lab_tests (id, "tenantId", name, "shortName", category, department,'
            ' "sampleType", "sampleVolume", "containerType") VALUES (:i, :t, \'CBC\', \'CBC\','
            " 'Haematology', 'Lab', 'Blood', '2ml', 'Vial')", i=test)
        item = one('INSERT INTO lab_order_items ("orderId", "testId", "testName", "shortName")'
                   " VALUES (:o, :i, 'CBC', 'CBC')", o=order_id, i=test)
        run('INSERT INTO lab_result_entries ("orderItemId", "paramName", value)'
            " VALUES (:i, 'Hb', '13')", i=item)
    return {"appointment": made["done"], "names": {
        made["done"]: "<appt>", rx: "<rx>", order_id: "<lab>", doctor: "<doctor>", number: "<inv>"}}


def templates(engine, clinic):
    t = clinic["tenant"]
    with engine.begin() as c:
        folder = lambda name, parent=None: scenario._one(
            c, 'INSERT INTO file_manager_folders ("tenantId", name, "parentId")'
               " VALUES (:t, :n, :p)", t=t, n=name, p=parent)
        root = folder("patient education library")
        anatomy = folder("Anatomy Diagrams", root)
        for name, title, mime in (("b.png", None, "image/png"), ("a.x.jpg", "Face", "image/jpeg"),
                                  ("c.pdf", None, "application/pdf")):
            c.execute(text(
                'INSERT INTO file_manager_files ("tenantId", "folderId", name, "storagePath",'
                ' "mimeType", size, title) VALUES (:t, :f, :n, :s, :m, 1, :title)'),
                {"t": t, "f": anatomy, "n": name, "s": f"/public/uploads/{name}", "m": mime,
                 "title": title})


def patient_steps(call, engine, clinic, other, tag):
    number = "98" + str(int(tag, 16))[-8:].zfill(8)
    second = "91" + number[2:]
    email, foreign_email = f"ann-{tag}@example.test", f"far-{tag}@example.test"
    call.names.update({number: "<phone>", second: "<phone2>", tag: "<tag>",
                       clinic["branch"]: "<branch>"})

    def created(step, body, key, who="director"):
        data = call(step, "POST", json=body, who=who)["data"]
        if data:
            call.names[data["patientNumber"]] = f"<{key}>"
            call.ids[key] = data["id"]
        return data

    call("empty list", "GET")
    call("family none", "GET", f"/family?phone={number}")
    for label, query in {"missing": "", "short": "?phone=123", "long": f"?phone={'1' * 21}",
                         "extra": "?phone=1234567&x=1", "twice": "?phone=1234567&phone=1234567",
                         "letters": "?phone=abcdefg"}.items():
        call(f"family {label}", "GET", f"/family{query}")

    valid = {"fullName": " Ann Lee ", "phone": f"+91 {number}", "email": email.upper(),
             "gender": "Female", "dateOfBirth": "1990-05-17", "bloodGroup": "O+",
             "address": " 1 Road ", "pincode": "560001", "allergies": [" dust ", "  "],
             "medicalHistory": [], "insuranceExpiry": "", "occupation": "Teacher",
             "concernAreas": ["Skin"], "policyNumber": "P-1"}
    for label, body in {
        "empty": {}, "unknown": {**valid, "x": 1, "avatar": "a"},
        "types": {"fullName": 5, "email": 1, "phone": 2, "gender": 3, "dateOfBirth": 4,
                  "allergies": "x", "concernAreas": [1], "aiDeclined": "yes",
                  "familyRelation": "Uncle", "registerAsFamilyMember": 1},
        "lengths": {"fullName": "A", "gender": "g" * 21, "notes": "n" * 2001,
                    "allergies": ["a"] * 51, "concernAreas": ["a"] * 21, "pincode": "p" * 21},
        "formats": {"fullName": "Ok", "email": "a@b", "phone": "12345", "emergencyPhone": "abc",
                    "alternatePhone": "1", "dateOfBirth": "17-05-1990",
                    "insuranceExpiry": "2027/1/1"},
        "email dots": {"fullName": "Ok", "email": "a..b@x.com"},
        "email quoted": {"fullName": "Ok", "email": "a b@x.com"},
        "future birth": {**valid, "dateOfBirth": "2999-01-01"},
        "not mobile": {**valid, "phone": "1234567890"},
        "bad pincode": {**valid, "pincode": "56001"},
        "no contact": {"fullName": "Nobody", "phone": None},
        "impossible birth": {"fullName": "Bad Date", "phone": number, "dateOfBirth": "1990-13-01"},
        "null consent": {"fullName": "Null Consent", "phone": number, "aiDeclined": None},
    }.items():
        call(f"create {label}", "POST", json=body)

    ann = created("create", valid, "ann")
    created("create same phone", {**valid, "email": None}, "x")
    created("create family", {"fullName": "Ben Lee", "phone": number, "registerAsFamilyMember": True,
                              "photoConsentRecord": True, "aiAssistConsent": True,
                              "aiDeclined": True, "guardianName": " G ",
                              "dateOfBirth": "2015-01-31"}, "ben")
    created("create same phone two", {"fullName": "Cy", "phone": number}, "x")
    created("create email here", {"fullName": "Cy", "email": email}, "x")
    created("create foreign", {"fullName": "Far Away", "email": foreign_email}, "far",
            who=scenario.headers(other, "director"))
    created("create email elsewhere", {"fullName": "Cy", "email": foreign_email}, "x")
    created("create email only", {"fullName": "Cy", "email": f"cy-{tag}@example.test",
                                  "familyRelation": "Parent", "branch": " Elsewhere ",
                                  "primaryDoctor": "Dr Q"}, "cy")
    for index in range(2):
        created(f"create more {index}", {"fullName": f"Dee {index}", "phone": number,
                                         "registerAsFamilyMember": True}, f"dee{index}")
    call("family", "GET", f"/family?phone=%2B{number}")
    call("family full", "POST", json={"fullName": "Zed", "phone": number})

    pid = ann["id"]
    seeded = history(engine, clinic, pid)
    call.names.update(seeded["names"])
    call("get", "GET", f"/{pid}")
    call("get foreign", "GET", f"/{pid}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("get unknown", "GET", f"/{uuid.uuid4()}")
    call("needs permission", "GET", who="nobody")
    call("needs permission create", "POST", json=valid, who="nobody")
    call("no token", "GET", who={"x-tenant-subdomain": clinic["slug"]})

    for label, query in {
        "list": "", "last visit": "?sortBy=lastVisit:DESC", "visits": "?sortBy=totalVisits:DESC",
        "visits asc": "?sortBy=totalVisits:ASC&sortBy=fullName:DESC",
        "next": "?sortBy=nextAppointment:ASC", "name": "?sortBy=fullName:ASC&limit=2&page=2",
        "search": "?search=ann", "search by": "?search=ee&searchBy=fullName",
        "search phone": f"?search={number[:5]}%20{number[5:]}", "search digits": "?search=%2B1-2",
        "active": "?filter.status=$eq:ACTIVE", "inactive": "?filter.status=INACTIVE",
        "gender": "?filter.gender=Female", "group": "?filter.bloodGroup=O%2B&filter.status=ACTIVE",
        "counter": "?limit=0",
    }.items():
        call(f"list {label}", "GET", query)

    change = {"fullName": "Ann Lee", "phone": f"+91 {number}", "email": email}
    call("update same", "PATCH", f"/{pid}", json=change)
    call("update empty", "PATCH", f"/{pid}", json={})
    call("update bad id", "PATCH", "/abc", json=change)
    call("update unknown", "PATCH", f"/{uuid.uuid4()}", json=change)
    call("update foreign", "PATCH", f"/{pid}", json=change,
         who=scenario.headers(other, "director"))
    call("update email taken", "PATCH", f"/{pid}", json={**change, "email": foreign_email})
    call("update no contact", "PATCH", f"/{pid}",
         json={"fullName": "Ann", "phone": None, "email": None})
    call("update", "PATCH", f"/{pid}", json={
        "fullName": "  Ann B Lee ", "phone": second, "gender": "", "bloodGroup": None,
        "address": None, "allergies": None, "currentMedications": ["a", " b "], "branch": "",
        "familyRelation": "Spouse", "dateOfBirth": "", "aiAssistConsent": False,
        "intakeDeclarationAccepted": True, "guardianRelationship": "Mother", "notes": "hello",
        "emergencyContact": "E", "emergencyPhone": number, "insuranceExpiry": "2030-01-01",
        "relationship": "Friend", "city": "C", "state": "S", "insuranceProvider": "I"})
    for label, body in {"empty": {}, "type": {"notes": 1}, "long": {"notes": "n" * 5001},
                        "extra": {"notes": "n", "fullName": "n"}, "set": {"notes": "  keep  "},
                        "clear": {"notes": "   "}}.items():
        call(f"notes {label}", "PATCH", f"/{pid}/notes", json=body)
    for label, body in {"empty": {}, "bad": {"status": "GONE"},
                        "inactive": {"status": "INACTIVE"}}.items():
        call(f"status {label}", "PATCH", f"/{pid}/status", json=body)
    call("list after status", "GET", "?filter.status=INACTIVE")
    call("status active", "PATCH", f"/{pid}/status", json={"status": "ACTIVE"})

    photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="
    for label, body in {
        "empty": {}, "type": {"avatar": 1}, "url": {"avatar": "/public/uploads/x.png"},
        "svg": {"avatar": "data:image/svg+xml;base64,AAAA"}, "set": {"avatar": photo},
        "replace": {"avatar": "data:image/jpeg;base64,/9j/4AAQ"}, "remove": {"avatar": ""},
    }.items():
        call(f"avatar {label}", "PATCH", f"/{pid}/avatar", json=body)

    call("delete bad id", "DELETE", "/abc")
    call("delete foreign", "DELETE", f"/{call.ids['ben']}",
         who=scenario.headers(other, "director"))
    call("delete", "DELETE", f"/{call.ids['ben']}")
    call("delete again", "DELETE", f"/{call.ids['ben']}")
    call("list after delete", "GET")
    return pid, seeded


def document_steps(call, engine, clinic, other, pid, seeded):
    up = f"/{pid}/documents/upload"
    pdf = lambda name="scan.pdf", mime="application/pdf", data=PDF: {"file": (name, data, mime)}
    nothing = str(uuid.uuid4())
    foreign = scenario.headers(other, "director")
    call("documents empty", "GET", f"/{pid}/documents")
    call("upload not multipart", "POST", up, json={})
    call("upload no file", "POST", up, files={"title": (None, "x")})
    call("upload no extension", "POST", up, files=pdf("scan."))
    call("upload executable", "POST", up, files=pdf("a.php"))
    call("upload extension", "POST", up, files=pdf("a.zip"))
    call("upload mime", "POST", up, files=pdf("a.pdf", "text/html"))
    call("upload gif", "POST", up, files=pdf("a.gif", "image/gif"))
    # NestJS keeps the first 10 MB or answers 500 depending on timing, so only
    # this server's refusal is checked (see test_oversized_upload_is_refused).
    call("upload bad appointment", "POST", up + "?appointmentId=abc", files=pdf())
    call("upload foreign appointment", "POST", up + f"?appointmentId={nothing}", files=pdf())
    call("upload unknown patient", "POST", f"/{nothing}/documents/upload", files=pdf())
    call("upload other clinic", "POST", up, files=pdf(), who=foreign)
    call("upload", "POST", up, files=pdf("My scan.PDF"))
    call("upload titled", "POST",
         up + f"?title=%20Consent%20&appointmentId={seeded['appointment']}",
         files=pdf("café.png", "image/png", PNG))
    call("upload path name", "POST", up + "?title=a&title=b", files=pdf("dir/sub\\n.pdf"))
    call("documents", "GET", f"/{pid}/documents")
    call("documents foreign", "GET", f"/{pid}/documents", who=foreign)
    call("documents bad id", "GET", "/abc/documents")
    call("documents permission", "GET", f"/{pid}/documents", who="nobody")

    call("templates none", "GET", f"/{pid}/education-templates")
    templates(engine, clinic)
    call("templates", "GET", f"/{pid}/education-templates")
    call("templates foreign", "GET", f"/{pid}/education-templates", who=foreign)

    rx = f"/{pid}/documents/prescription-upload"
    call("rx not multipart", "POST", rx, json={})
    call("rx bad type", "POST", rx, files=pdf("a.gif", "image/gif"))
    call("rx bad appointment", "POST", rx + "?appointmentId=abc", files=pdf())
    call("rx", "POST", rx + f"?appointmentId={seeded['appointment']}", files=pdf("outside.pdf"))
    call("rx list", "GET", f"/{pid}/documents/prescriptions")
    call("rx list foreign", "GET", f"/{pid}/documents/prescriptions", who=foreign)
    call("rx permission", "GET", f"/{pid}/documents/prescriptions", who="nobody")

    canvases = f"/{pid}/education-canvases"
    image = lambda name="c.png", mime="image/png": {"file": (name, PNG, mime)}
    payload = lambda **v: {"payload": json.dumps({"canvasData": {"version": 1}, **v})}
    call("canvas not multipart", "POST", canvases, json={})
    call("canvas no file", "POST", canvases, files={"payload": (None, "{}")})
    call("canvas no payload", "POST", canvases, files=image())
    for label, raw in {"broken": "{", "array": "[1]", "number": "5", "nan": '{"a": NaN}'}.items():
        call(f"canvas payload {label}", "POST", canvases, files=image(), data={"payload": raw})
    call("canvas jpeg", "POST", canvases, files=image(mime="image/jpeg"), data=payload())
    call("canvas no data", "POST", canvases, files=image(), data={"payload": "{}"})
    call("canvas version", "POST", canvases, files=image(),
         data=payload(canvasData={"version": 2}))
    call("canvas appointment", "POST", canvases, files=image(), data=payload(appointmentId="x"))
    saved = call("canvas", "POST", canvases, files=image(), data=payload(
        title=" Face ", appointmentId=seeded["appointment"],
        canvasData={"version": 1, "strokes": [1.5]}))["data"]
    one = f"{canvases}/{saved['id']}"
    call("canvas update unknown", "PATCH", f"{canvases}/{nothing}", files=image(), data=payload())
    call("canvas update bad id", "PATCH", f"{canvases}/abc", files=image(), data=payload())
    call("canvas update jpeg", "PATCH", one, files=image(mime="image/jpeg"), data=payload())
    call("canvas update appointment", "PATCH", one, files=image(),
         data={"payload": json.dumps({"appointmentId": "x"})})
    call("canvas update no data", "PATCH", one, files=image(), data={"payload": "{}"})
    call("canvas update", "PATCH", one, files=image("d.png"),
         data=payload(canvasData={"version": 1, "n": 2}))
    call("canvas update foreign", "PATCH", one, files=image(), data=payload(), who=foreign)
    big = {"file": ("c.png", PNG + b"0" * (11 * 1024 * 1024), "image/png")}
    call("canvas too large", "POST", canvases, files=big, data=payload())
    call("canvas long payload", "POST", canvases, files=image(),
         data=payload(title="t" * (1024 * 1024)))
    call("documents after", "GET", f"/{pid}/documents")

    read = "/intake-extraction"
    call("intake not multipart", "POST", read, json={})
    call("intake no file", "POST", read, files={"a": (None, "b")})
    call("intake type", "POST", read, files=pdf("a.txt", "text/plain"))
    call("intake permission", "POST", read, files=pdf(), who="nobody")
    call("intake too large", "POST", read, files=pdf(data=b"0" * (11 * 1024 * 1024)))
    call("intake unconfigured", "POST", read, files=pdf())
    with engine.begin() as c:
        c.execute(text('UPDATE ai_reporting_settings SET "featureToggles" ='
                       ' CAST(\'{"patient_intake": false}\' AS jsonb) WHERE "tenantId" = :t'),
                  {"t": clinic["tenant"]})
    call("intake switched off", "POST", read, files=pdf())


def journal(engine, call, clinic):
    queries = {
        "activity": 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                    ' WHERE "tenantId" = :t ORDER BY "createdAt", id',
        "folders": 'SELECT name ~ \'^[0-9]+$\', slug ~ \'^[0-9]+$\', count(*) FROM'
                   ' file_manager_folders WHERE "tenantId" = :t GROUP BY 1, 2 ORDER BY 1, 2',
        "files": 'SELECT name, "mimeType", size, title FROM file_manager_files'
                 ' WHERE "tenantId" = :t ORDER BY "createdAt", name',
        "storage": 'SELECT "storageUsedGb"::text, "apiCallsUsed", "apiCallsLimit"'
                   ' FROM tenant_subscription_usage_snapshots WHERE "tenantId" = :t',
        "usage": 'SELECT "userType", feature, purpose, "sourceModule", "sourceEntityType",'
                 ' provider, model, "apiVersion", operation, "inputTokens", "totalTokens",'
                 ' "requestCount", currency, "totalCharge"::text, status, "errorCode",'
                 ' "fileMimeType", "fileSizeBytes" FROM ai_usage_events WHERE "tenantId" = :t'
                 ' ORDER BY provider, "fileSizeBytes"',
        "links": 'SELECT p."fullName", p.status::text, l.status, p."deletedAt" IS NULL,'
                 ' l."deletedAt" IS NULL, p."normalizedPhone" IS NULL, p."aiDeclined",'
                 ' p."intakeCompletedByName", p.branch FROM patients p JOIN patient_tenant_links l'
                 ' ON l."patientId" = p.id WHERE l."tenantId" = :t ORDER BY p."createdAt"',
    }
    with engine.connect() as c:
        for name, sql in queries.items():
            rows = [list(r) for r in c.execute(text(sql), {"t": clinic["tenant"]})]
            call.log.append((f"journal {name}", 0, call._clean(rows)))


def run(client, engine):
    clinic, other = clinic_with_grants(engine), clinic_with_grants(engine)
    call = Calls(client, "/api/v1/patients", clinic)
    pid, seeded = patient_steps(call, engine, clinic, other, uuid.uuid4().hex[:8])
    document_steps(call, engine, clinic, other, pid, seeded)
    journal(engine, call, clinic)
    return call.log


@pytest.fixture(scope="module")
def results(app, tmp_path_factory):  # noqa: F811
    patch = pytest.MonkeyPatch()
    patch.setenv("PUBLIC_DIR", str(tmp_path_factory.mktemp("public")))
    patch.setenv("GEMINI_API_KEY", "")
    patch.setenv("ANTHROPIC_API_KEY", "")
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    patch.undo()
    return {step: (status, body) for step, status, body in log}


def test_patients(results):
    for step in ("list list", "get", "family", "documents", "templates", "rx list"):
        assert results[step][0] == 200, step
    for step in ("create", "upload", "rx", "canvas"):
        assert results[step][0] == 201, step
    assert results["create same phone"][0] == 409
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403
    assert results["delete"][0] == 200 and results["delete again"][0] == 404
    assert results["get"][1]["data"]["totalVisits"] == 3


def test_oversized_upload_is_refused(app, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setenv("PUBLIC_DIR", str(tmp_path))
    engine = app.state.engine
    clinic = clinic_with_grants(engine)
    client = TestClient(app, raise_server_exceptions=False)
    headers = scenario.headers(clinic, "director")
    body = {"fullName": "Big File", "email": f"big-{uuid.uuid4().hex}@example.test"}
    pid = client.post("/api/v1/patients", json=body, headers=headers).json()["data"]["id"]
    big = {"file": ("a.pdf", b"0" * (10 * 1024 * 1024 + 1), "application/pdf")}
    response = client.post(f"/api/v1/patients/{pid}/documents/upload", files=big, headers=headers)
    assert response.status_code == 500 and not list(tmp_path.rglob("*.pdf"))


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
