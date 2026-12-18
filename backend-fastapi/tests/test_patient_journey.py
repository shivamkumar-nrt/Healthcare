"""Patient journey, alone and against NestJS. Setup: see test_tax_rates.py.

No AI key is set on either server, so the history generator never leaves the machine.
"""

import json
import os
import re
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.patients.service import patients_intake_service as intake
from tests import scenario
from tests.harness import differences, director_clinic
from tests.test_patients import history
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = {
    "patient.registration": ("search", "create"),
    "finance.billing": ("invoice",),
    "opd.consultation": ("emr",),
    "call_center": ("create", "update"),
    "patient.advised-plan": ("read", "create", "update", "delete", "convert"),
}
PLAN = ("patient.registration.search", "patient.registration.create", "finance.billing.invoice",
        "opd.consultation.emr", "call_center.read", "clinical.procedures.read",
        "clinical.procedures.update")
ACKS = ["one", "two", "three", "four"]
UUIDS = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
STAMP = re.compile(r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|\+00:00)?")


def grant(c, role, actions_by_feature):
    for feature, actions in actions_by_feature.items():
        for action in actions:
            slug = f"tenant:{feature}:{action}"
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                   {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'
                           " ON CONFLICT DO NOTHING"), {"r": role, "p": str(permission)})


def clinic_with_grants(engine):
    """A Director, and a doctor who holds the same rights without the role."""
    feature = "patient.registration"
    clinic = director_clinic(engine, feature, GRANTS[feature], PLAN)
    with engine.begin() as c:
        users = clinic["users"]
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                         {"u": users["director"]}).scalar_one()
        grant(c, role, GRANTS)
        doctors = scenario._one(
            c, "INSERT INTO roles (name, \"tenantId\") VALUES ('Doctors', :t)", t=clinic["tenant"])
        grant(c, doctors, GRANTS)
        users["doctor"] = scenario._one(
            c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
               " VALUES (:e, 'unused', 'TENANT', :t, :r)",
            e=f"doc-{uuid.uuid4().hex}@example.test", t=clinic["tenant"], r=doctors)
        for key, first, last in (("director", "Dee", "Rector"), ("doctor", "Asha", "Rao")):
            c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
                           " VALUES (:u, :f, :l)"), {"u": users[key], "f": first, "l": last})
    return clinic


class Calls:
    """Calls one server, replacing what two runs cannot share."""

    def __init__(self, client, clinic):
        self.client, self.clinic, self.log = client, clinic, []
        self.ids, self.names = {}, {}

    def clean(self, value):
        if isinstance(value, dict):
            # Patient numbers are one sequence across every clinic.
            cleaned = {k: "<number>" if k in ("patientNumber", "uhid") else self.clean(value[k])
                       for k in sorted(value)}
            # A record dated now carries the minute of its own run.
            if cleaned.get("date") == f"{datetime.now():%Y-%m-%d}" and cleaned.get("time"):
                cleaned["time"] = "<now>"
            return cleaned
        if isinstance(value, list):
            return [self.clean(v) for v in value]
        if not isinstance(value, str):
            return value
        for real, alias in self.names.items():
            value = value.replace(real, alias)
        value = STAMP.sub(self._stamp, value)
        value = re.sub(r"INV-\d{8}-\d+", "INV-<n>", value)
        return UUIDS.sub(lambda m: self.ids.setdefault(m[0], f"<id{len(self.ids)}>"), value)

    def _stamp(self, match):
        """Only moments close to now differ between runs; fixed ones are compared."""
        stamp = datetime.fromisoformat(match[0])
        # A zoneless stamp may hold UTC or local time, depending on who wrote it.
        readings = [stamp] if stamp.tzinfo else [stamp.replace(tzinfo=UTC), stamp.astimezone()]
        near = any(abs(datetime.now(UTC) - r) < timedelta(hours=1) for r in readings)
        return "<now>" if near else match[0]

    def __call__(self, step, method, path, who="director", **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, "/api/v1/patients" + path, headers=headers, **kwargs)
        body = response.json()
        if method == "GET" and path.endswith("/advised-plans") and body["data"]:
            # Plans of one day and version have no defined order between them.
            body["data"].sort(key=lambda p: (p["estimateNo"], p["version"]))
        records = isinstance(body["data"], dict) and body["data"].get("records")
        if records:
            keys = [(r["date"], r["time"] or "00:00") for r in records]
            body["data"]["newestFirst"] = keys == sorted(keys, reverse=True)
            # Records of one minute have no defined order, and today's were written
            # during the run, so whether two share a minute differs between runs.
            today = f"{datetime.now():%Y-%m-%d}"
            records.sort(key=lambda r: (
                r["date"], "" if r["date"] == today else r["time"] or "00:00", r["category"],
                r["statusMarker"] or ""), reverse=True)
        self.log.append((step, response.status_code, self.clean(body)))
        return body


def seed_patient(engine, call, clinic, tag):
    """A patient with something of every kind the page reads."""
    number = "97" + str(int(tag, 16))[-8:].zfill(8)
    call.names.update({number: "<phone>", tag: "<tag>", clinic["branch"]: "<branch>"})

    def register(name, **more):
        body = {"fullName": name, "phone": number, **more}
        data = call(f"register {name}", "POST", "", json=body)["data"]
        call.names[data["patientNumber"]] = f"<{name}>"
        return data["id"]

    pid = register("Jo March", dateOfBirth="1990-05-17", gender="Female",
                   allergies=["Sulfa ", "dust"], medicalHistory=["Asthma", "Asthma ", "PCOS"],
                   currentMedications=["Isotretinoin 20mg", "Cetirizine", "Methotrexate"])
    empty = register("Meg March", registerAsFamilyMember=True, familyRelation="Sibling")
    return pid, empty


def seed_records(engine, call, clinic, pid):
    seeded = history(engine, clinic, pid)
    call.names.update(seeded["names"])
    t = clinic["tenant"]
    notes = ("Note\n\n[START_CONSULTATION_SYMPTOMS]\nItching\nFollow-up: walk in\n"
             "[START_CONSULTATION_ALLERGIES]\nsulfa\nNickel\n[START_CONSULTATION_EXAMINATION]\nx")
    with engine.begin() as c:
        one = lambda sql, **v: scenario._one(c, sql, t=t, p=pid, **v)
        run = lambda sql, **v: c.execute(text(sql), {"t": t, "p": pid, **v})
        run('UPDATE appointment_prescriptions SET "additionalNotes" = :n, diagnosis ='
            " ARRAY['Acne','Rosacea'], \"followUpDate\" = '2025-04-01', advice = 'Sunscreen'"
            ' WHERE "patientId" = :p', n=notes)
        run("UPDATE appointment_prescriptions SET \"prescribedAt\" = '2025-03-02T18:45:00Z'"
            ' WHERE "patientId" = :p')
        visit = seeded["appointment"]
        run('INSERT INTO appointment_vitals ("tenantId", "appointmentId", "patientId", bp, pulse,'
            ' temp, spo2, weight, height, "respiratoryRate", "painScore", "createdAt")'
            " VALUES (:t, :a, :p, '130/90', 80, 99, 98, 72.35, 170, 18, 0, '2024-01-05 04:00')",
            a=run('SELECT id FROM appointments WHERE "tenantId" = :t AND "patientId" = :p AND'
                  " \"appointmentDate\" = '2024-01-05'").scalar_one())
        run('UPDATE lab_result_entries SET flag = \'High\', unit = \'g/dL\', "refRange" = \'12\''
            ' WHERE "orderItemId" IN (SELECT i.id FROM lab_order_items i JOIN lab_orders o'
            ' ON o.id = i."orderId" WHERE o."patientId" = :p)')
        run('UPDATE lab_orders SET "createdAt" = \'2025-03-02 09:15\' WHERE "patientId" = :p')
        run('INSERT INTO procedure_records ("tenantId", "patientId", "recordDate",'
            ' "procedureCategory", diagnosis, "createdAt") VALUES (:t, :p, \'2025-03-02\','
            " 'Laser', ARRAY['Acne'], '2025-03-02 05:00')")
        invoice = one(
            'INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
            ' "invoiceDate", "dueDate", total, "amountDue", status) VALUES (:t, :p, :n,'
            " '2025-02-01T06:00:00Z', '2025-02-02', 900, 400.50, 'partial')",
            n=f"A-{uuid.uuid4().hex[:8]}")
        run('INSERT INTO patient_invoice_items ("tenantId", "invoiceId", description, amount,'
            ' "serviceType") VALUES (:t, :i, \'Consult\', 900, \'consultation_fee\')', i=invoice)
        for amount, paid, status in ((100, "2025-02-01T07:00:00Z", "success"),
                                     (200, "2025-02-03T07:00:00Z", "failed"),
                                     (99.5, "2025-02-04T07:00:00Z", "success"),
                                     (100, "2025-02-05T07:00:00Z", "success")):
            run('INSERT INTO patient_payments ("tenantId", "invoiceId", amount, method, status,'
                ' "paidAt", notes) VALUES (:t, :i, :a, \'UPI\', :s, :at, \'  \')',
                i=invoice, a=amount, s=status, at=paid)
        number = f"A-{uuid.uuid4().hex[:8]}"
        mirror = one(
            'INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
            ' "invoiceDate", total, "amountDue", status, notes) VALUES (:t, :p, :n,'
            " '2025-01-01T06:00:00Z', 50, 50, 'pending', 'x [source:pharmacy_pos:1]')", n=number)
        call.names[number] = "<mirror>"
        for label in (invoice, mirror):
            found = c.execute(text('SELECT "invoiceNumber" FROM patient_invoices WHERE id = :i'),
                              {"i": label}).scalar()
            call.names[found] = "<mirror>" if label == mirror else "<invoice2>"
        code = f"S{uuid.uuid4().hex[:8]}"
        call.names[code] = "<sale>"
        run('INSERT INTO pharmacy_pos_sales ("tenantId", "patientId", code, "customerType",'
            ' "customerName", "paymentMethod", "createdBy", "paidAmount", "dueAmount",'
            ' "createdAt") VALUES (:t, :p, :c, \'patient\', \'Jo\', \'Cash\', :u, 30, 12.25,'
            " '2025-03-03 10:00')", c=code, u=clinic["users"]["director"])
        building = one('INSERT INTO hospital_buildings ("tenantId", "branchId", name) VALUES'
                       " (:t, :b, 'A')", b=clinic["branch"])
        floor = one('INSERT INTO hospital_floors ("tenantId", "buildingId", name, "floorNumber")'
                    " VALUES (:t, :b, 'First', 1)", b=building)
        room = one("INSERT INTO procedure_rooms (\"tenantId\", name, code, type, floor, building,"
                   " \"floorId\") VALUES (:t, 'R', :c, 'ward', '1', 'A', :f)",
                   c=uuid.uuid4().hex[:8], f=floor)
        bed = one('INSERT INTO hospital_beds ("tenantId", "roomId", "branchId", "bedNumber")'
                  " VALUES (:t, :r, :b, '1')", r=room, b=clinic["branch"])
        admission = one(
            'INSERT INTO ipd_admissions ("tenantId", "branchId", "patientId", "doctorId", "bedId",'
            ' "admissionType", "admittedOn", "provisionalDiagnosis", "paymentMode",'
            ' "emergencyContact", "emergencyPhone", "createdByUserId", "admissionNumber") VALUES'
            " (:t, :b, :p, :u, :bed, 'Planned', now(), 'x', 'Cash', 'x', '1', :u, :n)",
            b=clinic["branch"], u=clinic["users"]["director"], bed=bed, n=uuid.uuid4().hex[:8])
        for at, systolic, weight in (("2025-08-01 09:00", 118, 71.1), ("2023-01-01 09:00", None, None)):
            run('INSERT INTO ipd_vital_records ("tenantId", "branchId", "admissionId", "patientId",'
                ' "recordedByUserId", "recordedAt", systolic, diastolic, pulse, temperature,'
                ' "weightKg") VALUES (:t, :b, :a, :p, :u, :at, :s, :d, 70, 99.1, :w)',
                b=clinic["branch"], a=admission, u=clinic["users"]["director"], at=at,
                s=systolic, d=systolic and 76, w=weight)
        for name, grade, at, status in (("Acne", 3, "2024-01-05", "ACTIVE"),
                                        ("Acne", 1.5, "2025-03-02", "ACTIVE"),
                                        ("Scar", None, "2025-01-01", "RESOLVED")):
            run('INSERT INTO patient_diagnosis_assessments ("tenantId", "patientId",'
                ' "appointmentId", "diagnosisName", grade, status, "assessedAt")'
                " VALUES (:t, :p, :a, :n, :g, :s, :at)", a=visit if at.startswith("2025-03")
                else None, n=name, g=grade, s=status, at=at)
        run('INSERT INTO patient_packages ("tenantId", "patientId", "packageName",'
            ' "sittingsPurchased", "sittingsCompleted", "gapDays", "lastSittingDate",'
            ' "purchaseDate", "expiryDate") VALUES (:t, :p, \'Glow\', 6, 2, 21, \'2025-02-20\','
            " '2025-01-01', '2026-01-01')")
        for kind, at, deleted in (("patient_clinic", "2025-09-09 20:00", None),
                                  ("patient_staff", "2025-09-01 10:00", None),
                                  ("patient_staff", "2026-01-01 10:00", "2026-01-02")):
            run('INSERT INTO live_chat_conversations (type, "tenantId", "patientId",'
                ' "lastMessageAt", "deletedAt") VALUES (:k, :t, :p, :at, :d)',
                k=kind, at=at, d=deleted)
    return seeded


def journey_steps(call, engine, clinic, other, pid, empty):
    foreign = scenario.headers(other, "director")
    nothing = str(uuid.uuid4())
    base = f"/{pid}/journey"

    call("empty journey", "GET", f"/{empty}/journey")
    call("empty billing", "GET", f"/{empty}/journey/billing")
    call("empty plans", "GET", f"/{empty}/journey/advised-plans")
    call("regenerate nothing", "POST", f"/{empty}/journey/history/regenerate")

    for label, suffix in (("journey", ""), ("billing", "/billing"),
                          ("templates", "/message-templates"), ("plans", "/advised-plans")):
        call(f"{label} bad id", "GET", f"/abc/journey{suffix}")
        call(f"{label} unknown", "GET", f"/{nothing}/journey{suffix}")
        call(f"{label} nobody", "GET", base + suffix, who="nobody")
    call("journey foreign", "GET", base, who=foreign)
    call("billing foreign", "GET", f"{base}/billing", who=foreign)
    call("plans foreign", "GET", f"{base}/advised-plans", who=foreign)
    for label, query in {"bad": "?section=x", "extra": "?x=1",
                         "twice": "?section=pharmacy&section=pharmacy"}.items():
        call(f"billing {label}", "GET", f"{base}/billing{query}")


def consent_steps(call, engine, clinic, other, pid):
    foreign = scenario.headers(other, "director")
    base = f"/{pid}/journey"
    nothing = str(uuid.uuid4())
    consent = {"whatsappConsent": False, "promotionalConsent": False,
               "preferredChannel": "CALL", "preferredLanguage": "hi"}
    for label, body in {
        "empty": {}, "types": {"whatsappConsent": "yes", "promotionalConsent": 1,
                               "preferredChannel": "PIGEON", "preferredLanguage": 5},
        "short": {**consent, "preferredLanguage": "h"},
        "blank": {**consent, "preferredLanguage": ""},
        "long": {**consent, "preferredLanguage": "h" * 11}, "extra": {**consent, "x": 1},
    }.items():
        call(f"consent {label}", "PATCH", f"{base}/consent", json=body)
    call("consent foreign", "PATCH", f"{base}/consent", json=consent, who=foreign)
    call("consent nobody", "PATCH", f"{base}/consent", json=consent, who="nobody")

    say = f"{base}/communications"
    note = {"channel": "CALL", "direction": "OUTBOUND", "title": "Reminder",
            "occurredAt": "2025-04-04T10:00:00Z"}
    for label, body in {
        "empty": {}, "bad": {"channel": "X", "direction": "Y", "purpose": "Z", "title": "",
                             "body": 1, "templateKey": "", "conversionTag": "t" * 61,
                             "conversionAppointmentId": "a", "callLogId": 2,
                             "occurredAt": "yesterday"},
        "long": {**note, "title": "t" * 201, "templateKey": "k" * 121},
    }.items():
        call(f"say {label}", "POST", say, json=body)
    call("say whatsapp refused", "POST", say, json={**note, "channel": "WHATSAPP"})
    call("say promo refused", "POST", say, json={**note, "purpose": "PROMOTIONAL"})
    call("say foreign", "POST", say, json=note, who=foreign)
    call("say unknown", "POST", f"/{nothing}/journey/communications", json=note)
    call("say nobody", "POST", say, json=note, who="nobody")
    call("say", "POST", say, json=note)
    call("templates limited", "GET", f"{base}/message-templates")
    call("consent", "PATCH", f"{base}/consent",
         json={**consent, "whatsappConsent": True, "promotionalConsent": True})
    call("templates all", "GET", f"{base}/message-templates")
    call("say promo", "POST", say, json={
        **note, "channel": "WHATSAPP", "purpose": "PROMOTIONAL", "body": "Offer",
        "templateKey": "promo", "conversionTag": "Booked", "conversionAppointmentId": nothing,
        "callLogId": nothing, "occurredAt": "2025-04-05"})
    flagged = call("say flagged", "POST", say, json={
        "channel": "SMS", "direction": "INBOUND", "title": "Msg",
        "body": "Severe PAIN and swelling, burning", "occurredAt": "2025-04-06T23:30:00+05:30"})
    call("say title flagged", "POST", say,
         json={"channel": "CALL", "direction": "INBOUND", "title": "Fever since monday"})
    call("say empty body", "POST", say, json={
        "channel": "EMAIL", "direction": "INBOUND", "title": "pus", "body": "",
        "occurredAt": "2025-04-07T08:00:00"})

    hops = f"{say}/{flagged['data']['id']}/escalations"
    for label, body in {"empty": {}, "bad": {"stage": "X", "note": 1, "occurredAt": "z", "y": 1}
                        }.items():
        call(f"escalate {label}", "POST", hops, json=body)
    step = {"stage": "DOCTOR", "note": "seen", "occurredAt": "2025-04-07T10:00:00Z"}
    call("escalate", "POST", hops, json=step)
    call("escalate again", "POST", hops, json={"stage": "OUTCOME"})
    call("escalate unknown", "POST", f"{say}/{nothing}/escalations", json=step)
    call("escalate bad ids", "POST", "/abc/journey/communications/x/escalations", json=step)
    call("escalate foreign", "POST", hops, json=step, who=foreign)
    call("escalate nobody", "POST", hops, json=step, who="nobody")

    grades = f"{base}/diagnoses"
    reading = {"diagnosisName": "Acne", "severityTier": "MILD", "assessedAt": "2025-05-05"}
    for label, body in {
        "empty": {}, "bad": {"diagnosisName": "", "diagnosisCode": "c" * 21,
                             "severityTier": "X", "grade": "3", "gradeScale": "", "status": "Y",
                             "appointmentId": "z", "notes": 1, "assessedAt": "2025-13-01"},
        "high": {**reading, "grade": 101}, "low": {**reading, "grade": -1},
        "impossible": {**reading, "assessedAt": "2025-02-30"},
    }.items():
        call(f"grade {label}", "POST", grades, json=body)
    call("grade foreign", "POST", grades, json=reading, who=foreign)
    call("grade nobody", "POST", grades, json=reading, who="nobody")
    call("grade", "POST", grades, json={
        **reading, "grade": 2.125, "gradeScale": "IGA", "diagnosisCode": "L70", "notes": "n"})
    call("grade plain", "POST", grades,
         json={"diagnosisName": "Melasma", "severityTier": "SEVERE", "status": "ACTIVE"})


def catalogue(engine, clinic):
    """Procedures, packages and taxes an advised plan can draw on."""
    t = clinic["tenant"]
    with engine.begin() as c:
        one = lambda sql, **v: scenario._one(c, sql, t=t, **v)
        made = {}
        for key, cost, percent, treatment, injectable in (
                ("laser", 1000, 18, "taxable", False), ("filler", 5000, 12, "taxable", True),
                ("peel", 333.33, 5, "exempt", False)):
            made[key] = one(
                'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
                ' "estimatedDurationMinutes", "baseCost", "gstPercent", "taxTreatment",'
                ' "isInjectable") VALUES (:t, :code, :n, \'Skin\', 30, :c, :g, :x, :i)',
                code=f"{key}-{uuid.uuid4().hex[:6]}", n=key, c=cost, g=percent, x=treatment,
                i=injectable)
        lines = json.dumps([{"procedureId": made["laser"], "count": 4, "baseCost": 1000,
                             "totalCost": 1180}])
        for key, active in (("package", True), ("retired", False)):
            made[key] = one(
                'INSERT INTO procedure_packages ("tenantId", code, name, "packagePrice",'
                ' "gstPercent", procedures, "isActive") VALUES (:t, :code, :n, 3500.50, 18,'
                " CAST(:l AS jsonb), :a)", code=f"{key}-{uuid.uuid4().hex[:6]}", n=key, l=lines,
                a=active)
        for key, rate, exempt, active in (("five", 5, False, True), ("free", 0, True, True),
                                          ("off", 12, False, False)):
            made[key] = one(
                'INSERT INTO tax_rates ("tenantId", name, "ratePercent", "isExempt", "isActive")'
                " VALUES (:t, :n, :r, :e, :a)", n=key, r=rate, e=exempt, a=active)
    with engine.connect() as c:
        codes = {r[0]: f"<code {r[1]}>" for r in c.execute(text(
            'SELECT code, name FROM procedure_packages WHERE "tenantId" = :t'), {"t": t})}
    return made, codes


def plan_steps(call, engine, clinic, other, pid, made):
    foreign = scenario.headers(other, "director")
    nothing = str(uuid.uuid4())
    base = f"/{pid}/journey/advised-plans"
    line = {"name": " Laser ", "sessions": 2, "rate": 1000, "procedureId": made["laser"]}
    single = {"name": " Plan A ", "planType": "SINGLE", "items": [line]}
    for label, body in {
        "empty": {}, "bad": {"name": "a", "planType": "X", "items": [], "packageValidity": 1,
                             "procedurePackageId": "x", "discountPercent": 101, "validTill": "x",
                             "screeningCautions": "x", "discountReason": "r" * 161,
                             "taxRateId": "x", "paymentPlan": 2,
                             "injectablesAcknowledgements": [1], "x": 1},
        "lines": {**single, "items": [{}, {"name": "a", "sessions": "x", "rate": -1,
                                           "procedureId": "z", "area": 1, "intervalWeeks": 0,
                                           "intervalDays": 731, "y": 1}]},
        "lines object": {**single, "items": {"name": "ok"}},
        "lines text": {**single, "items": ["x"]},
        "too many": {**single, "items": [line] * 41},
        "foreign procedure": {**single, "items": [{**line, "procedureId": nothing}]},
        "discount": {**single, "discountPercent": 11},
        "discount plan": {**single, "discountPercent": 26, "paymentPlan": "Full payment now"},
        "gate": {**single, "items": [{**line, "procedureId": made["filler"]}],
                 "injectablesAcknowledgements": ["a", " "]},
        "package foreign": {**single, "planType": "PACKAGE", "procedurePackageId": nothing},
        "package retired": {**single, "planType": "PACKAGE",
                            "procedurePackageId": made["retired"]},
        "tax unknown": {**single, "planType": "PACKAGE", "procedurePackageId": made["package"],
                        "taxRateId": nothing},
        "tax off": {**single, "planType": "PACKAGE", "procedurePackageId": made["package"],
                    "taxRateId": made["off"]},
    }.items():
        call(f"plan {label}", "POST", base, json=body)
    call("plan foreign", "POST", base, json=single, who=foreign)
    call("plan nobody", "POST", base, json=single, who="nobody")

    def made_plan(step, body, who="director"):
        data = call(step, "POST", base, json=body, who=who)["data"]
        return data and data["id"]

    plain = made_plan("plan single", {
        **single, "packageValidity": "6 months", "items": [
            {**line, "rate": "999.5", "sessions": "3", "intervalWeeks": 2, "area": " face "},
            {"name": "Peel", "sessions": 1, "rate": 333.33, "procedureId": made["peel"],
             "intervalDays": 10},
            {"name": "Free text", "sessions": 1, "rate": 0.1}],
        "discountPercent": 10, "screeningCautions": ["sun"], "validTill": "2099-01-01"},
        who="doctor")
    cheap = made_plan("plan override", {**single, "items": [{**line, "rate": 899}]},
                      who="doctor")
    special = made_plan("plan special", {
        **single, "discountPercent": 40, "discountReason": "Director-approved special",
        "paymentPlan": "Per session"})
    injected = made_plan("plan injectable", {
        **single, "items": [{**line, "procedureId": made["filler"], "rate": 5000}],
        "injectablesAcknowledgements": ACKS})
    packaged = made_plan("plan package", {
        "name": "Bundle", "planType": "PACKAGE", "procedurePackageId": made["package"],
        "taxRateId": made["five"], "packageValidity": " 3 months ", "discountPercent": 5,
        "items": [{**line, "sessions": 4}]})
    beyond = made_plan("plan beyond", {
        "name": "Bundle plus", "planType": "PACKAGE", "procedurePackageId": made["package"],
        "items": [{**line, "sessions": 5}]})
    expired = made_plan("plan expired", {
        **single, "validTill": "2020-01-01", "items": [{**line, "rate": 1}]})
    call("plan list", "GET", base)

    change = {**single, "changeReason": " price "}
    for label, body in {"empty": {}, "short": {**single, "changeReason": "x"}}.items():
        call(f"revise {label}", "PUT", f"{base}/{plain}", json=body)
    call("revise bad ids", "PUT", "/abc/journey/advised-plans/x", json=change)
    call("revise unknown", "PUT", f"{base}/{nothing}", json=change)
    call("revise foreign", "PUT", f"{base}/{plain}", json=change, who=foreign)
    call("revise nobody", "PUT", f"{base}/{plain}", json=change, who="nobody")
    call("revise not owner", "PUT", f"{base}/{special}", json=change, who="doctor")
    second = call("revise", "PUT", f"{base}/{plain}", json=change, who="doctor")["data"]["id"]
    call("revise superseded", "PUT", f"{base}/{plain}", json=change)
    third = call("revise package keeps price", "PUT", f"{base}/{packaged}", json={
        "name": "Bundle", "planType": "PACKAGE", "changeReason": "same price",
        "items": [{**line, "sessions": 4}]})["data"]["id"]
    call("revise package dropped", "PUT", f"{base}/{beyond}", json={
        "name": "Bundle", "planType": "PACKAGE", "procedurePackageId": None,
        "changeReason": "lines", "items": [line]})
    call("revise to pending", "PUT", f"{base}/{second}",
         json={**change, "items": [{**line, "rate": 1}]}, who="director")

    for label, body in {"empty": {}, "short": {"reason": "x"}, "extra": {"reason": "why", "a": 1}
                        }.items():
        call(f"withdraw {label}", "DELETE", f"{base}/{cheap}", json=body)
    call("withdraw not owner", "DELETE", f"{base}/{special}", json={"reason": "why"},
         who="doctor")
    call("withdraw foreign", "DELETE", f"{base}/{cheap}", json={"reason": "why"}, who=foreign)
    call("withdraw nobody", "DELETE", f"{base}/{cheap}", json={"reason": "why"}, who="nobody")
    call("withdraw", "DELETE", f"{base}/{cheap}", json={"reason": " no thanks "}, who="doctor")
    call("withdraw again", "DELETE", f"{base}/{cheap}", json={"reason": "again"})

    pay = {"amountNow": 0, "paymentMode": "UPI"}
    call("convert pending", "POST", f"{base}/{special}/convert", json=pay)
    call("approve not director", "POST", f"{base}/{special}/approve", who="doctor")
    call("approve bad ids", "POST", "/abc/journey/advised-plans/x/approve")
    call("approve unknown", "POST", f"{base}/{nothing}/approve")
    call("approve foreign", "POST", f"{base}/{special}/approve", who=foreign)
    call("approve nobody", "POST", f"{base}/{special}/approve", who="nobody")
    call("approve", "POST", f"{base}/{special}/approve")
    call("approve again", "POST", f"{base}/{special}/approve")
    call("approve expired", "POST", f"{base}/{expired}/approve")

    for label, body in {"empty": {}, "bad": {"amountNow": "x", "paymentMode": "Gold",
                                             "paymentPlan": "p" * 121, "z": 1},
                        "negative": {**pay, "amountNow": -1},
                        "too much": {**pay, "amountNow": 10 ** 7}}.items():
        call(f"convert {label}", "POST", f"{base}/{special}/convert", json=body)
    call("convert bad ids", "POST", "/abc/journey/advised-plans/x/convert", json=pay)
    call("convert foreign", "POST", f"{base}/{special}/convert", json=pay, who=foreign)
    call("convert nobody", "POST", f"{base}/{special}/convert", json=pay, who="nobody")
    call("convert withdrawn", "POST", f"{base}/{cheap}/convert", json=pay)
    call("convert unpaid", "POST", f"{base}/{special}/convert", json=pay)
    call("convert again", "POST", f"{base}/{special}/convert", json=pay)
    call("revise billed", "PUT", f"{base}/{special}", json=change)
    call("convert package", "POST", f"{base}/{third}/convert",
         json={"amountNow": "1000.50", "paymentMode": "Cash", "paymentPlan": " half "})
    call("convert injectable", "POST", f"{base}/{injected}/convert",
         json={"amountNow": 11200, "paymentMode": "Card"})
    call("plan list after", "GET", base)


def after_steps(call, engine, clinic, other, pid):
    base = f"/{pid}/journey"
    foreign = scenario.headers(other, "director")
    call("journey", "GET", base)
    call("journey as doctor", "GET", base, who="doctor")
    call("billing", "GET", f"{base}/billing")
    for section in ("consultations", "proceduresAndPackages", "pharmacy"):
        call(f"billing {section}", "GET", f"{base}/billing?section={section}")

    again = f"{base}/history/regenerate"
    call("regenerate unconfigured", "POST", again)
    call("regenerate bad id", "POST", "/abc/journey/history/regenerate")
    call("regenerate foreign", "POST", again, who=foreign)
    call("regenerate nobody", "POST", again, who="nobody")
    points = json.dumps([{"id": "p1", "monthTag": "Mar 2025", "text": "t",
                          "sourceType": "CONSULT", "sourceRecordId": None}])
    with engine.begin() as c:
        c.execute(text(
            'INSERT INTO patient_journey_summaries ("tenantId", "patientId", points, provider,'
            ' model, "sourceRecordCount", "generatedAt") VALUES (:t, :p, CAST(:j AS jsonb),'
            " 'gemini', 'm', 3, '2025-05-01 12:00')"),
            {"t": clinic["tenant"], "p": pid, "j": points})
        c.execute(text('UPDATE ai_reporting_settings SET "featureToggles" ='
                       ' CAST(\'{"patient_journey": false}\' AS jsonb) WHERE "tenantId" = :t'),
                  {"t": clinic["tenant"]})
    call("regenerate switched off", "POST", again)
    call("journey with history", "GET", base)


def journal(engine, call, clinic):
    queries = {
        "activity": 'SELECT action::text, "entityType" FROM activity_logs WHERE "tenantId" = :t'
                    ' ORDER BY "createdAt", id',
        "patients": 'SELECT "fullName", "whatsappConsent", "promotionalConsent",'
                    ' "preferredChannel"::text, "preferredLanguage" FROM patients p WHERE EXISTS'
                    ' (SELECT 1 FROM patient_tenant_links l WHERE l."patientId" = p.id AND'
                    ' l."tenantId" = :t) ORDER BY "createdAt"',
        "messages": 'SELECT title, "occurredAt"::text, "deliveryStatus"::text, "complicationFlagged",'
                    ' "complicationKeywords", "staffName" FROM patient_communications'
                    ' WHERE "tenantId" = :t ORDER BY "createdAt"',
        "hops": 'SELECT step, stage::text, "actorName", note, "occurredAt"::text FROM'
                ' patient_communication_escalations WHERE "tenantId" = :t ORDER BY "createdAt"',
        "grades": 'SELECT "diagnosisName", grade::text, status::text, "assessedAt"::text FROM'
                  ' patient_diagnosis_assessments WHERE "tenantId" = :t ORDER BY "createdAt",'
                  ' "diagnosisName"',
        "plans": 'SELECT name, version, status, note, "changeReason", "discountPercent"::text,'
                 ' items, "packagePricing" - \'packageCode\' - \'packageId\' - \'taxRateId\','
                 ' "invoiceId" IS NULL, "injectablesGate" IS NULL FROM patient_advised_plans'
                 ' WHERE "tenantId" = :t ORDER BY "createdAt"',
        "invoices": 'SELECT status, subtotal::text, discount::text, tax::text, total::text,'
                    ' "amountPaid"::text, "amountDue"::text, "paymentMethod", "paidAt" IS NULL,'
                    ' "branchId" IS NULL, "invoiceDate"::text, "dueDate"::text, notes, "legacyTax"'
                    "::text, waived, \"refundStatus\" FROM patient_invoices WHERE \"tenantId\" = :t"
                    ' AND "createdByUserId" IS NOT NULL ORDER BY "createdAt"',
        "lines": 'SELECT i.description, i.qty, i.rate::text, i.amount::text, i."sortOrder",'
                 ' i."serviceType", i."gstPercent"::text, i."taxTreatment", i."taxableAmount"'
                 '::text, i."cgstAmount"::text, i."sgstAmount"::text, i."taxRateId" IS NULL FROM'
                 ' patient_invoice_items i JOIN patient_invoices v ON v.id = i."invoiceId" WHERE'
                 ' v."tenantId" = :t AND v."createdByUserId" IS NOT NULL'
                 ' ORDER BY v."createdAt", i."sortOrder"',
        "payments": 'SELECT amount::text, method, source, status, notes FROM patient_payments'
                    ' WHERE "tenantId" = :t AND "recordedByUserId" IS NOT NULL'
                    ' ORDER BY "createdAt"',
        "packages": 'SELECT "packageName", "sittingsPurchased", "sittingsCompleted", "gapDays",'
                    ' "assignedDoctorName", price::text, "purchaseDate"::text, "expiryDate"::text,'
                    ' status, "packageId" IS NULL FROM patient_packages WHERE "tenantId" = :t'
                    ' ORDER BY "createdAt"',
        "notices": 'SELECT u."roleId" = d."roleId", n.title, n.message, n.type::text,'
                   ' n."actionLabel", n."actionUrl", n."entityType", n."readAt" IS NULL FROM'
                   ' notifications n JOIN users u ON u.id = n."userId" JOIN users d ON d.id = :d'
                   ' WHERE n."tenantId" = :t AND n."deletedAt" IS NULL'
                   " AND n.\"entityType\" = 'patient_advised_plan' ORDER BY n.message, n.title",
        "usage": 'SELECT count(*) FROM ai_usage_events WHERE "tenantId" = :t',
    }
    params = {"t": clinic["tenant"], "d": clinic["users"]["director"]}
    with engine.connect() as c:
        for name, sql in queries.items():
            rows = [[str(v) if not isinstance(v, str | int | float | list | dict | None) else v
                     for v in r] for r in c.execute(text(sql), params)]
            call.log.append((f"journal {name}", 0, call.clean(rows)))


def run(client, engine):
    clinic, other = clinic_with_grants(engine), clinic_with_grants(engine)
    call = Calls(client, clinic)
    pid, empty = seed_patient(engine, call, clinic, uuid.uuid4().hex[:8])
    journey_steps(call, engine, clinic, other, pid, empty)
    seed_records(engine, call, clinic, pid)
    consent_steps(call, engine, clinic, other, pid)
    made, codes = catalogue(engine, clinic)
    call.names.update(codes)
    plan_steps(call, engine, clinic, other, pid, made)
    after_steps(call, engine, clinic, other, pid)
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


def test_patient_journey(results):
    for step in ("journey", "billing", "plan list", "templates all", "plan list after"):
        assert results[step][0] == 200, step
    for step in ("say", "escalate", "grade", "plan single", "revise", "approve",
                 "convert package", "convert unpaid"):
        assert results[step][0] == 201 or step == "revise" and results[step][0] == 200, step
    for step in ("journey foreign", "plan foreign", "say foreign", "consent foreign",
                 "templates unknown"):
        assert results[step][0] == 404, step
    for step in ("journey nobody", "approve not director", "revise not owner"):
        assert results[step][0] == 403, step
    assert results["regenerate unconfigured"][0] == 502


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_history_from_a_stubbed_provider(app, monkeypatch):  # noqa: F811
    """The provider call is replaced, so nothing leaves the machine."""
    sent = []

    def post(url, headers, body, timeout):
        sent.append(url)
        if "anthropic" in url:
            raise RuntimeError("HTTP 529")
        reply = json.dumps([{"monthTag": " Mar 2025 ", "text": " Acne care ", "sourceType": "X",
                             "sourceRecordId": "nope"}, {"text": ""}])
        return {"candidates": [{"content": {"parts": [{"text": reply}]}}],
                "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 3,
                                  "totalTokenCount": 11}}

    monkeypatch.setattr(intake, "post", post)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "stub")
    monkeypatch.setenv("GEMINI_API_KEY", "stub")
    engine = app.state.engine
    client = TestClient(app, raise_server_exceptions=False)
    clinic = clinic_with_grants(engine)
    call = Calls(client, clinic)
    pid, _ = seed_patient(engine, call, clinic, uuid.uuid4().hex[:8])
    history(engine, clinic, pid)
    with engine.begin() as c:
        c.execute(text('UPDATE lab_orders SET status = \'pending\' WHERE "patientId" = :p'),
                  {"p": pid})
    headers = scenario.headers(clinic, "director")
    path = f"/api/v1/patients/{pid}/journey"
    # NestJS lists templates for another clinic's patient; here it is refused.
    foreign = scenario.headers(clinic_with_grants(engine), "director")
    assert client.get(f"{path}/message-templates", headers=foreign).status_code == 404
    for _ in range(2):  # the second run rewrites the stored row
        response = client.post(f"{path}/history/regenerate", headers=headers)
        assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert (data["provider"], data["stale"]) == ("gemini", False)
    assert [p["id"] for p in data["points"]] == ["p1", "open-items"]
    assert data["points"][0] == {"id": "p1", "monthTag": "Mar 2025", "text": "Acne care",
                                 "sourceType": "CONSULT", "sourceRecordId": None}
    assert data["points"][1]["text"] == "Pending labs: CBC. Communication consent not captured."
    stored = client.get(path, headers=headers).json()["data"]["aiHistory"]
    assert stored["points"] == data["points"] and stored["stale"] is False
    with engine.connect() as c:
        rows = c.execute(text(
            'SELECT provider, status, "totalTokens", "errorCategory", "patientId"::text,'
            ' purpose FROM ai_usage_events WHERE "tenantId" = :t ORDER BY "createdAt"'),
            {"t": clinic["tenant"]}).all()
    assert [tuple(r[:4]) for r in rows] == [
        ("anthropic", "failed", 0, "provider_error"), ("gemini", "success", 11, None)] * 2
    assert {(r[4], r[5]) for r in rows} == {(pid, "patient_journey_history")}
