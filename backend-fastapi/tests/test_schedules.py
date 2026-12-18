"""Schedules and leave, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests import scenario
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

GRANTS = ("read", "create", "update", "delete")
PLAN = ("administration.staff.roster",)


def _session(**over):
    return {"day": "Monday", "startTime": "09:00", "endTime": "13:00", "type": "OPD",
            "slotDuration": 25, "maxPatientsPerSlot": 2, "status": "active", **over}


def run(client, engine):
    clinic = director_clinic(engine, "schedule", GRANTS, PLAN)
    other = director_clinic(engine, "schedule", GRANTS, PLAN)
    t = clinic["tenant"]
    branch = clinic["branch"]
    north = one(engine, 'INSERT INTO branches ("tenantId", name) VALUES (:t, \'North\')', t=t)
    skin = one(engine, "INSERT INTO departments (\"tenantId\", name, type, code) VALUES"
                       " (:t, 'Skin', 'Clinical', 'SK')", t=t)
    hair = one(engine, "INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Hair', 'Clinical')", t=t)
    off = one(engine, 'INSERT INTO departments ("tenantId", name, type, "isActive") VALUES'
                      " (:t, 'Off', 'Clinical', false)", t=t)
    read = ("tenant:schedule:read",)
    asha = member(engine, clinic, "asha", "Doctors", branch, read, first="Asha", last="Rao",
                  departmentId=skin, specialization="Derm")
    ben = member(engine, clinic, "ben", "Doctors", north, read, first="Ben", last="Iyer")
    carl = member(engine, clinic, "carl", "Aesthetic Consultant", branch, first="Carl")
    desk = member(engine, clinic, "desk", "Reception", branch, read, first="Desk")
    admin = member(engine, clinic, "admin", "Admin", branch, read, first="Ada")

    names = {asha: "<asha>", ben: "<ben>", carl: "<carl>", desk: "<desk>", admin: "<admin>",
             branch: "<main>", north: "<north>", skin: "<skin>", hair: "<hair>", off: "<off>",
             clinic["users"]["director"]: "<director>", t: "<tenant>"}
    with engine.connect() as c:
        names[c.execute(text("SELECT code FROM branches WHERE id = :id"), {"id": branch}).scalar()] = "<code>"
    call = Rec(client, "/api/v1/schedules", clinic, names=names)

    def who(key, role):
        return scenario.headers(clinic, key, role=role)

    boss = who("director", "Director")
    call("departments", "GET", "/meta/departments", who=boss)
    call("branches", "GET", "/meta/branches", who=boss)
    call("branches desk", "GET", "/meta/branches", who=who("desk", "Reception"))
    call("doctors", "GET", "/meta/doctors", who=boss)
    call("doctors desk", "GET", "/meta/doctors", who=who("desk", "Reception"))

    base = {"doctorId": asha, "departmentId": skin, "branchId": branch, "sessions": [
        _session(), _session(day="Friday", type="Procedure", slotDuration=30),
        _session(day="Monday", startTime="10:00", endTime="11:00", type="Surgery", status="inactive")]}
    for label, body in {
        "empty": {}, "types": {"doctorId": 1, "departmentId": "x", "branchId": None, "sessions": "y"},
        "no sessions": {**base, "sessions": []}, "unknown": {**base, "x": 1},
        "session types": {**base, "sessions": [_session(day="Funday", startTime="9", endTime=1,
                                                        type="x", slotDuration=1.5,
                                                        maxPatientsPerSlot=51, status="x", y=1)]},
        "session empty": {**base, "sessions": [{}]},
        "non rfc uuid": {**base, "doctorId": "11111111-1111-1111-1111-111111111111"},
        "reversed": {**base, "sessions": [_session(endTime="08:00")]},
        "short": {**base, "sessions": [_session(endTime="09:10")]},
        "overlap": {**base, "sessions": [_session(), _session(startTime="12:00", endTime="14:00")]},
        "unknown doctor": {**base, "doctorId": str(uuid.uuid4())},
        "foreign doctor": {**base, "doctorId": other["users"]["director"]},
        "not a doctor": {**base, "doctorId": desk},
        "doctor elsewhere": {**base, "doctorId": ben},
        "inactive department": {**base, "departmentId": off},
        "foreign branch": {**base, "branchId": other["branch"]},
    }.items():
        call(f"create {label}", "POST", json=body, who=boss)
    schedule = call("create", "POST", json=base, who=boss)["data"]["id"]
    call("create duplicate", "POST", json=base, who=boss)
    call("create north", "POST", json={**base, "doctorId": ben, "branchId": north,
                                       "departmentId": hair, "sessions": [_session()]}, who=boss)
    call("create needs permission", "POST", json=base, who=who("asha", "Doctors"))

    call("doctors at branch", "GET", f"/meta/doctors?branchId={branch}", who=boss)
    call("list", "GET", who=boss)
    call("list desk", "GET", who=who("desk", "Reception"))
    call("list search", "GET", "?search=asha&sortBy=department.name:ASC", who=boss)
    call("list filtered", "GET", f"?filter.departmentId={hair}&filter.isArchived=false", who=boss)
    call("list branch", "GET", f"?filter.branchId=$in:{north}", who=boss)
    call("list bad branch", "GET", "?filter.branchId=1", who=boss)
    call("list foreign branch", "GET", f"?filter.branchId={other['branch']}", who=boss)
    call("list active branch", "GET", who={**boss, "x-active-branch-id": north})
    call("get", "GET", f"/{schedule}", who=boss)
    call("get bad id", "GET", "/abc", who=boss)
    call("get missing", "GET", f"/{uuid.uuid4()}", who=boss)
    call("get foreign", "GET", f"/{schedule}", who=scenario.headers(other, "director", role="Director"))
    call("get other branch", "GET", f"/{schedule}", who=who("ben", "Doctors"))
    call("no permission", "GET", who="nobody")

    call("update", "PUT", f"/{schedule}", who=boss,
         json={**base, "departmentId": hair, "doctorId": carl, "sessions": [_session(day="Sunday")]})
    call("update bad", "PUT", f"/{schedule}", who=boss, json={**base, "sessions": []})
    call("update bad id", "PUT", "/abc", who=boss, json=base)
    call("update bad both", "PUT", "/abc", who=boss, json={**base, "sessions": []})
    call("leave edit bad both", "PATCH", "/leaves/abc", who=boss, json={"status": "x"})
    call("update branch", "PUT", f"/{schedule}", who=boss, json={**base, "doctorId": ben, "branchId": north,
                                                                "sessions": [_session()]})
    call("update reread", "GET", f"/{schedule}", who=boss)
    call("archive foreign", "PATCH", f"/{schedule}/archive",
         who=scenario.headers(other, "director", role="Director"))
    call("archive", "PATCH", f"/{schedule}/archive", who=boss)
    call("archive again", "PATCH", f"/{schedule}/archive", who=boss)
    call("list archived", "GET", "?filter.isArchived=true", who=boss)
    call("list after archive", "GET", who=boss)

    # Leave
    leave = {"doctorId": asha, "startDate": "2027-03-01", "endDate": "2027-03-03",
             "leaveType": "Vacation", "reason": "  family  ", "notes": "  n ",
             "coveringDoctorId": carl}
    doctor = who("asha", "Doctors")
    for label, body in {
        "empty": {}, "types": {"doctorId": "1", "startDate": "1-1-1", "endDate": 4, "leaveType": "x",
                               "reason": 1, "coveringDoctorId": "z", "notifyPatients": "y", "notes": 2},
        "status not allowed": {**leave, "status": "Approved"},
        "reversed": {**leave, "endDate": "2027-02-01"},
        "bad month": {**leave, "startDate": "2027-13-01"},
        "cover self": {**leave, "coveringDoctorId": asha},
        "cover desk": {**leave, "coveringDoctorId": desk},
        "for someone else": {**leave, "doctorId": ben},
    }.items():
        call(f"leave {label}", "POST", "/leaves", json=body, who=doctor)
    first = call("leave create", "POST", "/leaves", json=leave, who=doctor)["data"]["id"]
    second = call("leave create by admin", "POST", "/leaves", who=who("admin", "Admin"),
         json={**leave, "doctorId": ben, "coveringDoctorId": None, "startDate": "2027-04-01",
               "endDate": "2027-04-01", "notifyPatients": False, "leaveType": "Sick Leave", "notes": None})["data"]["id"]
    call("leave list", "GET", "/leaves", who=doctor)
    call("leave list filtered", "GET", f"/leaves?doctorId={ben}&status=Pending", who=doctor)
    call("leave list foreign doctor", "GET", f"/leaves?doctorId={other['users']['director']}", who=doctor)
    call("leave list bad", "GET", "/leaves?doctorId=&status=x&zz=1", who=doctor)
    call("leave get", "GET", f"/leaves/{first}", who=doctor)
    call("leave get bad", "GET", "/leaves/1", who=doctor)
    call("leave get foreign", "GET", f"/leaves/{first}",
         who=scenario.headers(other, "director", role="Director"))

    change = {**leave, "reason": "changed"}
    call("leave edit own", "PATCH", f"/leaves/{first}", json={**change, "status": "Pending"}, who=doctor)
    call("leave edit bad", "PATCH", f"/leaves/{first}", json={**change, "status": "x"}, who=doctor)
    call("leave self approve", "PATCH", f"/leaves/{first}", json={**change, "status": "Approved"}, who=doctor)
    call("leave edit desk", "PATCH", f"/leaves/{first}", json=change, who=who("desk", "Reception"))
    call("leave edit no role claim", "PATCH", f"/leaves/{first}", json=change, who="director")
    call("leave move", "PATCH", f"/leaves/{second}", who=boss,
         json={**leave, "doctorId": asha, "coveringDoctorId": carl, "startDate": "2027-04-02",
               "endDate": "2027-04-05"})
    call("leave move cover", "PATCH", f"/leaves/{first}", who=boss, json={**change, "coveringDoctorId": ben})
    call("leave drop cover", "PATCH", f"/leaves/{first}", who=boss,
         json={**change, "coveringDoctorId": None})
    call("leave set cover", "PATCH", f"/leaves/{first}", who=boss, json={**change, "coveringDoctorId": ben})
    call("leave approve", "PATCH", f"/leaves/{first}", who=boss,
         json={**change, "coveringDoctorId": ben, "status": "Approved"})
    call("leave re-decide", "PATCH", f"/leaves/{first}", who=who("admin", "Admin"),
         json={**change, "coveringDoctorId": ben, "status": "Rejected"})
    call("leave cancel decided", "DELETE", f"/leaves/{first}", who=boss)
    call("leave cancel desk", "DELETE", f"/leaves/{second}", who=who("desk", "Reception"))
    call("leave cancel", "DELETE", f"/leaves/{second}", who=who("ben", "Doctors"))
    call("leave cancel again", "DELETE", f"/leaves/{second}", who=who("ben", "Doctors"))
    call("leave list end", "GET", "/leaves", who=doctor)

    run_sql(engine, 'UPDATE users SET "deletedAt" = now() WHERE id = :id', id=ben)
    call("list departed doctor", "GET", "?filter.isArchived=true", who=boss)
    call("get departed doctor", "GET", f"/{schedule}", who=boss)
    call("leave list departed", "GET", "/leaves", who=boss)

    call.rows(engine, "notices",
              'SELECT "userId", title, message, type, "entityType", "actionLabel", "actionUrl",'
              ' "readAt" IS NULL FROM notifications WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' ORDER BY title, message, "userId"::text', t=t)
    call.log[-1] = ("notices", 0, sorted(call.log[-1][2], key=str))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_schedules(results):
    for step in ("departments", "branches", "doctors", "list", "get", "leave list", "leave get",
                 "archive", "leave cancel"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create"][0] == 201 and results["leave create"][0] == 201
    assert results["get foreign"][0] == 404 and results["no permission"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
