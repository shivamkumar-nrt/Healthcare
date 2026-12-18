"""POST /booking/visits and PUT /booking/visits/by-appointment/:id, alone and against NestJS.

Each server books into its own freshly seeded clinic. Replies and every row the bookings
leave behind are compared. The tenant's email channel points at a closed local port and
no SMS or WhatsApp channel is switched on, so nothing is sent.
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
from tests.clinic_grants import clinic_with
from tests.harness import differences
from tests.test_appointment_reads import insert
from tests.test_appointments import doctor, patient
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("tenant:opd.appointment:booking", "tenant:procedure.workflow:create")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z?")
_INVOICE = re.compile(r"INV-\d{8}-\d+")
MON, TUE = "2027-03-01", "2027-03-02"


def seed(engine):
    clinic = clinic_with(engine, *GRANTS)
    other = clinic_with(engine, *GRANTS)
    t, main = clinic["tenant"], clinic["branch"]
    ids = {"tenant": t, "branch": main}
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        ids["dept"] = insert(c, "departments", tenantId=t, name="Skin", type="Clinical")
        ids["north"] = insert(c, "branches", tenantId=t, name="North", code=uuid.uuid4().hex[:6],
                              city="Pune")
        for name, first, role in (("asha", "Asha", "Doctors"), ("ben", "Ben", "Doctors"),
                                  ("tara", "Tara", "Therapist"), ("tina", "Tina", "Therapist"),
                                  ("ana", "Ana", "Aesthetic Consultant"),
                                  ("rita", "Rita", "Aesthetic Consultant")):
            ids[name] = doctor(c, clinic, first, "Rao", role=role, branch=main,
                               departmentId=ids["dept"], consultationFee=750.5, feeGstPercent=18,
                               feeTaxTreatment="taxable")
            insert(c, "user_branch_assignments", tenantId=t, userId=ids[name], branchId=main)
        ids["far"] = doctor(c, clinic, "Far", "Off", role="Doctors", branch=ids["north"],
                            departmentId=ids["dept"])
        insert(c, "user_branch_assignments", tenantId=t, userId=ids["far"], branchId=ids["north"])
        insert(c, "user_branch_assignments", tenantId=t, userId=ids["tara"], branchId=ids["north"])
        for who, kind, slot, start, end in (
                ("asha", "OPD", 15, "00:00", "23:45"), ("ben", "OPD", 15, "00:00", "23:45"),
                ("tara", "Procedure", 30, "09:00", "17:00"),
                ("tina", "Procedure", 30, "09:00", "17:00"),
                ("ana", "Procedure", 30, "09:00", "17:00")):
            schedule = insert(c, "schedules", tenantId=t, doctorId=ids[who],
                              departmentId=ids["dept"], branchId=main)
            for day in ("Monday", "Tuesday", "Saturday"):
                session = insert(c, "schedule_sessions", scheduleId=schedule, day=day,
                                 startTime=start, endTime=end, type=kind, slotDuration=slot,
                                 maxPatientsPerSlot=1)
                if who == "asha":
                    insert(c, "schedule_session_breaks", sessionId=session, type="lunch",
                           startTime="13:00", endTime="14:00")
        insert(c, "clinic_holidays", tenantId=t, name="Day", startDate="2027-03-15",
               endDate="2027-03-15", holidayType="Public")
        for who, name, length, unit, amount in (
                ("asha", "Review", 20, "minutes", 300), ("tara", "Spa", 1, "hours", 900.5)):
            add('INSERT INTO staff_consultation_types ("tenantId", "userId", name, duration,'
                ' "durationUnit", amount, "sortOrder") VALUES (:t, :u, :n, :d, :un, :a, 1)',
                u=ids[who], n=name, d=length, un=unit, a=amount)
        catalog = (
            ("peel", "PEEL", "Peel", 1000, 18, False, True, None),
            ("incl", "INCL", "Inclusive", 1180, 18, True, True, None),
            ("plain", "PLAIN", "Plain", 500, 0, False, True, None),
            ("aesth", "AES", "Aesthetic Consultation", 700, 0, False, True,
             "aesthetic-consultation"),
            ("off", "OFF", "Retired", 50, 0, False, False, None))
        for key, code, name, base, gst, inclusive, active, system in catalog:
            ids[key] = add(
                'INSERT INTO procedure_catalog ("tenantId", "departmentId", code, name, category,'
                ' "estimatedDurationMinutes", "baseCost", "gstPercent", "priceIncludesGst",'
                ' "anesthesiaType", "isActive", "systemKey") VALUES (:t, :dep, :code, :name,'
                " 'Minor', 30, :base, :gst, :inc, 'Local', :active, :system)",
                dep=ids["dept"], code=code, name=name, base=base, gst=gst, inc=inclusive,
                active=active, system=system)
        ids["template"] = add(
            'INSERT INTO procedure_packages ("tenantId", code, name, procedures, "packagePrice")'
            " VALUES (:t, 'PK', 'Glow', CAST(:p AS jsonb), 100)",
            p=json.dumps([{"procedureId": ids["peel"], "procedureName": "Peel", "count": 3}]))
        for key, name, bought, done, gap, expiry, package in (
                ("pkg", "Glow", 3, 0, 0, "2099-01-01", ids["template"]),
                ("pkg2", "Glow2", 3, 0, 0, "2099-01-01", ids["template"]),
                ("old", "Old", 3, 0, 0, "2020-01-01", ids["template"]),
                ("spent", "Spent", 1, 1, 0, "2099-01-01", ids["template"]),
                ("bare", "Bare", 3, 0, 0, "2099-01-01", None),
                ("slow", "Slow", 3, 1, 30, "2099-01-01", ids["template"])):
            ids[key] = None  # filled once the patient exists
            ids[key + "_row"] = (name, bought, done, gap, expiry, package)
        for key, name, phone, email in (
                ("pat", "Pat One", "+919876543210", "pat@example.test"),
                ("pat2", "Quiet Two", None, None), ("pat3", "Third Pat", None, None)):
            ids[key] = patient(c, clinic, name, patientNumber=f"P-{uuid.uuid4().hex[:6]}",
                               phone=phone, email=email)
        ids["stranger"] = patient(c, other, "Else Where", patientNumber=f"P-{uuid.uuid4().hex[:6]}")
        for key in ("pkg", "pkg2", "old", "spent", "bare", "slow"):
            name, bought, done, gap, expiry, package = ids.pop(key + "_row")
            ids[key] = add(
                'INSERT INTO patient_packages ("tenantId", "patientId", "packageName",'
                ' "sittingsPurchased", "sittingsCompleted", "gapDays", "purchaseDate",'
                ' "expiryDate", "packageId", "lastSittingDate") VALUES (:t, :p, :n, :b, :d, :g,'
                " '2026-01-01', :e, :pk, CASE WHEN :d > 0 THEN DATE '2027-02-25' END)",
                p=ids["pat2" if key == "pkg2" else "pat"], n=name, b=bought, d=done, g=gap, e=expiry, pk=package)
        add('INSERT INTO notification_settings ("tenantId", "channelEnabled", "eventMatrix",'
            ' email, "emailPassword") VALUES (:t, CAST(:c AS jsonb), CAST(:m AS jsonb),'
            " CAST(:e AS jsonb), 'x')",
            c=json.dumps({"email": True, "in_app": True}),
            m=json.dumps({"booking_confirmation": {"email": True}}),
            e=json.dumps({"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "u@x.test"}))
    return clinic, other, ids


STATE = {
    "appointments": 'SELECT status, "appointmentDate", "startTime", "endTime", "visitType",'
                    ' "tokenNumber", notes, reason, "doctorId", "bookingGroupId", "branchId"'
                    ' FROM appointments WHERE "tenantId" = :t',
    "services": 'SELECT "appointmentId", name, quantity, "unitPrice", amount, "sortOrder", source'
                ' FROM appointment_services WHERE "tenantId" = :t',
    "groups": 'SELECT reference, status, "timingMode", "gapOverride", "totalsSnapshot",'
              ' "confirmationMessage", "confirmationSentAt" IS NOT NULL AS sent,'
              ' "clientRequestId", "branchId" FROM booking_groups WHERE "tenantId" = :t',
    "cases": 'SELECT status, "scheduledDate", "scheduledTime", "durationMinutes", "totalCost",'
             ' "additionalServices", "doctorId", "consultantId", "packageItemIndex",'
             ' "patientPackageId", "specialInstructions", "procedureId", "bookingGroupId",'
             ' "branchId" FROM procedure_scheduled_cases WHERE "tenantId" = :t',
    "invoices": 'SELECT i.status, i.subtotal, i.tax, i.total, i."amountDue", i."appointmentId",'
                ' i."invoiceNumber" FROM patient_invoices i WHERE i."tenantId" = :t',
    "items": 'SELECT description, qty, rate, amount, "gstPercent", "sourceRef", "sortOrder"'
             ' FROM patient_invoice_items WHERE "tenantId" = :t',
    "packages": 'SELECT "packageName", "sittingsCompleted", "lastSittingDate", status'
                ' FROM patient_packages WHERE "tenantId" = :t',
    "holds": 'SELECT "resourceType", status, "releaseReason" FROM'
             ' procedure_resource_reservations WHERE "tenantId" = :t',
    "notices": 'SELECT title, message, "entityType", "userId" FROM notifications'
               ' WHERE "tenantId" = :t',
    "mail": 'SELECT "eventId", channel, status, reason, "entityType", "entityId" IS NOT NULL AS linked'
            ' FROM communication_logs WHERE "tenantId" = :t AND "eventId" = \'booking_confirmation\'',
}


def run(client, engine):
    clinic, other, ids = seed(engine)
    names = {v: f"<{k}>" for k, v in ids.items() if isinstance(v, str)}
    names[clinic["users"]["director"]] = "<director>"
    with engine.connect() as c:
        names[c.execute(text("SELECT name FROM tenants WHERE id = :t"),
                        {"t": ids["tenant"]}).scalar()] = "<clinic>"
    fresh: dict = {}
    log: list = []

    def clean(value):
        if isinstance(value, dict):
            return {k: clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [clean(v) for v in value]
        if isinstance(value, str):
            for real, alias in names.items():
                value = value.replace(real, alias) if len(real) != 36 else value
            value = _UUID.sub(lambda m: names.get(m[0]) or fresh.setdefault(
                m[0], f"<new{len(fresh)}>"), value)
            return _INVOICE.sub("<invoice>", _STAMP.sub("<time>", value))
        return value

    def call(step, method, path, who="director", **kwargs):
        headers = scenario.headers(clinic, who) if isinstance(who, str) else who
        response = client.request(method, "/api/v1/booking" + path, headers=headers, **kwargs)
        body = response.json()
        log.append((step, response.status_code, clean(body)))
        return body.get("data")

    day = lambda d=MON: d
    consult = lambda **o: {"doctorId": ids["asha"], "departmentId": ids["dept"],
                           "branchId": ids["branch"], "appointmentDate": MON,
                           "startTime": "09:00", **o}
    sitting = lambda **o: {"kind": "catalog", "branchId": ids["branch"],
                           "therapistId": ids["tara"], "procedureId": ids["peel"],
                           "scheduledDate": MON, "scheduledTime": "11:00",
                           "durationMinutes": 30, **o}
    visit = lambda **o: {"patientId": ids["pat"], **o}

    post = lambda step, body, who="director": call(step, "POST", "/visits", who, json=body)
    post("empty", {})
    post("neither", visit())
    post("types", {"patientId": 1, "timingMode": "x", "gapOverride": "y", "sendConfirmation": 2,
                   "clientRequestId": "c" * 65, "extra": 1, "consult": "x", "procedure": 5})
    post("consult list", visit(consult=[]))
    post("consult null", visit(consult=None))
    post("nested faults", visit(
        consult={"doctorId": 1, "appointmentDate": "x", "startTime": "9:00",
                 "durationMinutes": 4, "visitType": "X", "consultType": 3, "reason": 4,
                 "notes": 5, "zz": 1,
                 "services": [{"procedureCatalogId": "x", "name": 1, "quantity": 0,
                               "unitPrice": -1.234, "q": 1}, 5]},
        procedure={"kind": "x", "branchId": 1, "scheduledDate": "d", "scheduledTime": "25:00",
                   "durationMinutes": 1, "roomId": 1, "services": "z"}))
    post("numbers as text", visit(consult=consult(
        startTime="08:00", durationMinutes="15", services=[{"name": "Dressing", "quantity": "2",
                                                            "unitPrice": "10.5"}])))
    post("permission", visit(consult=consult()), "nobody")
    post("stranger", visit(patientId=ids["stranger"], consult=consult()))
    post("unknown patient", visit(patientId=str(uuid.uuid4()), consult=consult()))
    post("doctor elsewhere", visit(consult=consult(doctorId=ids["far"])))
    post("unknown branch", visit(consult=consult(branchId=str(uuid.uuid4()))))
    post("two branches", visit(consult=consult(), procedure=sitting(branchId=ids["north"])))
    post("past", visit(consult=consult(appointmentDate="2020-01-06")))
    post("holiday", visit(consult=consult(appointmentDate="2027-03-15")))
    post("wrong department", visit(consult=consult(departmentId=str(uuid.uuid4()))))
    post("off grid", visit(consult=consult(startTime="09:07")))
    post("bad service", visit(consult=consult(services=[
        {"procedureCatalogId": str(uuid.uuid4())}])))
    post("retired service", visit(consult=consult(services=[
        {"procedureCatalogId": ids["off"]}])))
    post("nameless service", visit(consult=consult(services=[{"quantity": 1}])))

    first = post("consult only", visit(
        clientRequestId="req-1", consult=consult(
            consultType="Review", reason=" Acne ", notes="Bring reports", durationMinutes=20,
            services=[{"procedureCatalogId": ids["peel"]},
                      {"procedureCatalogId": ids["plain"], "unitPrice": 400, "quantity": 2},
                      {"name": " Dressing ", "unitPrice": 33.33, "quantity": 3}])))
    post("same slot", visit(patientId=ids["pat2"], consult=consult()))
    post("repeated request", visit(clientRequestId="req-1", consult=consult(startTime="10:00")))
    both = post("both parallel", visit(
        timingMode="parallel", patientId=ids["pat2"],
        consult=consult(startTime="10:00", visitType="OPD"),
        procedure=sitting(therapistFeeType="Spa", specialInstructions="Careful",
                          services=[{"name": "Therapist Fee (Old)", "unitPrice": 1},
                                    {"name": "Gel", "unitPrice": 20}])))
    post("too close", visit(
        timingMode="sequential", patientId=ids["pat3"],
        consult=consult(startTime="11:00"), procedure=sitting(scheduledTime="11:30")))
    post("sequential ok", visit(
        timingMode="sequential", patientId=ids["pat3"], sendConfirmation=True,
        consult=consult(startTime="12:00"), procedure=sitting(scheduledDate=MON,
                                                             scheduledTime="15:00")))
    post("sitting busy", visit(patientId=ids["pat3"], procedure=sitting()))
    post("procedure only", visit(procedure=sitting(
        scheduledDate=TUE, procedureId=ids["incl"], therapistId=ids["tina"])))
    post("no therapist", visit(procedure=sitting(therapistId=None)))
    post("no procedure", visit(procedure=sitting(procedureId=None)))
    post("no catalog", visit(procedure=sitting(procedureId=str(uuid.uuid4()))))
    post("bad fee type", visit(procedure=sitting(scheduledTime="12:00", therapistFeeType="Nope")))
    post("sitting closed", visit(procedure=sitting(scheduledDate="2027-03-15",
                                                   scheduledTime="12:00")))
    post("sitting past", visit(procedure=sitting(scheduledDate="2020-01-06")))
    post("aesthetic no consultant", visit(procedure=sitting(procedureId=ids["aesth"],
                                                           therapistId=None)))
    post("aesthetic wrong consultant", visit(procedure=sitting(
        procedureId=ids["aesth"], therapistId=None, consultantId=ids["tara"])))
    post("aesthetic", visit(procedure=sitting(
        procedureId=ids["aesth"], therapistId=ids["tina"], consultantId=ids["ana"],
        scheduledDate=TUE, scheduledTime="09:00")))
    post("package no id", visit(procedure=sitting(kind="package-sitting", procedureId=None)))
    post("package missing", visit(procedure=sitting(
        kind="package-sitting", patientPackageId=str(uuid.uuid4()))))
    for key in ("old", "spent", "bare", "slow"):
        post(f"package {key}", visit(procedure=sitting(
            kind="package-sitting", patientPackageId=ids[key], procedureId=None,
            scheduledTime="16:00")))
    post("package slow override", visit(gapOverride=True, procedure=sitting(
        kind="package-sitting", patientPackageId=ids["slow"], procedureId=None,
        scheduledDate=TUE, scheduledTime="15:00")))
    post("package", visit(procedure=sitting(
        kind="package-sitting", patientPackageId=ids["pkg"], procedureId=None,
        scheduledDate=TUE, scheduledTime="13:00")))

    if not (first and both):  # the rest of the scenario hangs off these two bookings
        return log
    appointment = first["consult"]["appointmentId"]
    both_appointment = both["consult"]["appointmentId"]
    put = lambda step, appt, body, who="director": call(
        step, "PUT", f"/visits/by-appointment/{appt}", who, json=body)
    put("update empty", appointment, {})
    put("update neither", appointment, visit())
    put("update bad id", "1", visit(consult=consult()))
    put("update bad id and body", "1", {})
    put("update missing", str(uuid.uuid4()), visit(consult=consult()))
    put("update permission", appointment, visit(consult=consult()), "nobody")
    put("update other patient", appointment, visit(patientId=ids["pat2"], consult=consult()))
    put("update bad", appointment, visit(cancelReason=5, consult={"doctorId": 1}, x=1))
    put("update move", appointment, visit(consult=consult(
        startTime="10:30", consultType="Review", durationMinutes=15,
        services=[{"name": "Dressing", "unitPrice": 10}])))
    put("update taken slot", appointment, visit(consult=consult(startTime="10:00")))
    put("update add procedure", appointment, visit(
        timingMode="parallel", consult=consult(startTime="10:30", notes=None),
        procedure=sitting(scheduledDate=TUE, scheduledTime="10:00")))
    put("update sitting", both_appointment, visit(
        patientId=ids["pat2"], timingMode="parallel",
        consult=consult(startTime="10:00", visitType="OPD"),
        procedure=sitting(scheduledTime="12:00", therapistId=ids["tina"],
                          durationMinutes=60, services=[{"name": "Gel", "unitPrice": 25}])))
    put("update sitting unchanged", both_appointment, visit(
        patientId=ids["pat2"], timingMode="parallel",
        consult=consult(startTime="10:00", visitType="OPD"),
        procedure=sitting(scheduledTime="12:00", therapistId=ids["tina"], durationMinutes=60,
                          specialInstructions=None)))
    put("update replace sitting", both_appointment, visit(
        patientId=ids["pat2"], consult=consult(startTime="10:00"),
        procedure=sitting(kind="package-sitting", patientPackageId=ids["pkg2"],
                          procedureId=None, scheduledTime="14:00")))
    put("update drop sitting no reason", both_appointment, visit(
        patientId=ids["pat2"], consult=consult(startTime="10:00")))
    put("update drop sitting", both_appointment, visit(
        patientId=ids["pat2"], consult=consult(startTime="10:00"), cancelReason=" Not today "))
    put("update drop consult no reason", both_appointment, visit(
        patientId=ids["pat2"], procedure=sitting(scheduledTime="12:30")))
    put("update drop consult", both_appointment, visit(
        patientId=ids["pat2"], procedure=sitting(scheduledTime="12:30"),
        cancelReason="Patient will only take the procedure"))
    put("update cancelled consult", both_appointment, visit(
        patientId=ids["pat2"], consult=consult(startTime="10:00")))
    call("edit state", "GET", f"/visits/by-appointment/{appointment}")
    call("edit state dropped", "GET", f"/visits/by-appointment/{both_appointment}")
    with engine.connect() as c:
        for name, sql in STATE.items():
            rows = [{k: str(v) for k, v in row.items()}
                    for row in c.execute(text(sql), {"t": ids["tenant"]}).mappings()]
            found = sorted(json.dumps(clean(r), sort_keys=True) for r in rows)
            log.append((f"state {name}", 0, found))
    return log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    if os.environ.get("DUMP"):
        with open(os.environ["DUMP"], "w", encoding="utf-8") as out:
            json.dump(log, out, indent=1, default=str)
    return {step: (status, body) for step, status, body in log}


def test_booking_visits(results):
    for step in ("consult only", "both parallel", "sequential ok", "procedure only",
                 "aesthetic", "package", "update move", "update add procedure",
                 "update sitting", "update replace sitting", "update drop sitting",
                 "update drop consult", "edit state"):
        assert results[step][0] in (200, 201), (step, results[step])
        assert results[step][1]["statusCode"] == 200, step
    assert results["permission"][0] == 403
    assert results["stranger"][0] == 404
    assert results["same slot"][0] == 400
    assert results["state appointments"][1]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

