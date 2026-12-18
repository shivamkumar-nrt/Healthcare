"""Booking providers, patient snapshot and packages, alone and against NestJS."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import Recorder, differences
from tests.test_appointments import appointment, doctor, patient
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("tenant:opd.appointment:booking", "tenant:procedure.packages:create",
          "tenant:procedure.workflow:create")


def run(client, engine):
    clinic, other = clinic_with(engine, *GRANTS), clinic_with(engine, *GRANTS)
    t, main = clinic["tenant"], clinic["branch"]
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        department = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')")
        north = add('INSERT INTO branches ("tenantId", name) VALUES (:t, \'North\')')
        asha = doctor(c, clinic, "Asha", "Rao", branch=main, consultationFee=500)
        legacy = doctor(c, clinic, "Dev", "Sen", role="Dermatologist", branch=north, experience="x")
        thera = doctor(c, clinic, "Tara", "Spa", role="Therapist")
        consultant = doctor(c, clinic, "Ana", "Glow", role="Aesthetic Consultant")
        doctor(c, clinic, "Ria", "Desk", role="Receptionist")
        for name, length, unit, amount, order in (("Spa", 1, "hours", 900.5, 2), ("Quick", 20, "minutes", 0, 1)):
            add('INSERT INTO staff_consultation_types ("tenantId", "userId", name, duration,'
                ' "durationUnit", amount, "sortOrder") VALUES (:t, :u, :n, :d, :un, :a, :o)',
                u=thera, n=name, d=length, un=unit, a=amount, o=order)
        person = patient(c, clinic, "Pat One", phone="+919876543210", gender="Female",
                         dateOfBirth="1990-12-31", lastVisit="2025-01-01", primaryDoctor="Dr Old")
        fresh = patient(c, clinic, "New Pat")
        stranger = patient(c, other, "Else Where")
        appointment(c, clinic, person, asha, department, "2026-02-01", "completed")
        appointment(c, clinic, person, legacy, department, "2026-03-01", "completed")
        later = appointment(c, clinic, person, asha, department, "2099-01-01", "confirmed")
        appointment(c, clinic, person, asha, department, "2099-01-02", "cancelled")
        tag = uuid.uuid4().hex[:8]
        for number, due, status in (("INV-1", 1250.75, "issued"), ("INV-2", 99, "cancelled")):
            invoice = add('INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
                          ' "invoiceDate", "amountDue", status) VALUES (:t, :p, :n, now(), :d, :s)',
                          p=person, n=f"{number}-{tag}", d=due, s=status)
            if number == "INV-1":
                bill = invoice
        add('INSERT INTO appointment_prescriptions ("tenantId", "appointmentId", "patientId",'
            ' "doctorId", "followUpDate") VALUES (:t, :a, :p, :d, \'2026-05-20\')',
            a=later, p=person, d=asha)
        procedure = str(uuid.uuid4())
        template = add(
            'INSERT INTO procedure_packages ("tenantId", "branchId", code, name, procedures,'
            ' "packagePrice", "validityDays") VALUES (:t, :b, \'PK\', \'Glow\', CAST(:j AS jsonb), 100, 30)',
            b=main, j='[{"procedureId": "%s", "procedureName": "Peel", "count": 3}]' % procedure)
        old = add('INSERT INTO patient_packages ("tenantId", "patientId", "packageName",'
                  ' "sittingsPurchased", "sittingsCompleted", "gapDays", "purchaseDate",'
                  ' "expiryDate", "createdAt") VALUES (:t, :p, \'Old\', 4, 1, 7, \'2020-01-01\','
                  " '2020-02-01', '2020-01-01')", p=person)
        billed = add('INSERT INTO patient_packages ("tenantId", "patientId", "packageName",'
                     ' "sittingsPurchased", "sittingsCompleted", "gapDays", "purchaseDate",'
                     ' "expiryDate", "createdAt") VALUES (:t, :p, \'Billed\', 2, 0, 0,'
                     " '2026-01-01', '2099-01-01', '2026-01-01')", p=person)
        add('INSERT INTO patient_advised_plans ("tenantId", "patientId", "estimateNo", name, items,'
            ' "packagePricing", "advisedByUserId", "advisedOn", "validTill", "invoiceId",'
            ' "patientPackageId") VALUES (:t, :p, \'E1\', \'Plan\', CAST(:i AS jsonb),'
            " CAST(:pp AS jsonb), :d, '2026-01-01', '2026-02-01', :inv, :pk)", p=person,
            i='[{"procedureId": "%s", "name": "Laser", "sessions": 2}, {"name": "Cream"}]' % procedure,
            pp='{"packageId": "%s"}' % template, d=asha, inv=bill, pk=billed)
    with engine.connect() as c:
        numbers = dict(c.execute(text('SELECT id::text, "patientNumber" FROM patients WHERE id IN (:a, :b)'),
                                 {"a": person, "b": fresh}).all())
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1/booking", clinic, names={
        asha: "<asha>", legacy: "<legacy>", thera: "<thera>", consultant: "<consultant>",
        main: "<main>", north: "<north>", person: "<person>", fresh: "<fresh>", template: "<template>",
        procedure: "<procedure>", old: "<old>", billed: "<billed>", nothing: "<nothing>",
        department: "<dept>", tag: "<tag>", numbers[person]: "<number>", numbers[fresh]: "<number2>"})
    for label, query in {
        "default": "", "doctor": "?type=doctor", "therapist": "?type=therapist",
        "consultant": "?type=aesthetic-consultant", "north": f"?branchId={north}",
        "empty": f"?type=therapist&branchId={nothing}", "bad": "?type=nurse&branchId=1&x=2",
        "twice": "?type=doctor&type=doctor", "blank": "?type=",
    }.items():
        call(f"providers {label}", "GET", "/providers" + query)
    call("providers permission", "GET", "/providers", who="nobody")

    at = f"/patients/{person}"
    call("snapshot", "GET", at + "/snapshot")
    call("snapshot fresh", "GET", f"/patients/{fresh}/snapshot")
    call("snapshot stranger", "GET", f"/patients/{stranger}/snapshot")
    call("snapshot bad id", "GET", "/patients/1/snapshot")
    call("snapshot permission", "GET", at + "/snapshot", who="nobody")
    call("snapshot foreign", "GET", at + "/snapshot", who=scenario.headers(other, "director"))
    call("packages", "GET", at + "/packages")
    call("packages stranger", "GET", f"/patients/{stranger}/packages")
    call("packages bad id", "GET", "/patients/1/packages")

    full = {"packageName": "Laser", "sittingsPurchased": 3, "gapDays": 10, "validityDays": 36500,
            "price": 1234567, "packageId": template, "packageCode": "PK", "departmentId": department,
            "assignedDoctorId": asha, "assignedDoctorName": "Dr Asha", "purchaseDate": "2026-01-15",
            "notes": "n"}
    call("create", "POST", at + "/packages", json=full)
    call("create plain", "POST", at + "/packages", json={"packageName": "Plain", "sittingsPurchased": 1.0})
    call("create expired", "POST", at + "/packages",
         json={"packageName": "Gone", "sittingsPurchased": 2, "purchaseDate": "2020-01-01", "price": 5})
    for label, body in {
        "empty": {}, "types": {"packageName": 1, "sittingsPurchased": "2", "gapDays": -1,
                               "validityDays": 0, "price": 1.5, "packageId": "x", "packageCode": "c" * 41,
                               "departmentId": 1, "assignedDoctorId": "y", "assignedDoctorName": 2,
                               "purchaseDate": "tomorrow", "notes": 3, "extra": True},
        "nulls": {"packageName": None, "sittingsPurchased": None},
        "month": {**full, "purchaseDate": "2026-13-01"},
        "time": {**full, "purchaseDate": "2026-01-15T10:00:00Z"},
    }.items():
        call(f"validation {label}", "POST", at + "/packages", json=body)
    call("create stranger", "POST", f"/patients/{stranger}/packages", json=full)
    call("create permission", "POST", at + "/packages", who="nobody", json=full)
    call.ids["row"]  # packages carry packageName, so the first is just a row
    call.names.update({})
    with engine.connect() as c:
        ids = {name: str(found) for name, found in c.execute(text(
            'SELECT "packageName", id FROM patient_packages WHERE "tenantId" = :t'), {"t": t})}
    sit = lambda pkg: f"{at}/packages/{pkg}/sittings"
    call("sit", "POST", sit(ids["Laser"]), json={"scheduledDate": "2026-12-01"})
    call("sit early", "POST", sit(ids["Laser"]), json={"scheduledDate": "2026-12-05"})
    call("sit override", "POST", sit(ids["Laser"]), json={"scheduledDate": "2026-12-05", "gapOverride": True})
    call("sit today", "POST", sit(ids["Laser"]), json={"gapOverride": True})
    call("sit none left", "POST", sit(ids["Laser"]), json={})
    call("sit expired", "POST", sit(ids["Gone"]), json={})
    call("sit plain", "POST", sit(ids["Plain"]), json={})
    call("sit bad", "POST", sit(ids["Plain"]), json={"scheduledDate": "x", "gapOverride": "yes", "z": 1})
    call("sit missing", "POST", sit(nothing), json={})
    call("sit bad id", "POST", sit("1"), json={})
    call("sit stranger", "POST", f"/patients/{stranger}/packages/{ids['Plain']}/sittings", json={})
    call("sit permission", "POST", sit(billed), who="nobody", json={})
    call("sit with time", "POST", sit(billed), json={"scheduledDate": "2026-12-01T10:00:00Z"})
    call("packages after", "GET", at + "/packages")
    with engine.connect() as c:
        notices = c.execute(text(
            'SELECT title, message, type, "entityType", "actionLabel", "actionUrl", "userId"::text,'
            ' "readAt" FROM notifications WHERE "tenantId" = :t ORDER BY "entityType", "createdAt"'),
            {"t": t}).all()
        stored = c.execute(text(
            'SELECT "packageName", price::text, status, "sittingsCompleted", "lastSittingDate"::text,'
            ' "expiryDate"::text, "gapDays", notes, "packageCode" FROM patient_packages'
            ' WHERE "tenantId" = :t ORDER BY "createdAt"'), {"t": t}).all()
    call.names.update({found: f"<pkg {name}>" for name, found in ids.items()})
    call.log.append(("notices", 0, call._clean([list(row) for row in notices])))
    call.log.append(("stored", 0, call._clean([list(row) for row in stored])))
    return call.log


def scrub(log):
    """New packages have generated ids the recorder cannot name in advance."""
    seen = {}

    def clean(value):
        if isinstance(value, dict):
            return {k: seen.setdefault(v, f"<id{len(seen)}>") if k == "id" and len(str(v)) == 36 else clean(v)
                    for k, v in value.items()}
        return [clean(v) for v in value] if isinstance(value, list) else value
    return [(step, status, clean(body)) for step, status, body in log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = scrub(run(TestClient(app, raise_server_exceptions=False), app.state.engine))
    return {step: (status, body) for step, status, body in log}


def test_booking(results):
    for step in ("providers default", "providers therapist", "snapshot", "packages", "create",
                 "sit", "sit override", "packages after"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["snapshot stranger"][0] == 404
    assert results["providers permission"][0] == 403
    assert results["create permission"][0] == 403
    assert results["notices"][1]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = scrub(run(client, app.state.engine))
    report = differences(theirs, results)
    assert not report, report
