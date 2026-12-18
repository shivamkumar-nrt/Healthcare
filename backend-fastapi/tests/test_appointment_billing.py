"""The visit bill routes and linked procedures of an appointment, against NestJS."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import grant
from tests.harness import differences
from tests.test_billing import Billing, seed
from tests.test_tax_rates import app, pytestmark  # noqa: F401


class Visit(Billing):
    def _clean(self, value):
        if isinstance(value, dict):
            value = {k: "<moment>" if k == "awaitingOnlinePaymentUntil" and v else v
                     for k, v in value.items()}
        return super()._clean(value)


def run(client, engine):
    clinic, other, ids, tag = seed(engine)
    t, branch = clinic["tenant"], clinic["branch"]
    for who in (clinic, other):
        grant(engine, who, "director", "tenant:opd.consultation:emr")
    soon = date.today() + timedelta(days=3)
    with engine.begin() as c:
        c.execute(text(
            'UPDATE subscriptions SET "entitlementSnapshot" = CAST(:s AS jsonb) WHERE'
            ' "tenantId" IN (:a, :b)'),
            {"a": t, "b": other["tenant"],
             "s": '{"featureSlugs": ["finance.billing.payment", "opd.consultation.emr"]}'})
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        building = add('INSERT INTO hospital_buildings ("tenantId", "branchId", name) VALUES'
                       " (:t, :b, 'A')", b=branch)
        floor = add('INSERT INTO hospital_floors ("tenantId", "buildingId", name, "floorNumber")'
                    " VALUES (:t, :b, 'First', 1)", b=building)
        ids["room"] = add('INSERT INTO procedure_rooms ("tenantId", name, code, type, floor,'
                          ' building, "floorId", "branchId") VALUES (:t, \'Laser\', :c,'
                          " 'procedure', '1', 'A', :f, :b)", c=uuid.uuid4().hex[:8], f=floor,
                          b=branch)
        ids["laser"] = add(
            'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost", "gstPercent", "taxTreatment",'
            ' "materialsRequired", "equipmentRequired") VALUES (:t, \'P9\', \'Laser\', \'Minor\','
            " 45, 2000, 18, 'taxable', CAST(:m AS jsonb), CAST(:e AS jsonb))",
            m='[{"name": "Gel", "quantity": 2, "unitCost": 25.5, "unit": "ml"}]',
            e='["Laser unit"]')
        visit = add('INSERT INTO booking_groups ("tenantId", "patientId", "branchId", reference)'
                    " VALUES (:t, :p, :b, :ref)", p=ids["ravi"], b=branch,
                    ref=f"BG-{uuid.uuid4().hex[:8]}")
        for key, days, status, group in (("open", 2, "scheduled", visit),
                                         ("done", 5, "completed", None),
                                         ("later", 6, "scheduled", None)):
            ids[key] = add(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
                ' "branchId", "appointmentDate", "startTime", "endTime", status, "visitType",'
                ' "bookingGroupId") VALUES (:t, :p, :d, :dep, :b, :day, \'09:00\', \'09:30\','
                " :status, 'OPD', :g)", p=ids["ravi"], d=ids["doctor"], dep=ids["dept"],
                b=branch, day=date.today() - timedelta(days=days), status=status, g=group)
            if group:
                add('INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
                    ' "branchId", "procedureId", "scheduledDate", "scheduledTime", "totalCost",'
                    ' "bookingGroupId") VALUES (:t, :p, :d, :b, :proc, :day, \'10:00\', 1000, :g)',
                    p=ids["ravi"], d=ids["doctor"], b=branch, proc=ids["laser"], day=soon, g=group)
    names = {value: f"<{key}>" for key, value in ids.items()}
    names |= {branch: "<main>", t: "<tenant>", tag: "<tag>"}
    with engine.connect() as c:
        for key, value in c.execute(text(
                'SELECT \'<\' || "fullName" || \' phone>\', phone FROM patients WHERE id = :a'),
                {"a": ids["ravi"]}):
            names[value] = key
        names[c.execute(text("SELECT email FROM users WHERE id = :u"),
                        {"u": clinic["users"]["director"]}).scalar()] = "<director>"
    with engine.connect() as c:
        names[c.execute(text("SELECT name FROM tenants WHERE id = :t"), {"t": t}).scalar()] = "<clinic>"
    call = Visit(client, "/api/v1/appointments", clinic, names=names)
    nothing = str(uuid.uuid4())
    opened, done, later = ids["open"], ids["done"], ids["later"]

    call("bill bad id", "POST", "/abc/bill")
    call("bill missing", "POST", f"/{nothing}/bill")
    call("bill foreign", "POST", f"/{opened}/bill", who=scenario.headers(other, "director"))
    call("bill nobody", "POST", f"/{opened}/bill", who="nobody")
    call("no bill yet", "GET", f"/{opened}/bill")
    call("remove no bill", "DELETE", f"/{later}/bill/items/{nothing}")
    call("open bill", "POST", f"/{opened}/bill")
    call("open again", "POST", f"/{opened}/bill")
    call("get bill", "GET", f"/{opened}/bill")
    for label, body in {
        "empty": {}, "none": {"items": []}, "text": {"items": "a"},
        "bad": {"items": [{"qty": 0, "rate": 0, "taxRateId": "x", "z": 1}]},
        "many": {"items": [{"description": "a", "qty": 1, "rate": 1}] * 51},
        "blank": {"items": [{"description": "  ", "qty": 1, "rate": 1}]},
        "no tax": {"items": [{"description": "a", "qty": 1, "rate": 1, "taxRateId": nothing}]},
    }.items():
        call(f"items {label}", "POST", f"/{opened}/bill/items", json=body)
    call("items bad id and body", "POST", "/abc/bill/items", json={"zz": 1})
    call("items bad id", "POST", "/abc/bill/items",
         json={"items": [{"description": "a", "qty": 1, "rate": 1}]})
    added = call("items add", "POST", f"/{opened}/bill/items", json={"items": [
        {"description": " Dressing ", "qty": "2", "rate": "99.5"},
        {"description": "Cream", "qty": 1, "rate": 100, "taxRateId": ids["gst"]}]})["data"]
    by_name = {i["description"]: i["id"] for i in added["items"]}
    call("remove bad ids", "DELETE", "/abc/bill/items/def")
    call("remove unknown", "DELETE", f"/{opened}/bill/items/{nothing}")
    call("remove fee", "DELETE", f"/{opened}/bill/items/{by_name['Consultation Fee']}")
    call("remove", "DELETE", f"/{opened}/bill/items/{by_name['Cream']}")
    for label, body in {"empty": {}, "bad": {"payments": [{"method": "x", "amount": 0}]}}.items():
        call(f"pay {label}", "POST", f"/{opened}/payments", json=body)
    call("pay bad id and body", "POST", "/abc/payments", json={"zz": 1})
    call("pay too much", "POST", f"/{opened}/payments",
         json={"payments": [{"method": "Cash", "amount": 100000}]})
    call("pay part", "POST", f"/{opened}/payments",
         json={"payments": [{"method": "UPI", "amount": "250"}]})
    call("remove under paid", "DELETE", f"/{opened}/bill/items/{by_name['Dressing']}")
    for label, body in {"empty": {}, "bad": {"paymentState": "x", "paymentMethod": "y",
                                             "reason": 4, "q": 1}}.items():
        call(f"billing {label}", "PATCH", f"/{opened}/billing", json=body)
    call("billing bad id and body", "PATCH", "/abc/billing", json={"zz": 1})
    call("billing no method", "PATCH", f"/{opened}/billing", json={"paymentState": "paid"})
    call("billing paid", "PATCH", f"/{opened}/billing",
         json={"paymentState": "paid", "paymentMethod": "Card", "reason": " desk "})
    call("billing unpaid", "PATCH", f"/{opened}/billing", json={"paymentState": "unpaid"})
    call("billing summary", "GET", f"/{opened}/billing")
    call("done open", "POST", f"/{done}/bill")
    call("done pay", "PATCH", f"/{done}/billing",
         json={"paymentState": "paid", "paymentMethod": "Cash"})
    call("done closed", "PATCH", f"/{done}/billing", json={"paymentState": "unpaid"})
    call("done items", "POST", f"/{done}/bill/items",
         json={"items": [{"description": "a", "qty": 1, "rate": 1}]})
    call("done collect", "POST", f"/{done}/payments",
         json={"payments": [{"method": "Cash", "amount": 1}]})

    base = {"procedureId": ids["laser"], "doctorId": ids["doctor"], "branchId": branch,
            "scheduledDate": soon.isoformat(), "scheduledTime": "11:00"}

    def put(step, items, appointment=later, **kwargs):
        return call(step, "PUT", f"/{appointment}/procedures", json={"items": items}, **kwargs)

    call("procedures bad body", "PUT", f"/{later}/procedures", json={"items": "a", "x": 1})
    call("procedures bad id and body", "PUT", "/abc/procedures", json={"zz": 1})
    put("procedures bad item", [{"status": "x", "anesthesiaType": "y", "scheduledDate": 1,
                                 "packageItemIndex": 0, "roomLabel": 2}])
    put("procedures none", [])
    put("procedures completed", [base], done)
    put("procedures no catalog", [{**base, "procedureId": nothing}])
    put("procedures no doctor", [{**base, "doctorId": nothing}])
    put("procedures no branch", [{**base, "branchId": nothing}])
    put("procedures no room", [{**base, "roomId": nothing}])
    put("procedures no case", [{**base, "scheduledCaseId": nothing}])
    put("procedures past", [{**base, "scheduledDate": "2020-01-01"}])
    put("procedures foreign", [base], who=scenario.headers(other, "director"))
    made = put("procedures add", [{**base, "roomId": ids["room"], "specialInstructions": " s "},
                                  {**base, "scheduledTime": "14:00", "roomLabel": " R2 "}])["data"]
    first, second = (row["scheduledCaseId"] for row in made)
    put("procedures change", [{**base, "scheduledCaseId": first, "scheduledTime": "12:00",
                               "consentStatus": "Signed", "status": "Pre-Op"}])
    with engine.connect() as c:
        peel = str(c.execute(text('SELECT id FROM procedure_catalog WHERE "tenantId" = :t AND'
                                  " code = 'P1'"), {"t": t}).scalar())
    call.names[peel] = "<peel>"
    put("procedures swap", [{**base, "scheduledCaseId": first, "procedureId": peel,
                             "doctorId": clinic["users"]["director"], "branchId": ids["north"],
                             "scheduledTime": "12:00"}])
    put("procedures cancelled edit", [{**base, "scheduledCaseId": second}])
    put("procedures clear", [])

    with engine.connect() as c:
        for name, sql in (
                ("bills", 'SELECT i.status, i.total::float, i."amountPaid"::float,'
                          ' i."amountDue"::float, i.notes IS NULL, i."appointmentId" IS NULL'
                          ' FROM patient_invoices i WHERE i."tenantId" = :t ORDER BY i.total,'
                          ' i."amountPaid"'),
                ("lines", "SELECT split_part(description, ' (', 1), qty, amount::float,"
                          ' "gstPercent"::float FROM patient_invoice_items WHERE "tenantId" = :t'
                          ' AND "deletedAt" IS NULL ORDER BY 1, 3'),
                ("sittings", 'SELECT status, "scheduledTime", "roomLabel", "totalCost"::float,'
                             ' "consentStatus", "plannedEquipment", "plannedConsumables",'
                             ' "specialInstructions" FROM procedure_scheduled_cases WHERE'
                             ' "tenantId" = :t ORDER BY "scheduledTime", status'),
                ("holds", 'SELECT "resourceType", status, count(*) FROM'
                          ' procedure_resource_reservations WHERE "tenantId" = :t'
                          ' GROUP BY 1, 2 ORDER BY 1, 2'),
                ("notices", 'SELECT title, type, "entityType" FROM patient_notifications WHERE'
                            ' "tenantId" = :t AND "deletedAt" IS NULL ORDER BY 1, 3')):
            rows = [[str(v) if "time" in name else v for v in r]
                    for r in c.execute(text(sql), {"t": t}).all()]
            call.log.append((name, 0, call._clean(rows)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_appointment_billing(results):
    good = ("open bill", "get bill", "items add", "remove", "pay part", "billing paid",
            "billing unpaid", "done open", "done pay", "procedures add", "procedures change",
            "procedures clear")
    bad = {step: results[step] for step in good if results[step][0] not in (200, 201)}
    assert not bad, bad
    assert results["bill foreign"][0] == 404
    assert results["bill nobody"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
