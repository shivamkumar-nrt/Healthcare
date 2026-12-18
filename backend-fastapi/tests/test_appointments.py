"""Prescription templates (appointments module), alone and against NestJS."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import Recorder, differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

M = "tenant:medical-masters.prescription-templates:"
GRANTS = (M + "read", M + "create", M + "update", M + "delete", "tenant:opd.consultation:emr")


def doctor(c, clinic, first, last, role="Doctors", branch=None, **profile):
    """A staff member with a profile, under a role of the given name."""
    t = clinic["tenant"]
    found = c.execute(text('SELECT id FROM roles WHERE "tenantId" = :t AND name = :n'),
                      {"t": t, "n": role}).scalar()
    role_id = str(found) if found else scenario._one(
        c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)', n=role, t=t)
    user = scenario._one(
        c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId") VALUES'
           " (:e, 'unused', 'TENANT', :t, :r)", e=f"{uuid.uuid4().hex[:8]}@example.test", t=t, r=role_id)
    columns = {"userId": user, "firstName": first, "lastName": last, "branchId": branch, **profile}
    scenario._one(c, "INSERT INTO user_profiles (%s) VALUES (%s)" % (
        ", ".join(f'"{k}"' for k in columns), ", ".join(f":{k}" for k in columns)), **columns)
    return user


def appointment(c, clinic, patient, doctor_id, department, date="2026-01-05", status="scheduled"):
    return scenario._one(
        c, 'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
           ' "branchId", "appointmentDate", "startTime", "endTime", status) VALUES'
           " (:t, :p, :d, :dep, :b, :day, '10:00', '10:15', :s)", t=clinic["tenant"], p=patient,
        d=doctor_id, dep=department, b=clinic["branch"], day=date, s=status)


def patient(c, clinic, name, **columns):
    columns = {"fullName": name, **columns}
    found = scenario._one(c, "INSERT INTO patients (%s) VALUES (%s)" % (
        ", ".join(f'"{k}"' for k in columns), ", ".join(f":{k}" for k in columns)), **columns)
    scenario._one(c, 'INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)',
                  p=found, t=clinic["tenant"])
    return found


def scrub(log, keys=("lastUsedAt",)):
    def clean(value):
        if isinstance(value, dict):
            return {k: ("<time>" if v else v) if k in keys else clean(v) for k, v in value.items()}
        return [clean(v) for v in value] if isinstance(value, list) else value
    return [(step, status, clean(body)) for step, status, body in log]


def run(client, engine):
    clinic, other = clinic_with(engine, *GRANTS), clinic_with(engine, *GRANTS)
    t = clinic["tenant"]
    with engine.begin() as c:
        department = scenario._one(
            c, "INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')", t=t)
        asha = doctor(c, clinic, "Asha", "Rao", branch=clinic["branch"], departmentId=department,
                      consultationFee=750.5, experience="12 years", language="English",
                      workingHours="9-5", specialization="Derm")
        ben = doctor(c, clinic, "Ben", "Iyer", role="Senior Doctor")
        nurse = doctor(c, clinic, "Nia", "Nurse", role="Nurse")
        foreign = doctor(c, other, "Far", "Away")
        c.execute(text('INSERT INTO appearance_settings ("tenantId", "calendarColors") VALUES'
                       " (:t, CAST(:c AS jsonb))"),
                  {"t": t, "c": '{"doctor": {"%s": "#ABC", "x": "#000"}}' % asha})
        person = patient(c, clinic, "Pat One")
        visit = appointment(c, clinic, person, asha, department)
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1", clinic, names={
        asha: "<asha>", ben: "<ben>", department: "<dept>", clinic["branch"]: "<main>",
        visit: "<visit>", nothing: "<nothing>"})
    base = "/medical-masters/prescription-templates"
    item = {"medication": " Dolo ", "dosage": "1 tab", "frequency": "  ", "medicineId": None}
    body = {"name": "  Acne mild ", "items": [item], "doctorId": asha,
            "diagnoses": [{"code": " L70 ", "description": "Acne"}, {"code": " ", "description": ""}],
            "generalInstructions": "  "}
    call("bad id and body 0", "PUT", base + "/abc", json={"zz": 1})
    call("empty", "GET", base)
    call("doctors", "GET", base + "/meta/doctors")
    call("create", "POST", base, json=body)
    call("create all", "POST", base, json={**body, "name": "All_100%", "doctorId": None,
                                           "isActive": True, "generalInstructions": "rest"})
    call("create off", "POST", base, json={**body, "name": "Zed", "doctorId": ben, "isActive": False,
                                           "diagnoses": []})
    for label, bad in {
        "empty": {},
        "types": {"name": 1, "items": "x", "diagnoses": {}, "generalInstructions": 2,
                  "doctorId": "no", "isActive": "y", "extra": 1},
        "no items": {**body, "items": []},
        "bad items": {**body, "items": [{"medication": "", "medicineId": "z", "type": "x" * 51}, 3],
                      "diagnoses": [{"code": "c" * 51}]},
        "long": {**body, "name": "n" * 121, "generalInstructions": "g" * 2001},
        "too many": {**body, "items": [item] * 51, "diagnoses": [{"code": "a", "description": "b"}] * 51},
        "blank name": {**body, "name": "   "},
        "blank items": {**body, "items": [{"medication": "  "}]},
        "not a doctor": {**body, "name": "N", "doctorId": nurse},
        "foreign doctor": {**body, "name": "F", "doctorId": foreign},
        "duplicate": {**body, "name": "acne MILD"},
        "duplicate all": {**body, "name": "all_100%", "doctorId": None},
    }.items():
        call(f"validation {label}", "POST", base, json=bad)
    acne = call.ids["Acne mild"]
    zed = call.ids["Zed"]
    call("list", "GET", base)
    call("list search name", "GET", base + "?search=_100%25")
    call("list search diagnosis", "GET", base + "?search=l70&limit=1&sortBy=name:DESC")
    call("list doctor", "GET", base + f"?filter.doctorId={asha}")
    call("list all doctors", "GET", base + "?filter.doctorId=$null")
    call("list inactive", "GET", base + "?filter.isActive=false")
    call("get", "GET", f"{base}/{acne}")
    call("get missing", "GET", f"{base}/{nothing}")
    call("get bad id", "GET", f"{base}/abc")
    call("get foreign", "GET", f"{base}/{acne}", who=scenario.headers(other, "director"))
    call("delete foreign", "DELETE", f"{base}/{acne}", who=scenario.headers(other, "director"))
    call("update foreign", "PUT", f"{base}/{acne}", who=scenario.headers(other, "director"),
         json={**body, "doctorId": None})
    call("needs permission", "GET", base, who="nobody")
    call("create needs permission", "POST", base, who="nobody", json=body)
    call("update same", "PUT", f"{base}/{acne}", json=body)
    call("update", "PUT", f"{base}/{acne}", json={**body, "name": "Acne", "doctorId": ben})
    call("update clash", "PUT", f"{base}/{zed}", json={**body, "name": "acne", "doctorId": ben})
    call("update bad", "PUT", f"{base}/{acne}", json={})
    call("update missing", "PUT", f"{base}/{nothing}", json=body)
    call("update back", "PUT", f"{base}/{acne}", json=body)

    pick = "/prescription-templates/for-appointment"
    call("for appointment", "GET", f"{pick}/{visit}")
    all_id = call.ids["All_100%"]
    call("used", "POST", f"{pick}/{visit}/{all_id}/used")
    call("used other doctor", "POST", f"{pick}/{visit}/{zed}/used")
    call("used missing appointment", "POST", f"{pick}/{nothing}/{all_id}/used")
    call("used bad ids", "POST", f"{pick}/a/b/used")
    call("for appointment after", "GET", f"{pick}/{visit}")
    call("for missing", "GET", f"{pick}/{nothing}")
    call("for bad", "GET", f"{pick}/1")
    call("for foreign", "GET", f"{pick}/{visit}", who=scenario.headers(other, "director"))
    call("for needs permission", "GET", f"{pick}/{visit}", who="nobody")
    call("delete", "DELETE", f"{base}/{acne}")
    call("delete again", "DELETE", f"{base}/{acne}")
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "oldData", "newData", "actorNamespace"::text FROM activity_logs'
            ' WHERE "tenantId" = :t AND "entityId" = :e ORDER BY "createdAt", id'),
            {"t": t, "e": acne}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return scrub(call.log)


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_prescription_templates(results):
    for step in ("empty", "doctors", "list", "get", "for appointment", "used", "delete"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["create"][0] == 201
    assert len(results["doctors"][1]["data"]) == 2
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
