"""Procedure rooms, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import json
import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder, grant
from tests.harness import differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PLAN = ("clinical.procedures.read", "clinical.procedures.update")
GRANTS = [f"tenant:procedure.{feature}:{action}"
          for feature, actions in (
              ("rooms", ("read", "create", "update", "delete", "status")),
              ("room-masters", ("read", "create", "update", "delete", "import")))
          for action in actions]

DAY = date.today() + timedelta(days=40)
while DAY.weekday() != 0:  # a Monday
    DAY += timedelta(days=1)


class Stamps(DeepRecorder):
    def _clean(self, value):
        if isinstance(value, dict) and isinstance(value.get("statusChangedAt"), str):
            value = {**value, "statusChangedAt": "<stamp>"}
        return super()._clean(value)


def clinic_for(engine):
    clinic = director_clinic(engine, "procedure.rooms", (), PLAN)
    grant(engine, clinic, "director", *GRANTS)
    return clinic


def seed_people(engine, clinic, room_id):
    """A therapist with timings, a patient, a sitting, an appointment and a holiday."""
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:8]
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        ids = {}
        for who in ("therapist", "consultant"):
            ids[who] = add('INSERT INTO users (email, password, "userType", "tenantId") VALUES'
                           " (:e, 'unused', 'TENANT', :t)", e=f"{who}-{tag}@example.test")
        c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName") VALUES'
                       " (:u, 'Tara', 'Iyer')"), {"u": ids["therapist"]})
        department = add('INSERT INTO departments ("tenantId", name, type) VALUES'
                         " (:t, 'Skin', 'Clinical')")
        ids["patient"] = scenario._one(
            c, 'INSERT INTO patients ("patientNumber", "fullName") VALUES (:n, \'Asha Rao\')',
            n=f"P-{tag}")
        scenario._one(c, 'INSERT INTO patient_tenant_links ("patientId", "tenantId")'
                         " VALUES (:p, :t)", p=ids["patient"], t=t)
        ids["procedure"] = add(
            'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost") VALUES (:t, :code, \'Peel\', \'Minor\','
            " 45, 100)", code=f"P-{tag}")
        for who, kinds in (("therapist", ("Procedure",)), ("consultant", ("OPD", "Procedure"))):
            schedule = add('INSERT INTO schedules ("tenantId", "doctorId", "departmentId",'
                           ' "branchId") VALUES (:t, :d, :dep, :b)', d=ids[who], dep=department,
                           b=branch)
            for order, kind in enumerate(kinds):
                start, end = ("09:00", "12:00") if order == 0 else ("14:00", "16:00")
                session = scenario._one(
                    c, 'INSERT INTO schedule_sessions ("scheduleId", day, "startTime",'
                       ' "endTime", type, "slotDuration", "sortOrder") VALUES'
                       " (:s, 'Monday', :a, :b, :k, 30, :o)", s=schedule, a=start, b=end, k=kind,
                    o=order)
                if order == 0:
                    scenario._one(c, 'INSERT INTO schedule_session_breaks ("sessionId",'
                                     ' "startTime", "endTime") VALUES (:s, \'10:30\', \'11:00\')',
                                  s=session)
        ids["case"] = add(
            'INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
            ' "branchId", "procedureId", "roomId", "roomLabel", "scheduledDate",'
            ' "scheduledTime", status, "durationMinutes") VALUES (:t, :p, :d, :b, :pr, :r,'
            " 'x', :day, '09:30', 'Scheduled', 30)", p=ids["patient"], d=ids["therapist"],
            b=branch, pr=ids["procedure"], r=room_id, day=DAY)
        add('INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
            ' "branchId", "appointmentDate", "startTime", "endTime", status) VALUES (:t, :p, :d,'
            " :dep, :b, :day, '11:00', '11:30', 'scheduled')", p=ids["patient"],
            d=ids["consultant"], dep=department, b=branch, day=DAY)
        add('INSERT INTO clinic_holidays ("tenantId", name, "startDate", "endDate",'
            ' "holidayType", "repeatsAnnually") VALUES (:t, \'Fest\', :d, :d, \'public\', true)',
            d=DAY.replace(year=DAY.year - 1))
    return ids


def run(client, engine):
    clinic, other = clinic_for(engine), clinic_for(engine)
    t, branch = clinic["tenant"], clinic["branch"]
    with engine.begin() as c:
        branch2 = scenario._one(c, 'INSERT INTO branches ("tenantId", name, code) VALUES'
                                   " (:t, 'North', 'N')", t=t)
    nothing = str(uuid.uuid4())
    call = Stamps(client, "/api/v1/procedures/rooms", clinic, names={
        branch: "<main>", branch2: "<north>", t: "<tenant>", other["branch"]: "<foreign-branch>",
        other["tenant"]: "<foreign-tenant>", nothing: "<nothing>", str(DAY): "<day>",
        str(date.today()): "<today>"})
    theirs = scenario.headers(other, "director")

    def made(step, method, path, **kwargs):
        body = call(step, method, path, **kwargs)
        return (body.get("data") or {}).get("id") or nothing

    # ── Buildings ───────────────────────────────────────────────────────────
    call("buildings empty", "GET", "/buildings")
    building = made("building create", "POST", "/buildings",
                    json={"branchId": branch, "name": " Main Wing ", "code": " MW "})
    building2 = made("building create 2", "POST", "/buildings",
                     json={"branchId": branch2, "name": "North Wing", "isActive": False})
    for label, body in {"empty": {}, "types": {"branchId": 1, "name": 2, "code": 3, "isActive": 1},
                        "long": {"branchId": "x", "name": "n" * 161, "code": "c" * 21},
                        "unknown": {"branchId": branch, "name": "ab", "zz": 1}}.items():
        call(f"building validation {label}", "POST", "/buildings", json=body)
    call("building duplicate", "POST", "/buildings", json={"branchId": branch, "name": "main wing"})
    call("building foreign branch", "POST", "/buildings",
         json={"branchId": other["branch"], "name": "Zed"})
    call("buildings list", "GET", "/buildings")
    call("buildings search", "GET", "/buildings?search=north&sortBy=name:DESC&limit=5")
    call("buildings filter", "GET", "/buildings?filter.isActive=true")
    call("buildings branch", "GET", f"/buildings?branchId={branch2}")
    call("buildings bad branch", "GET", "/buildings?branchId=abc")
    call("building get", "GET", f"/buildings/{building}")
    call("building get bad", "GET", "/buildings/abc")
    call("building get foreign", "GET", f"/buildings/{building}", who=theirs)
    call("building update", "PUT", f"/buildings/{building}",
         json={"branchId": branch, "name": "Main Wing", "code": "M2"})
    call("building update same", "PUT", f"/buildings/{building}",
         json={"branchId": branch, "name": "Main Wing", "code": "M2"})
    call("building update dup", "PUT", f"/buildings/{building2}",
         json={"branchId": branch, "name": "MAIN WING"})
    call("building update bad both", "PUT", "/buildings/abc", json={})
    call("building update foreign", "PUT", f"/buildings/{building}", who=theirs,
         json={"branchId": other["branch"], "name": "Stolen"})

    # ── Floors ──────────────────────────────────────────────────────────────
    floor = made("floor create", "POST", "/floors",
                 json={"buildingId": building, "name": " Ground ", "floorNumber": "0"})
    floor2 = made("floor create 2", "POST", "/floors",
                  json={"buildingId": building, "name": "First", "floorNumber": 1})
    north = made("floor create north", "POST", "/floors",
                 json={"buildingId": building2, "name": "Ground", "floorNumber": 0})
    for label, body in {"empty": {}, "types": {"buildingId": building, "name": 1,
                                               "floorNumber": "a", "isActive": "no"},
                        "range": {"buildingId": building, "name": "", "floorNumber": 501},
                        "fraction": {"buildingId": building, "name": "q", "floorNumber": -1.5},
                        "null": {"buildingId": building, "name": "q", "floorNumber": None}}.items():
        call(f"floor validation {label}", "POST", "/floors", json=body)
    call("floor dup number", "POST", "/floors",
         json={"buildingId": building, "name": "New", "floorNumber": 1})
    call("floor dup name", "POST", "/floors",
         json={"buildingId": building, "name": "ground", "floorNumber": 7})
    call("floor foreign building", "POST", "/floors",
         json={"buildingId": nothing, "name": "New", "floorNumber": 7})
    call("floors list", "GET", "/floors")
    call("floors filtered", "GET", f"/floors?filter.buildingId={building}&search=fir")
    call("floors branch", "GET", f"/floors?branchId={branch2}")
    call("floor get", "GET", f"/floors/{floor}")
    call("floor get foreign", "GET", f"/floors/{floor}", who=theirs)
    call("floor update", "PUT", f"/floors/{floor2}",
         json={"buildingId": building, "name": "First Floor", "floorNumber": 2, "isActive": False})
    call("floor update dup", "PUT", f"/floors/{floor2}",
         json={"buildingId": building, "name": "Ground", "floorNumber": 2})
    call("building delete with floors", "DELETE", f"/buildings/{building}")

    # ── Wards ───────────────────────────────────────────────────────────────
    ward = made("ward create", "POST", "/wards",
                json={"floorId": floor, "name": " General ", "code": "G", "wardType": " General ",
                      "ratePerDay": 1500.5})
    ward2 = made("ward create plain", "POST", "/wards", json={"floorId": floor, "name": "ICU"})
    for label, body in {"empty": {}, "types": {"floorId": floor, "name": 1, "wardType": 2,
                                               "ratePerDay": "1", "code": 3},
                        "range": {"floorId": floor, "name": "a", "ratePerDay": -1.234,
                                  "wardType": "w" * 41}}.items():
        call(f"ward validation {label}", "POST", "/wards", json=body)
    call("ward duplicate", "POST", "/wards", json={"floorId": floor, "name": "general"})
    call("ward foreign floor", "POST", "/wards", json={"floorId": nothing, "name": "Zed"})
    call("wards list", "GET", "/wards?sortBy=ratePerDay:DESC")
    call("wards filtered", "GET", f"/wards?filter.floorId={floor}&search=gene")
    call("ward get", "GET", f"/wards/{ward}")
    call("ward get foreign", "GET", f"/wards/{ward}", who=theirs)
    call("ward update", "PUT", f"/wards/{ward2}",
         json={"floorId": floor, "name": "ICU 2", "wardType": "ICU"})
    call("ward update rate", "PUT", f"/wards/{ward}",
         json={"floorId": floor, "name": "General", "ratePerDay": 2000})
    call("floor delete with wards", "DELETE", f"/floors/{floor}")

    # ── Room masters ────────────────────────────────────────────────────────
    call("masters options", "GET", "/masters/options")
    call("masters options all", "GET", "/masters/options?activeOnly=false")
    call("masters options blank", "GET", "/masters/options?activeOnly=")
    call("masters options extra", "GET", "/masters/options?x=1")
    call("masters list", "GET", "/masters/room_type")
    call("masters list q", "GET", "/masters/bed_feature?search=oxy&sortBy=name:DESC&limit=3")
    call("masters bad category", "GET", "/masters/floor")
    option = made("master create", "POST", "/masters/room_type",
                  json={"name": " Laser Suite ", "description": " d ", "sortOrder": "5"})
    for label, body in {"empty": {}, "types": {"name": 1, "description": 2, "isActive": "y",
                                               "sortOrder": "a"},
                        "range": {"name": "n" * 121, "sortOrder": -1},
                        "blank": {"name": "  "}}.items():
        call(f"master validation {label}", "POST", "/masters/room_type", json=body)
    call("master bad category and body", "POST", "/masters/nope", json={})
    call("master duplicate", "POST", "/masters/room_type", json={"name": "laser suite"})
    call("master update", "PUT", f"/masters/room_type/{option}",
         json={"name": "Laser Room", "isActive": False})
    call("master update same", "PUT", f"/masters/room_type/{option}",
         json={"name": "Laser Room", "isActive": False})
    call("master update dup", "PUT", f"/masters/room_type/{option}", json={"name": "OT"})
    call("master update other category", "PUT", f"/masters/bed_feature/{option}",
         json={"name": "q"})
    call("master update bad id", "PUT", "/masters/nope/abc", json={})
    call("master foreign", "PUT", f"/masters/room_type/{option}", who=theirs, json={"name": "q"})
    call("masters after", "GET", "/masters/options?activeOnly=true")
    call("master delete", "DELETE", f"/masters/room_type/{option}")
    call("master delete again", "DELETE", f"/masters/room_type/{option}")
    call("master template", "GET", "/masters/bed_category/import-template")
    call("master template bad", "GET", "/masters/x/import-template")
    csv = ("name,description,sortOrder,isActive\nHydro Room,water,3,yes\nRecovery,updated,2,no\n"
           ",missing,1,yes\nBad,x,abc,yes\nNeg,x,-1,yes\n")
    call("master import", "POST", "/masters/room_type/import",
         files={"file": ("m.csv", csv, "text/csv")})
    call("master import no column", "POST", "/masters/room_type/import",
         files={"file": ("m.csv", "title\nx\n", "text/csv")})
    call("master import not multipart", "POST", "/masters/room_type/import", json={})
    call("masters after import", "GET", "/masters/room_type?limit=50")

    # ── Rooms ───────────────────────────────────────────────────────────────
    with engine.begin() as c:
        asset = scenario._one(
            c, 'INSERT INTO procedure_equipment_assets ("tenantId", code, name, category)'
               " VALUES (:t, 'E1', 'Laser', 'x')", t=t)
    call.names[asset] = "<asset>"
    room_body = {
        "name": " OT-1 ", "code": " ot-1 ", "type": "OT", "floorId": floor, "wardId": ward,
        "capacity": "2", "status": "Available", "features": ["AC", " Scrub Station "],
        "operatingHours": {"start": "08:00", "end": "13:00"}, "turnaroundTime": 15,
        "notes": " n ", "lastCleanedAt": "2026-01-02T10:00:00Z",
        "nextMaintenanceDate": "2027-02-01",
        "equipment": [{"id": asset, "name": "Laser", "status": "Working",
                       "lastMaintenance": "2026-01-01"}],
    }
    call("rooms empty", "GET")
    call("summary empty", "GET", "/summary")
    room = made("room create", "POST", "", json=room_body)
    opd = made("room create opd", "POST", "", json={
        **room_body, "name": "OPD 1", "code": "opd1", "wardId": None, "floorId": floor2,
        "equipment": [], "features": [], "lastCleanedAt": None, "notes": "",
        "nextMaintenanceDate": None, "type": "Procedure Room"})
    for label, body in {
        "empty": {},
        "types": {"name": 1, "code": 2, "type": 3, "floorId": "x", "wardId": "y",
                  "capacity": "a", "status": 4, "features": "f", "operatingHours": "h",
                  "turnaroundTime": -1, "isActive": "y", "notes": 1, "lastCleanedAt": "x",
                  "nextMaintenanceDate": 5, "equipment": "e"},
        "nested": {**room_body, "operatingHours": {"start": "8", "x": 1},
                   "equipment": [{"id": "", "status": 1, "lastMaintenance": "no"}],
                   "features": [1, "f" * 121]},
        "nulls": {**room_body, "operatingHours": None, "equipment": None},
        "no hours": {k: v for k, v in room_body.items() if k != "operatingHours"},
        "hours": {**room_body, "operatingHours": {"start": "10:00", "end": "09:00"}},
    }.items():
        call(f"room validation {label}", "POST", "", json=body)
    call("room bad type", "POST", "", json={**room_body, "type": "Nope"})
    call("room bad status", "POST", "", json={**room_body, "status": "Nope"})
    call("room bad feature", "POST", "", json={**room_body, "features": ["Nope"]})
    call("room bad equipment status", "POST", "", json={
        **room_body, "equipment": [{"id": asset, "name": "L", "status": "Nope"}]})
    call("room unknown equipment", "POST", "", json={
        **room_body, "equipment": [{"id": nothing, "name": "L", "status": "Working"}]})
    call("room duplicate code", "POST", "", json={**room_body, "name": "Other"})
    call("room duplicate name", "POST", "", json={**room_body, "name": "ot-1", "code": "Z9"})
    call("room foreign floor", "POST", "", json={**room_body, "floorId": nothing})
    call("room foreign ward", "POST", "", json={**room_body, "wardId": nothing})
    call("room ward of other floor", "POST", "", json={**room_body, "floorId": floor2})
    call("rooms list", "GET")
    call("rooms list filtered", "GET",
         f"?filter.type=$in:OT,Ward&search=ot&sortBy=name:ASC&filter.floorId={floor}")
    call("rooms opd only", "GET", "?filter.wardId=$null")
    call("rooms branch", "GET", f"?branchId={branch2}")
    call("rooms bad branch", "GET", "?branchId=1")
    call("summary", "GET", "/summary")
    call("room get", "GET", f"/{room}")
    call("room get date", "GET", f"/{room}?date=2026-01-01")
    call("room get bad query", "GET", f"/{room}?date=x&y=1")
    call("room get bad id", "GET", "/abc")
    call("room get both bad", "GET", "/abc?date=x")
    call("beds both bad", "GET", "/abc/beds?branchId=1")
    call("room get missing", "GET", f"/{nothing}")
    call("room get foreign", "GET", f"/{room}", who=theirs)

    ids = seed_people(engine, clinic, room)
    for key, value in ids.items():
        call.names[value] = f"<{key}>"
    therapist, consultant = ids["therapist"], ids["consultant"]

    call("room get booked", "GET", f"/{room}?date={DAY}")
    call("schedule today", "GET", "/schedule")
    call("schedule day", "GET", f"/schedule?date={DAY}")
    call("schedule filtered", "GET", f"/schedule?date={DAY}&type=OT&roomId={room}&branchId={branch}")
    call("schedule bad", "GET", "/schedule?type=&roomId=1&branchId=2&date=3x&zz=1")

    def slots(step, query):
        call(step, "GET", f"/availability?{query}")

    base = f"roomId={room}&date={DAY}&durationMinutes=45"
    slots("availability closed", base)
    with engine.begin() as c:
        c.execute(text('UPDATE clinic_holidays SET "isActive" = false WHERE "tenantId" = :t'),
                  {"t": t})
    slots("availability", base)
    slots("availability steps", base + "&slotIntervalMinutes=30&branchId=" + branch)
    slots("availability therapist", base + f"&therapistId={therapist}&slotIntervalMinutes=15")
    slots("availability excluding", base + f"&therapistId={therapist}"
          f"&excludeScheduledCaseId={ids['case']}")
    slots("availability untimed", base + f"&therapistId={nothing}")
    slots("availability past", f"roomId={room}&date=2026-01-05&durationMinutes=60")
    slots("availability bad", "roomId=1&date=x&durationMinutes=1&slotIntervalMinutes=&therapistId=2"
          "&zz=1")
    slots("availability none", "")
    slots("availability foreign", f"roomId={nothing}&date={DAY}&durationMinutes=45")

    def staff(step, query):
        call(step, "GET", f"/staff-availability?{query}")

    base = f"branchId={branch}&date={DAY}&durationMinutes=30"
    staff("staff therapist", base + f"&staffId={therapist}&role=therapist")
    staff("staff consultant", base + f"&staffId={consultant}&role=consultant")
    staff("staff consultant with therapist",
          base + f"&staffId={consultant}&role=consultant&therapistId={therapist}")
    staff("staff consultant self",
          base + f"&staffId={consultant}&role=consultant&therapistId={consultant}")
    staff("staff untimed", base + f"&staffId={nothing}&role=therapist")
    staff("staff bad", "staffId=1&role=x&date=y&durationMinutes=a")
    with engine.begin() as c:
        c.execute(text('INSERT INTO schedule_leave_requests ("tenantId", "doctorId", "startDate",'
                       ' "endDate", "leaveType", reason, status, "appliedOn") VALUES (:t, :d,'
                       " :day, :day, 'casual', 'x', 'Approved', now())"),
                  {"t": t, "d": therapist, "day": DAY})
    staff("staff on leave", base + f"&staffId={therapist}&role=therapist")
    staff("staff therapist on leave",
          base + f"&staffId={consultant}&role=consultant&therapistId={therapist}")

    # ── Beds ────────────────────────────────────────────────────────────────
    call("beds empty", "GET", f"/{room}/beds")
    bed = made("bed create", "POST", f"/{room}/beds",
               json={"bedNumber": " B1 ", "category": "general", "features": ["Call Bell"]})
    bed2 = made("bed create plain", "POST", f"/{room}/beds",
                json={"bedNumber": "B2", "category": " ICU ", "isActive": False})
    for label, body in {"empty": {}, "types": {"bedNumber": 1, "category": 2, "features": "x",
                                               "isActive": 1, "status": "Vacant"},
                        "features": {"bedNumber": "n" * 21, "category": "", "features": [1] * 31}
                        }.items():
        call(f"bed validation {label}", "POST", f"/{room}/beds", json=body)
    call("bed duplicate", "POST", f"/{room}/beds", json={"bedNumber": "b1", "category": "ICU"})
    call("bed bad category", "POST", f"/{room}/beds", json={"bedNumber": "B9", "category": "Zz"})
    call("bed bad feature", "POST", f"/{room}/beds",
         json={"bedNumber": "B9", "category": "ICU", "features": ["Zz"]})
    call("bed bad room", "POST", "/abc/beds", json={})
    call("bed missing room", "GET", f"/{nothing}/beds")
    call("bed foreign room", "GET", f"/{room}/beds", who=theirs)
    call("beds list", "GET", f"/{room}/beds?filter.category=$in:general,ICU&sortBy=bedNumber:DESC")
    bed_body = {"bedNumber": "B1", "category": "general", "features": ["Call Bell"]}
    call("bed update same", "PUT", f"/{room}/beds/{bed}", json=bed_body)
    call("bed update", "PUT", f"/{room}/beds/{bed}",
         json={**bed_body, "status": "Under Cleaning", "features": []})
    call("bed update dup", "PUT", f"/{room}/beds/{bed}", json={**bed_body, "bedNumber": "b2"})
    call("bed to occupied", "PUT", f"/{room}/beds/{bed}", json={**bed_body, "status": "Occupied"})
    call("bed update bad", "PUT", f"/{room}/beds/abc", json={"status": "x"})
    call("bed update missing", "PUT", f"/{room}/beds/{nothing}", json=bed_body)
    with engine.begin() as c:
        c.execute(text("UPDATE hospital_beds SET status = 'Occupied' WHERE id = :id"), {"id": bed})
    call("held bed status", "PUT", f"/{room}/beds/{bed}", json={**bed_body, "status": "Vacant"})
    call("held bed inactive", "PUT", f"/{room}/beds/{bed}", json={**bed_body, "isActive": False})
    call("held bed edit", "PUT", f"/{room}/beds/{bed}", json=bed_body)
    call("held bed delete", "DELETE", f"/{room}/beds/{bed}")
    wardless = made("bed in room without ward", "POST", f"/{opd}/beds",
                    json={"bedNumber": "D1", "category": "general"})
    call("board", "GET", f"/beds?buildingId={building}")
    call("board wardless room", "GET", f"/beds?buildingId={building}&roomId={opd}")
    call("board by ward skips wardless", "GET", f"/beds?buildingId={building}&wardId={ward}")
    call("wardless bed delete", "DELETE", f"/{opd}/beds/{wardless}")
    call("board filtered", "GET", f"/beds?buildingId={building}&floorId={floor}&wardId={ward}"
         f"&roomId={room}&category=ICU&status=Vacant")
    call("board bad", "GET", "/beds?floorId=1&zz=1")
    call("board foreign", "GET", f"/beds?buildingId={building}", who=theirs)
    call("room delete in use", "DELETE", f"/{room}")

    # ── Room update, status, delete ─────────────────────────────────────────
    with engine.begin() as c:
        c.execute(text("UPDATE hospital_beds SET status = 'Vacant' WHERE id = :id"), {"id": bed})
    call("room update same", "PUT", f"/{room}", json=room_body)
    call("room update", "PUT", f"/{room}", json={
        **room_body, "name": "OT One", "code": "OT-1B", "capacity": 3, "features": ["AC"],
        "notes": None, "equipment": []})
    call("room move floor", "PUT", f"/{room}", json={**room_body, "floorId": north,
                                                     "wardId": None, "name": "OT One"})
    call("room opd move", "PUT", f"/{opd}", json={**room_body, "floorId": floor, "wardId": ward2,
                                                  "name": "OPD 1", "code": "OPD1"})
    call("room update bad", "PUT", "/abc", json={})
    call("room update missing", "PUT", f"/{nothing}", json=room_body)
    call("room after", "GET", f"/{room}?date={DAY}")
    call("room status", "PATCH", f"/{opd}/status", json={"status": "Cleaning"})
    call("room status bad", "PATCH", f"/{opd}/status", json={"status": "Nope"})
    call("room status empty", "PATCH", f"/{opd}/status", json={})
    call("room delete booked", "DELETE", f"/{room}")
    call("ward delete with rooms", "DELETE", f"/wards/{ward}")
    call("room delete", "DELETE", f"/{opd}")
    call("room delete again", "DELETE", f"/{opd}")
    call("bed delete", "DELETE", f"/{room}/beds/{bed2}")
    call("bed delete again", "DELETE", f"/{room}/beds/{bed2}")
    spare = made("ward create spare", "POST", "/wards", json={"floorId": floor, "name": "Spare"})
    call("ward delete", "DELETE", f"/wards/{spare}")
    call("ward delete again", "DELETE", f"/wards/{spare}")
    call("ward delete empty", "DELETE", f"/wards/{ward2}")
    call("floor delete empty", "DELETE", f"/floors/{floor2}")
    call("floor delete north", "DELETE", f"/floors/{north}")
    call("building delete empty", "DELETE", f"/buildings/{building2}")
    call("building delete foreign", "DELETE", f"/buildings/{building}", who=theirs)

    # ── Permissions ─────────────────────────────────────────────────────────
    for step, method, path in (
        ("rooms", "GET", ""), ("create", "POST", ""), ("masters", "GET", "/masters/room_type"),
        ("options", "GET", "/masters/options"), ("buildings", "GET", "/buildings"),
        ("beds", "GET", "/beds"), ("room", "GET", "/abc"), ("delete", "DELETE", "/abc"),
        ("status", "PATCH", "/abc/status"), ("floor", "PUT", "/floors/abc"),
    ):
        call(f"needs permission {step}", method, path, who="nobody")

    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t ORDER BY "createdAt", id'), {"t": t}).all()
    for index, row in enumerate(journal):
        call.log.append((f"journal {index}", 0, call._clean(list(row))))
    call.log.append(("journal size", 0, len(journal)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_rooms(results):
    for step in ("buildings list", "floors list", "wards list", "masters list", "rooms list",
                 "room get booked", "schedule day", "availability", "availability therapist",
                 "staff therapist", "beds list", "board", "room update", "summary"):
        assert results[step][0] == 200, (step, results[step])
    wardless = results["board wardless room"][1]["data"]
    assert [(b["bedNumber"], b["wardId"], b["wardName"], b["wardType"]) for b in wardless] == [
        ("D1", None, None, None)]
    assert all(b["roomName"] != "OPD 1" for b in results["board by ward skips wardless"][1]["data"])
    for step in ("building create", "floor create", "ward create", "master create",
                 "room create", "bed create", "master import"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("ward delete", "floor delete north", "building delete empty", "room delete",
                 "bed delete", "master delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["room get foreign"][0] == 404
    assert results["needs permission rooms"][0] == 403
    assert results["availability therapist"][1]["data"]["slots"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
