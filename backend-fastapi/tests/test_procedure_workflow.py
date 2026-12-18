"""Procedure bookings and scheduled sittings, alone and against NestJS.

Besides the responses, the rows each run leaves behind (bills, holds, stock, notices,
journal) are compared. Setup: see test_tax_rates.py.
"""

import json
import os
import re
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
GRANTS = [f"tenant:procedure.workflow:{a}" for a in ("read", "create", "update", "status")]

DAY = date.today() + timedelta(days=40)
while DAY.weekday() != 0:  # a Monday
    DAY += timedelta(days=1)


class Rec(DeepRecorder):
    def _clean(self, value):
        if isinstance(value, dict):
            value = {k: "<stamp>" if isinstance(v, str) and k in
                     ("assignedAt", "paidAt", "releasedAt") else v for k, v in value.items()}
        if isinstance(value, str):
            value = re.sub(r"INV-\d{8}-\d{4,}", "INV-x", value)
            value = re.sub(r"\b([KV])-[0-9a-f]{10}\b", r"\1-x", value)
        return super()._clean(value)


def seed(engine):
    clinic = director_clinic(engine, "procedure.workflow", (), PLAN)
    grant(engine, clinic, "director", *GRANTS)
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:8]
    ids = {}
    with engine.begin() as c:
        def add(sql, **p):
            return scenario._one(c, sql, **p)

        ids["north"] = add('INSERT INTO branches ("tenantId", name, code) VALUES'
                           " (:t, 'North', 'N')", t=t)
        desk = add('INSERT INTO roles (name, "tenantId") VALUES (\'Reception\', :t)', t=t)
        pay = c.execute(text("SELECT id FROM permissions WHERE slug ="
                             " 'tenant:finance.billing:payment'")).scalar()
        if not pay:
            pay = add('INSERT INTO permissions (slug, permission, "user", feature) VALUES'
                      " ('tenant:finance.billing:payment', 'payment', 'tenant', 'finance.billing')")
        c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                  {"r": desk, "p": str(pay)})
        roles = {name: add('INSERT INTO roles (name, "tenantId") VALUES (:n, :t)', n=name, t=t)
                 for name in ("Therapist", "Doctors", "Aesthetic Consultant")}
        for who, role, first in (
                ("therapist", roles["Therapist"], "Tara"), ("doctor", roles["Doctors"], "Dev"),
                ("consultant", roles["Aesthetic Consultant"], "Cara"), ("desk", desk, "Ria"),
                ("away", roles["Doctors"], "Ann")):
            ids[who] = add('INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                           " VALUES (:e, 'unused', 'TENANT', :t, :r)",
                           e=f"{who}-{tag}@example.test", t=t, r=role)
            c.execute(text(
                'INSERT INTO user_profiles ("userId", "firstName", "lastName", "consultationFee",'
                ' "branchId") VALUES (:u, :f, \'Iyer\', :fee, :b)'),
                {"u": ids[who], "f": first, "fee": 300 if who == "doctor" else None,
                 "b": None if who == "away" else branch})
        ids["department"] = add('INSERT INTO departments ("tenantId", name, type) VALUES'
                                " (:t, 'Skin', 'Clinical')", t=t)
        for key, name, phone in (("patient", "Asha Rao", "9876500001"),
                                 ("patient2", "Binu %_ Das", None)):
            ids[key] = add('INSERT INTO patients ("patientNumber", "fullName", phone) VALUES'
                           " (:n, :name, :phone)", n=f"{key[-1]}-{tag}", name=name, phone=phone)
            add('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)',
                p=ids[key], t=t)
        for key, code, qty, minimum, kind, state, active in (
                ("gauze", "C1", 10, 2, "Single Use", "In Stock", True),
                ("probe", "C2", 5, 1, "Reusable", "In Stock", True),
                ("empty", "C3", 0, 1, "Single Use", "Out of Stock", True)):
            ids[key] = add(
                'INSERT INTO procedure_consumables ("tenantId", code, name, category, unit,'
                ' "stockQty", "minStockLevel", "maxStockLevel", "reorderLevel", "purchasePrice",'
                ' "issuePrice", status, "isActive", "usageType") VALUES (:t, :code, :name,'
                " 'Consumable', 'pcs', :qty, :minimum, 100, 1, 5, 10, :state, :active, :kind)",
                t=t, code=code, name=key.title(), qty=qty, minimum=minimum, state=state,
                active=active, kind=kind)
        for key, code, state in (("laser", "E1", "Available"), ("lamp", "E2", "Available"),
                                 ("broken", "E3", "Under Maintenance")):
            ids[key] = add('INSERT INTO procedure_equipment_assets ("tenantId", code, name,'
                           " category, status) VALUES (:t, :c, :n, 'x', :s)", t=t, c=code,
                           n=key.title(), s=state)
        # The equipment route accepts only version 4 ids, which the database does not make.
        for key, code, state in (("laser4", "F1", "Available"), ("lamp4", "F2", "In Use"),
                                 ("broken4", "F3", "Retired")):
            ids[key] = add('INSERT INTO procedure_equipment_assets (id, "tenantId", code, name,'
                           " category, status) VALUES (:id, :t, :c, :n, 'x', :s)",
                           id=str(uuid.uuid4()), t=t, c=code, n=key.title(), s=state)
        materials = [{"consumableId": ids["gauze"], "name": "Gauze", "category": "Consumable",
                      "quantity": 2, "unit": "pcs", "unitCost": 10},
                     {"name": "Cotton", "quantity": 1, "unitCost": 2.5, "notes": " soft "}]
        equipment = ["Trolley", {"equipmentId": ids["laser"], "name": "Laser"}]
        for key, code, name, category, base, gst, inclusive, dep, mats, equip, minutes in (
                ("peel", "PEEL", "Chemical Peel", "Minor", 1000, 18, False, ids["department"],
                 materials, equipment, 45),
                ("graft", "GRAFT", "Graft", "Surgical", 2000, 5, True, None, [], [], 60),
                ("plain", "PLAIN", "Plain", "Minor", 500, 0, False, ids["department"], [], [], 30),
                ("off", "OFF", "Retired", "Minor", 1, 0, False, ids["department"], [], [], 30)):
            ids[key] = add(
                'INSERT INTO procedure_catalog ("tenantId", "departmentId", code, name, category,'
                ' "estimatedDurationMinutes", "baseCost", "gstPercent", "priceIncludesGst",'
                ' "materialsRequired", "equipmentRequired", "anesthesiaType", "isActive",'
                ' "calendarColor") VALUES (:t, :dep, :code, :name, :cat, :m, :base, :gst, :inc,'
                " CAST(:mats AS jsonb), CAST(:equip AS jsonb), 'Local', :active, '#112233')",
                t=t, dep=dep, code=code, name=name, cat=category, m=minutes, base=base, gst=gst,
                inc=inclusive, mats=json.dumps(mats), equip=json.dumps(equip),
                active=key != "off")
        ids["pack"] = add(
            'INSERT INTO procedure_packages ("tenantId", code, name, procedures, "packagePrice",'
            ' "gstPercent", "departmentId") VALUES (:t, \'PK\', \'Glow pack\','
            " CAST(:p AS jsonb), 2500, 18, NULL)", t=t, p=json.dumps([
                {"procedureId": ids["peel"], "procedureCode": "PEEL", "baseCost": 1000,
                 "totalCost": 1180, "count": 2},
                {"procedureId": ids["plain"], "procedureCode": "PLAIN", "baseCost": 500,
                 "totalCost": 500, "count": 1}]))
        floor = add('INSERT INTO hospital_floors ("tenantId", "buildingId", name, "floorNumber")'
                    " VALUES (:t, :b, 'G', 0)", t=t, b=add(
                        'INSERT INTO hospital_buildings ("tenantId", "branchId", name) VALUES'
                        " (:t, :b, 'Main')", t=t, b=branch))
        for key, name, where, active in (("room", "OT-1", branch, True),
                                         ("room2", "OT-2", branch, True),
                                         ("room3", "Far", ids["north"], True),
                                         ("closed", "Shut", branch, False)):
            ids[key] = add(
                'INSERT INTO procedure_rooms ("tenantId", "branchId", "floorId", floor, building, name, code, type,'
                ' status, "operatingHours", "isActive") VALUES (:t, :b, :f, \'G\', \'Main\', :n, :n, \'OT\','
                " 'Available', CAST(:h AS jsonb), :a)", t=t, b=where, f=floor, n=name,
                h=json.dumps({"start": "08:00", "end": "20:00"}), a=active)
        for who, kinds in (("therapist", ("Procedure", "Surgery")),
                           ("doctor", ("Procedure", "Surgery")),
                           ("consultant", ("OPD", "Procedure"))):
            schedule = add('INSERT INTO schedules ("tenantId", "doctorId", "departmentId",'
                           ' "branchId") VALUES (:t, :d, :dep, :b)', t=t, d=ids[who],
                           dep=ids["department"], b=branch)
            for order, kind in enumerate(kinds):
                start, end = ("09:00", "17:00") if order == 0 else ("18:00", "20:00")
                session = add(
                    'INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime",'
                    ' type, "slotDuration", "sortOrder") VALUES (:s, \'Monday\', :a, :b, :k, 30,'
                    " :o)", s=schedule, a=start, b=end, k=kind, o=order)
                if order == 0:
                    add('INSERT INTO schedule_session_breaks ("sessionId", "startTime",'
                        ' "endTime") VALUES (:s, \'13:00\', \'14:00\')', s=session)
    return clinic, ids


def seed_visit(engine, clinic, ids):
    """""A sitting on a consultation's bill, and a package sitting with a consultant."""""
    t, branch = clinic["tenant"], clinic["branch"]
    with engine.begin() as c:
        def add(sql, **p):
            return scenario._one(c, sql, t=t, **p)

        group = add('INSERT INTO booking_groups ("tenantId", "patientId", "branchId", reference) VALUES'
                    " (:t, :p, :b, :ref)", p=ids["patient2"], b=branch, ref=f"BG-{uuid.uuid4().hex[:8]}")
        ids["visit"] = add(
            'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
            ' "branchId", "appointmentDate", "startTime", "endTime", status, "visitType",'
            """ "bookingGroupId") VALUES (:t, :p, :d, :dep, :b, :day, '16:00', '16:30',"""
            " 'scheduled', 'OPD', :g)", p=ids["patient2"], d=ids["doctor"],
            dep=ids["department"], b=branch, day=DAY, g=group)
        bill = add('INSERT INTO patient_invoices ("tenantId", "patientId", "appointmentId",'
                   ' "invoiceNumber", "invoiceDate", currency, status, subtotal, discount, tax,'
                   """ total, "amountPaid", "amountDue") VALUES (:t, :p, :a, :n, now(), 'INR',"""
                   " 'paid', 400, 50, 0, 350, 350, 0)", p=ids["patient2"], a=ids["visit"],
                   n=f"V-{uuid.uuid4().hex[:10]}")
        add('INSERT INTO patient_invoice_items ("tenantId", "invoiceId", description, qty, rate,'
            " amount) VALUES (:t, :i, 'Consultation', 1, 400, 400)", i=bill)
        ids["grouped"] = add(
            'INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
            ' "branchId", "procedureId", "scheduledDate", "scheduledTime", "bookingGroupId",'
            """ "totalCost", "additionalServices") VALUES (:t, :p, :d, :b, :pr, :day, '16:00',"""
            " :g, 1210, CAST(:extra AS jsonb))", p=ids["patient2"], d=ids["doctor"], b=branch,
            pr=ids["peel"], day=DAY, g=group, extra=json.dumps(
                [{"name": "Kit", "quantity": 2, "unitPrice": 30, "amount": 60}]))
        package = add('INSERT INTO patient_packages ("tenantId", "patientId", "packageName",'
                      ' "sittingsPurchased", "purchaseDate", "expiryDate", price) VALUES'
                      " (:t, :p, 'Six peels', 6, :day, :day, 6000)", p=ids["patient"], day=DAY)
        sold = add('INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
                   ' "invoiceDate", currency, status, subtotal, total, "amountPaid",'
                   """ "amountDue") VALUES (:t, :p, :n, now(), 'INR', 'partial', 6000, 6000,"""
                   " 1000, 5000)", p=ids["patient"], n=f"K-{uuid.uuid4().hex[:10]}")
        add('INSERT INTO patient_advised_plans ("tenantId", "patientId", "estimateNo", name,'
            ' "planType", "advisedByUserId", "advisedOn", "validTill", "invoiceId",'
            """ "patientPackageId") VALUES (:t, :p, 'E1', 'Plan', 'package', :d, :day, :day,"""
            " :i, :k)", p=ids["patient"], d=ids["doctor"], day=DAY, i=sold, k=package)
        ids["packaged"] = add(
            'INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
            ' "consultantId", "branchId", "procedureId", "scheduledDate", "scheduledTime",'
            ' "packageItemIndex", "patientPackageId", "totalCost") VALUES (:t, :p, :d, :con, :b,'
            " :pr, :day, '14:30', 1, :k, 0)", p=ids["patient"], d=ids["therapist"],
            con=ids["consultant"], b=branch, pr=ids["plain"], day=DAY, k=package)


DUMPS = {
    "cases": 'SELECT status::text, "scheduledTime", "doctorId", "patientId", "procedureId",'
             ' "roomId", "roomLabel", "totalCost", "additionalServices", "plannedEquipment",'
             ' "plannedConsumables", "actualConsumables", "packageItemIndex",'
             ' "anesthesiaType", "consentStatus" FROM procedure_scheduled_cases'
             ' WHERE "tenantId" = :t ORDER BY "createdAt", "packageItemIndex", id',
    "holds": 'SELECT r."resourceType"::text, r.status::text, r."resourceLabel", r.quantity,'
             ' r."startAt", r."endAt", r."releaseReason", r."consumableUsageType"::text'
             ' FROM procedure_resource_reservations r WHERE r."tenantId" = :t'
             " ORDER BY 1, 2, 3, 4, 5, 6, 7",
    "invoices": 'SELECT notes, status, subtotal, discount, tax, total, "amountPaid",'
                ' "amountDue", "paymentMethod", "appointmentId", "branchId", currency, "dueDate",'
                ' "paidAt" IS NULL, "createdByUserId" FROM patient_invoices WHERE "tenantId" = :t'
                ' ORDER BY "createdAt", id',
    "items": 'SELECT n.notes, i."serviceType", i.description, i.qty, i.rate, i.amount,'
             ' i."sortOrder", i."gstPercent", i."taxTreatment", i."taxableAmount",'
             ' i."cgstAmount", i."sgstAmount", i."priceIncludesGst" FROM patient_invoice_items i'
             ' JOIN patient_invoices n ON n.id = i."invoiceId" WHERE i."tenantId" = :t'
             ' ORDER BY n."createdAt", n.id, i."sortOrder", i.description',
    "payments": 'SELECT amount, method, source, status, "transactionReference", notes'
                ' FROM patient_payments WHERE "tenantId" = :t ORDER BY "createdAt", amount',
    "appointments": 'SELECT "departmentId", "doctorId", "appointmentDate", "startTime",'
                    ' "endTime", "visitType", status, reason, notes, "scheduleId" IS NULL'
                    ' FROM appointments WHERE "tenantId" = :t ORDER BY "createdAt", id',
    "bookings": 'SELECT "bookingType", "sourceSnapshot", "totalCost", "scheduledTime",'
                ' "createdBy" FROM procedure_bookings WHERE "tenantId" = :t ORDER BY "createdAt"',
    "consumables": 'SELECT code, "stockQty", status::text, "lastRestocked" IS NULL'
                   ' FROM procedure_consumables WHERE "tenantId" = :t ORDER BY code',
    "stock": 'SELECT code, type::text, quantity, "previousStock", "newStock", "unitPrice",'
             ' amount, "referenceType"::text, reason, notes FROM'
             ' procedure_consumable_stock_transactions WHERE "tenantId" = :t ORDER BY code',
    "equipment": 'SELECT code, status::text FROM procedure_equipment_assets'
                 ' WHERE "tenantId" = :t ORDER BY code',
    "notices": 'SELECT u."firstName", n.title, n.message, n.type::text, n."entityType",'
               ' n."actionLabel", n."actionUrl" FROM notifications n JOIN user_profiles u'
               ' ON u."userId" = n."userId" WHERE n."tenantId" = :t AND n."deletedAt" IS NULL'
               ' ORDER BY n."entityType", n.title, u."firstName", n.message',
    "journal": 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
               ' WHERE "tenantId" = :t ORDER BY "createdAt", id',
}


def dump(engine, call, tenant, names=tuple(DUMPS), label=""):
    for name in names:
        sql = DUMPS[name]
        with engine.connect() as c:
            rows = c.execute(text(sql), {"t": tenant}).all()
        for index, row in enumerate(rows):
            values = [v if isinstance(v, (str, dict, list, int, float, type(None))) else str(v)
                      for v in row]
            call.log.append((f"{label}{name} row {index}", 0, call._clean(values)))
        call.log.append((f"{label}{name} size", 0, len(rows)))


def run(client, engine):
    clinic, ids = seed(engine)
    other, foreign = seed(engine)
    nothing = str(uuid.uuid4())
    names = {v: f"<{k}>" for k, v in ids.items()}
    names.update({v: f"<foreign-{k}>" for k, v in foreign.items()})
    names.update({clinic["branch"]: "<main>", clinic["tenant"]: "<tenant>", nothing: "<nothing>",
                  clinic["users"]["director"]: "<director>", str(DAY): "<day>",
                  str(date.today()): "<today>", other["branch"]: "<foreign-main>"})
    for key in ("patient", "patient2"):
        with engine.connect() as c:
            number = c.execute(text('SELECT "patientNumber" FROM patients WHERE id = :i'),
                               {"i": ids[key]}).scalar_one()
        names[number] = f"<{key}-number>"
    call = Rec(client, "/api/v1/procedures", clinic, names=names)
    theirs = scenario.headers(other, "director")
    branch = clinic["branch"]

    def made(step, path, body):
        data = call(step, "POST", path, json=body).get("data") or {}
        return data.get("id") or nothing

    call("list empty", "GET", "/scheduled")
    call("log empty", "GET", "/scheduled/log")

    case = {"patientId": ids["patient"], "procedureId": ids["peel"],
            "doctorId": ids["therapist"], "branchId": branch, "roomId": ids["room"],
            "scheduledDate": str(DAY), "scheduledTime": " 09:00 "}
    for label, body in {
        "empty": {},
        "types": {"patientId": 1, "procedureId": "x", "doctorId": None, "branchId": [],
                  "roomLabel": 2, "roomId": "y", "scheduledDate": "soon", "scheduledTime": 9,
                  "status": "Done", "consentStatus": 3, "anesthesiaType": "x",
                  "anesthesiologist": "a" * 256, "specialInstructions": 1,
                  "plannedEquipment": "e", "plannedConsumables": {}, "zz": 1},
        "lines": {**case, "plannedEquipment": [{"equipmentId": "1", "quantity": 0.5}, 3],
                  "plannedConsumables": [{"name": 1, "category": "c", "quantity": -1,
                                          "unit": "u", "unitCost": "1", "x": 1}]},
        "past": {**case, "scheduledDate": "2026-01-05"},
        "patient": {**case, "patientId": foreign["patient"]},
        "doctor": {**case, "doctorId": foreign["doctor"]},
        "branch": {**case, "branchId": other["branch"]},
        "procedure": {**case, "procedureId": foreign["peel"]},
        "room": {**case, "roomId": foreign["room"]},
        "room shut": {**case, "roomId": ids["closed"]},
        "room far": {**case, "roomId": ids["room3"]},
        "too much": {**case, "plannedConsumables": [
            {"consumableId": ids["gauze"], "name": "Gauze", "category": "Consumable",
             "quantity": 11, "unit": "pcs", "unitCost": 1}]},
        "out of stock": {**case, "plannedConsumables": [
            {"consumableId": ids["empty"], "name": "Empty", "category": "Consumable",
             "quantity": 1, "unit": "pcs", "unitCost": 1}]},
        "gone": {**case, "plannedConsumables": [
            {"consumableId": foreign["gauze"], "name": "Theirs", "category": "Consumable",
             "quantity": 1, "unit": "pcs", "unitCost": 1}]},
        "broken kit": {**case, "plannedEquipment": [
            {"equipmentId": ids["broken"], "label": "B", "quantity": 1}]},
        "missing kit": {**case, "plannedEquipment": [
            {"equipmentId": foreign["laser"], "label": "B", "quantity": 1}]},
    }.items():
        call(f"create validation {label}", "POST", "/scheduled", json=body)

    first = made("create", "/scheduled", case)
    names[first] = "<first>"
    call("create same room", "POST", "/scheduled",
         json={**case, "patientId": ids["patient2"], "plannedEquipment": []})
    call("create same kit", "POST", "/scheduled",
         json={**case, "roomId": ids["room2"], "doctorId": ids["doctor"]})
    second = made("create custom", "/scheduled", {
        "patientId": ids["patient2"], "procedureId": ids["graft"], "doctorId": ids["doctor"],
        "branchId": branch, "roomLabel": " Corner ", "scheduledDate": str(DAY),
        "scheduledTime": "11:00", "status": "Pre-Op", "consentStatus": "Signed",
        "anesthesiaType": "General", "anesthesiologist": " Dr A ",
        "specialInstructions": " fast ", "plannedEquipment": [
            {"equipmentId": ids["lamp"], "label": " Lamp ", "quantity": 2, "notes": " n "},
            {"label": "  ", "quantity": 1}],
        "plannedConsumables": [{"consumableId": ids["probe"], "name": " Probe ",
                                "category": "Instrument", "quantity": 1.5, "unit": "pcs",
                                "unitCost": 3.333}]})
    loose = made("create loose", "/scheduled", {
        "patientId": ids["patient"], "procedureId": ids["plain"], "doctorId": ids["consultant"],
        "branchId": branch, "scheduledDate": str(DAY), "scheduledTime": "15:00"})

    for label, query in {
        "all": "", "page": "?limit=2&page=2&sortBy=scheduledTime:ASC",
        "by procedure": "?sortBy=procedure.name:ASC", "by patient": "?sortBy=patient.fullName:DESC&sortBy=createdAt:ASC",
        "search": "?search=peel", "search doctor": "?search=dev&sortBy=createdAt:ASC",
        "status": "?filter.status=$in:Pre-Op,Engaged",
        "doctor": f"?filter.doctorId={ids['therapist']}",
        "date": f"?filter.scheduledDate=$btw:{DAY},{DAY}&filter.procedureId={ids['peel']}",
        "department": f"?filter.procedure.departmentId={ids['department']}&sortBy=createdAt:ASC",
    }.items():
        call(f"list {label}", "GET", f"/scheduled{query}")
    call("get", "GET", f"/scheduled/{first}")
    call("get bad", "GET", "/scheduled/abc")
    call("get missing", "GET", f"/scheduled/{nothing}")
    call("get foreign", "GET", f"/scheduled/{first}", who=theirs)

    # ── PUT ─────────────────────────────────────────────────────────────────
    call("update same", "PUT", f"/scheduled/{first}", json=case)
    call("update people", "PUT", f"/scheduled/{first}", json={
        **case, "patientId": ids["patient2"], "doctorId": ids["doctor"],
        "procedureId": ids["graft"], "roomId": ids["room2"], "specialInstructions": "new",
        "anesthesiologist": "Dr B", "consentStatus": "Waived", "additionalServices": [
            {"name": " Mask ", "quantity": "2", "unitPrice": "99.5"},
            {"procedureCatalogId": ids["plain"]}]})
    call("after update", "GET", f"/scheduled/{first}")
    call("update services cleared", "PUT", f"/scheduled/{first}",
         json={**case, "additionalServices": [{"name": "Therapist fee", "unitPrice": 250}]})
    call("update labelled", "PUT", f"/scheduled/{second}", json={
        "patientId": ids["patient2"], "procedureId": ids["graft"], "doctorId": ids["doctor"],
        "branchId": branch, "roomId": ids["room2"], "scheduledDate": str(DAY),
        "scheduledTime": "11:00", "plannedConsumables": []})
    call("update move", "PUT", f"/scheduled/{loose}", json={
        "patientId": ids["patient"], "procedureId": ids["plain"], "doctorId": ids["consultant"],
        "branchId": branch, "scheduledDate": str(DAY), "scheduledTime": "16:00",
        "plannedEquipment": [], "status": "Scheduled"})
    for label, body in {
        "empty": {},
        "services": {**case, "additionalServices": [
            {"procedureCatalogId": "x", "name": "n" * 201, "quantity": 0, "unitPrice": 1.234}]},
        "many": {**case, "additionalServices": [{"name": "a"}] * 51},
        "nameless": {**case, "additionalServices": [{"quantity": 1}]},
        "unknown service": {**case, "additionalServices": [{"procedureCatalogId": nothing}]},
        "inactive service": {**case, "additionalServices": [{"procedureCatalogId": ids["off"]}]},
        "past": {**case, "scheduledDate": "2026-01-05"},
        "off hours": {**case, "scheduledTime": "07:00"},
        "break": {**case, "scheduledTime": "13:00"},
    }.items():
        call(f"update validation {label}", "PUT", f"/scheduled/{first}", json=body)
    call("update bad both", "PUT", "/scheduled/abc", json={})
    call("update missing", "PUT", f"/scheduled/{nothing}", json=case)
    call("update foreign", "PUT", f"/scheduled/{first}", who=theirs, json=case)

    # ── Reschedule ──────────────────────────────────────────────────────────
    move = {"scheduledDate": str(DAY), "scheduledTime": "09:00"}
    for label, body in {
        "empty": {}, "types": {"scheduledDate": 1, "scheduledTime": "x" * 11, "roomId": "a",
                               "roomLabel": 2, "zz": 1},
        "past": {**move, "scheduledDate": "2026-01-05"},
        "off hours": {**move, "scheduledTime": "08:00"},
        "busy": {**move, "scheduledTime": "11:00"},
        "shut": {**move, "roomId": ids["closed"]},
        "label null": {**move, "roomLabel": None},
    }.items():
        call(f"move validation {label}", "PATCH", f"/scheduled/{first}/reschedule", json=body)
    call("move time", "PATCH", f"/scheduled/{first}/reschedule",
         json={**move, "scheduledTime": "10:00"})
    call("move room", "PATCH", f"/scheduled/{first}/reschedule",
         json={**move, "scheduledTime": "10:00", "roomId": ids["room2"]})
    call("move taken", "PATCH", f"/scheduled/{second}/reschedule",
         json={"scheduledDate": str(DAY), "scheduledTime": "10:00", "roomId": ids["room2"]})
    call("move far room", "PATCH", f"/scheduled/{second}/reschedule",
         json={"scheduledDate": str(DAY), "scheduledTime": "11:00", "roomId": ids["room3"]})
    call("move no room", "PATCH", f"/scheduled/{second}/reschedule",
         json={"scheduledDate": str(DAY), "scheduledTime": "11:00", "roomId": None,
               "roomLabel": " Hall "})
    call("move label", "PATCH", f"/scheduled/{second}/reschedule",
         json={"scheduledDate": str(DAY), "scheduledTime": "11:00", "roomLabel": "  "})
    call("move foreign", "PATCH", f"/scheduled/{first}/reschedule", who=theirs, json=move)

    # ── Equipment ───────────────────────────────────────────────────────────
    def kit(step, target, *equipment):
        call(step, "PATCH", f"/scheduled/{target}/equipment",
             json={"equipmentIds": list(equipment)})

    kit("kit assign", first, ids["laser4"], ids["lamp4"])
    kit("kit reassign", first, ids["laser4"])
    kit("kit broken", first, ids["broken4"])
    kit("kit unknown", first, str(uuid.uuid4()))
    kit("kit time ordered", first, ids["laser"])
    for label, body in {"empty": {}, "type": {"equipmentIds": "x"},
                        "version": {"equipmentIds": ["11111111-1111-1111-1111-111111111111"]}
                        }.items():
        call(f"kit validation {label}", "PATCH", f"/scheduled/{first}/equipment", json=body)

    # ── Usage ───────────────────────────────────────────────────────────────
    def line(key, name, actual, status="Used", **more):
        return {"consumableId": ids[key], "name": name, "category": "Consumable",
                "plannedQty": 2, "actualQty": actual, "unit": "pcs", "unitCost": 10,
                "status": status, **more}

    def usage(step, target, body):
        call(step, "PATCH", f"/scheduled/{target}/usage", json=body)

    for label, body in {
        "empty": {},
        "types": {"actualConsumables": [{"status": "x"}], "actualDurationMinutes": -1,
                  "procedureNotes": 1, "complications": 2, "outcome": "o" * 121,
                  "postOpNotes": 3},
        "below zero": {"actualConsumables": [line("gauze", "Gauze", 11)]},
        "gone": {"actualConsumables": [{**line("gauze", "Ghost", 1),
                                        "consumableId": foreign["gauze"]}]},
    }.items():
        usage(f"usage validation {label}", first, body)
    usage("usage", first, {"actualConsumables": [
        line("gauze", "Gauze", 8, notes=" wet "), line("probe", "Probe", 1),
        {**line("gauze", "Loose", 1), "consumableId": None}],
        "actualDurationMinutes": 40, "procedureNotes": " ok ", "outcome": "Good"})
    usage("usage less", first, {"actualConsumables": [
        line("gauze", "Gauze", 3), line("probe", "Probe", 2, "Wasted")]})
    usage("usage second", second, {"actualConsumables": []})

    # ── Status ──────────────────────────────────────────────────────────────
    def status(step, target, value, **more):
        call(step, "PATCH", f"/scheduled/{target}/status", json={"status": value, **more})

    status("status bad", first, "Done", consentStatus="x")
    status("status skip", first, "Checked Out")
    status("status unsigned", loose, "Engaged")
    status("status pre-op", first, "Pre-Op")
    status("status consent only", first, "Pre-Op", consentStatus="Signed")
    status("status engaged", first, "Engaged")
    call("list engaged", "GET", "/scheduled?filter.status=Engaged")
    kit("kit engaged", first, ids["lamp4"])
    kit("kit engaged both", first, ids["lamp4"], ids["laser4"])
    status("status done", first, "Checked Out")
    status("status after done", first, "Cancelled")
    status("status cancel", second, "Cancelled")
    status("status no show", loose, "Not Available")
    call("status foreign", "PATCH", f"/scheduled/{first}/status", who=theirs,
         json={"status": "Cancelled"})
    call("move done", "PATCH", f"/scheduled/{first}/reschedule", json=move)
    call("services after done", "PUT", f"/scheduled/{first}",
         json={**case, "additionalServices": []})
    call("update done", "PUT", f"/scheduled/{first}", json={**case, "scheduledTime": "10:00"})

    # ── Bookings ────────────────────────────────────────────────────────────
    booking = {"patientId": ids["patient"], "doctorId": ids["doctor"], "branchId": branch,
               "appointmentDate": str(DAY), "startTime": "14:00", "bookingType": "catalog",
               "procedureId": ids["peel"]}
    for label, body in {
        "empty": {},
        "types": {**booking, "bookingType": "x", "consentStatus": "x", "paymentState": "x",
                  "paymentMethod": "m" * 81, "startTime": 5, "appointmentDate": "x"},
        "both": {**booking, "packageId": ids["pack"]},
        "neither": {**booking, "bookingType": "package"},
        "patient": {**booking, "patientId": foreign["patient"]},
        "doctor": {**booking, "doctorId": foreign["doctor"]},
        "away": {**booking, "doctorId": ids["away"]},
        "branch": {**booking, "branchId": other["branch"]},
        "room": {**booking, "roomId": ids["room3"]},
        "inactive": {**booking, "procedureId": ids["off"]},
        "package": {**{k: v for k, v in booking.items() if k != "procedureId"},
                    "bookingType": "package", "packageId": foreign["pack"]},
        "off day": {**booking, "appointmentDate": str(DAY + timedelta(days=1))},
        "off hours": {**booking, "startTime": "08:00"},
        "boundary": {**booking, "startTime": "14:10"},
        "break": {**booking, "startTime": "13:30"},
        "past": {**booking, "appointmentDate": "2026-01-05"},
    }.items():
        call(f"booking validation {label}", "POST", "/bookings", json=body)
    booked = made("booking", "/bookings", {**booking, "roomId": ids["room"],
                                            "specialInstructions": " calm "})
    call("booking full", "POST", "/bookings", json={**booking, "patientId": ids["patient2"]})
    pack = {k: v for k, v in booking.items() if k != "procedureId"}
    made("booking package", "/bookings", {
        **pack, "bookingType": "package", "packageId": ids["pack"], "startTime": "09:00",
        "doctorId": ids["therapist"], "paymentState": "paid", "paymentMethod": " UPI ",
        "roomLabel": " Bay ", "consentStatus": "Signed", "anesthesiaType": "None"})
    made("booking surgery", "/bookings", {
        **booking, "procedureId": ids["graft"], "startTime": "18:00", "paymentState": "paid"})
    call("booking get", "GET", f"/bookings/{booked}")
    call("booking get bad", "GET", "/bookings/abc")
    call("booking get missing", "GET", f"/bookings/{nothing}")
    call("booking get foreign", "GET", f"/bookings/{booked}", who=theirs)

    call("list booked", "GET", f"/scheduled?filter.procedureBookingId={booked}")
    sitting = (call.log[-1][2]["data"] or [{}])[0].get("id", "")
    real = next((v for k, v in call.ids.items() if f"<{k}>" == sitting), nothing)
    call("booked update", "PUT", f"/scheduled/{real}", json={
        **case, "doctorId": ids["doctor"], "scheduledTime": "14:00"})
    call("booked usage", "PATCH", f"/scheduled/{real}/usage",
         json={"actualConsumables": [line("gauze", "Gauze", 1)]})

    # ── A visit's bill and a package ────────────────────────────────────────
    seed_visit(engine, clinic, ids)
    for key in ("visit", "grouped", "packaged"):
        call.names[ids[key]] = f"<{key}>"
    for key in ("grouped", "packaged"):
        call(f"{key} get", "GET", f"/scheduled/{ids[key]}")
    call("visit list", "GET", f"/scheduled?filter.doctorId={ids['doctor']}"
         "&sortBy=createdAt:ASC")
    call("both list", "GET", "/scheduled?sortBy=scheduledTime:ASC&sortBy=createdAt:ASC&limit=50")

    def quantity(step, target, extras):
        call(step, "PUT", f"/scheduled/{target}", json={
            "patientId": ids["patient2"], "procedureId": ids["peel"], "doctorId": ids["doctor"],
            "branchId": branch, "scheduledDate": str(DAY), "scheduledTime": "16:00",
            "additionalServices": extras})

    quantity("grouped edit", ids["grouped"], [{"name": "Kit", "quantity": 3, "unitPrice": 30}])
    quantity("grouped unchanged", ids["grouped"],
             [{"name": "Kit", "quantity": 3, "unitPrice": 30}])
    dump(engine, call, clinic["tenant"], ("invoices", "items"), "visit ")
    status("grouped cancel", ids["grouped"], "Cancelled")
    call("packaged move", "PATCH", f"/scheduled/{ids['packaged']}/reschedule",
         json={"scheduledDate": str(DAY), "scheduledTime": "14:00"})
    usage("packaged usage", ids["packaged"], {"actualConsumables": [line("gauze", "Gauze", 1)]})
    status("packaged pre-op", ids["packaged"], "Pre-Op")

    # ── Log ─────────────────────────────────────────────────────────────────
    for label, query in {
        "all": "?sortBy=createdAt:ASC", "search patient": "?search=%25_&sortBy=createdAt:ASC",
        "search staff": "?search=tara iyer", "search branch": "?search=main&limit=1",
        "search nothing": "?search=zzz", "status": "?filter.status=Cancelled",
    }.items():
        call(f"log {label}", "GET", f"/scheduled/log{query}")
    for label, value in (("north", ids["north"]), ("main", branch)):
        call(f"log at {label}", "GET", "/scheduled/log?sortBy=createdAt:ASC",
             who={**scenario.headers(clinic, "director"), "x-active-branch-id": value})

    for step, method, path in (
        ("list", "GET", "/scheduled"), ("log", "GET", "/scheduled/log"),
        ("get", "GET", "/scheduled/abc"), ("create", "POST", "/scheduled"),
        ("update", "PUT", "/scheduled/abc"), ("move", "PATCH", "/scheduled/abc/reschedule"),
        ("status", "PATCH", "/scheduled/abc/status"),
        ("kit", "PATCH", "/scheduled/abc/equipment"), ("usage", "PATCH", "/scheduled/abc/usage"),
        ("book", "POST", "/bookings"), ("booking", "GET", "/bookings/abc"),
    ):
        call(f"needs permission {step}", method, path, who="nobody")

    dump(engine, call, clinic["tenant"])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_workflow(results):
    for step in ("list all", "list search", "log all", "get", "update same", "move time",
                 "kit assign", "kit engaged", "usage", "status done", "booking get", "booked update"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("create", "create custom", "create loose", "booking", "booking package",
                 "booking surgery"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("grouped get", "packaged get", "grouped edit", "grouped cancel",
                 "packaged move", "packaged usage"):
        assert results[step][0] == 200, (step, results[step])
    assert results["get foreign"][0] == 404
    assert results["needs permission list"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
