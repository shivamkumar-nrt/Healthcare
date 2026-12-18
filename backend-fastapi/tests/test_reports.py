"""Reports and the AI report chat, against NestJS. Both AI providers are switched off in the
platform settings and their keys are blank, so no provider can be called."""

import json
import os
import uuid
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from tests import scenario
from tests.grants import DeepRecorder
from tests.harness import differences, director_clinic
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ACTIONS = ("revenue", "patients", "operations", "export")
PLAN = tuple(f"analytics.reports.{a}" for a in ACTIONS)
TODAY = datetime.now(UTC).date()
# A day whose rows sit either side of the range edges.
EDGE = TODAY - timedelta(days=10)


@pytest.fixture
def providers_off(app):
    """The platform row switches both providers off for the NestJS server too."""
    engine = app.state.engine
    with engine.begin() as c:
        row = c.execute(text('SELECT id, "anthropicEnabled", "geminiEnabled" FROM'
                             ' ai_provider_settings WHERE "tenantId" IS NULL')).first()
        if row:
            c.execute(text('UPDATE ai_provider_settings SET "anthropicEnabled" = false,'
                           ' "geminiEnabled" = false WHERE id = :i'), {"i": row.id})
        else:
            made = c.execute(text('INSERT INTO ai_provider_settings ("anthropicEnabled",'
                                  ' "geminiEnabled") VALUES (false, false) RETURNING id')).scalar_one()
    yield
    with engine.begin() as c:
        if row:
            c.execute(text('UPDATE ai_provider_settings SET "anthropicEnabled" = :a,'
                           ' "geminiEnabled" = :g WHERE id = :i'),
                      {"a": row.anthropicEnabled, "g": row.geminiEnabled, "i": row.id})
        else:
            c.execute(text("DELETE FROM ai_provider_settings WHERE id = :i"), {"i": made})


def _at(day: date, clock: str) -> str:
    return f"{day.isoformat()} {clock}"


def _clinic(engine):
    clinic = director_clinic(engine, "analytics.reports", ACTIONS, PLAN)
    grant(engine, {"users": clinic["users"]}, {"analytics.reports": ("revenue",)}, "reader")
    return clinic


def _seed(engine, clinic) -> dict:
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:6]
    names = {t: "<t>", branch: "<branch>", tag: "<tag>",
             clinic["users"]["director"]: "<director>"}
    with engine.begin() as c:
        def one(sql, **p):
            return scenario._one(c, sql, t=t, **p) if ":t" in sql else scenario._one(c, sql, **p)

        def run(sql, **p):
            c.execute(text(sql), {"t": t, **p})

        def doctor(email, first, last):
            user = one('INSERT INTO users (email, password, "userType", "tenantId") VALUES'
                       " (:e, 'unused', 'TENANT', :t)", e=f"{email}-{tag}@example.test")
            if first:
                run('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
                    " VALUES (:u, :f, :l)", u=user, f=first, l=last)
            names[user] = f"<{email}>"
            return user

        anil, zoya = doctor("adoc", "Anil", "Rao"), doctor("zdoc", None, None)
        skin = one('INSERT INTO departments (name, "tenantId") VALUES (\'Skin\', :t)')
        hair = one('INSERT INTO departments (name, "tenantId") VALUES (\'Hair\', :t)')
        names.update({skin: "<skin>", hair: "<hair>"})

        def patient(key, name, gender, born, visits, insurer, created, status):
            found = one('INSERT INTO patients ("fullName", "patientNumber", gender, "dateOfBirth",'
                        ' "totalVisits", "insuranceProvider", "lastVisit") VALUES (:n, :no, :g, :b,'
                        " :v, :i, :lv)", n=name, no=f"{tag}{key}", g=gender, b=born, v=visits,
                        i=insurer, lv=EDGE if visits else None)
            run('INSERT INTO patient_tenant_links ("patientId", "tenantId", status, "createdAt")'
                " VALUES (:p, :t, :s, :c)", p=found, s=status, c=created)
            names[found] = f"<p{key}>"
            return found

        asha = patient(1, "Asha   Kumar", "Female", "2015-01-01", 3, "Star", _at(EDGE, "12:00"), "ACTIVE")
        bala = patient(2, "Bala Nair", "male", "1990-05-05", 0, None, _at(EDGE, "02:00"), "INACTIVE")
        cara = patient(3, "Cara Jose", None, None, 1, "", _at(EDGE + timedelta(1), "02:00"), "ACTIVE")
        dev = patient(4, "Dev Shah", "female", "1950-05-05", 8, "Max",
                      _at(TODAY - timedelta(40), "09:00"), "ACTIVE")

        def appointment(who, doc, dept, day, start, status, kind, token):
            return one('INSERT INTO appointments ("tenantId", "patientId", "doctorId",'
                       ' "departmentId", "branchId", "appointmentDate", "startTime", "endTime",'
                       ' status, "visitType", "tokenNumber") VALUES (:t, :p, :d, :dp, :b, :day, :s,'
                       " '23:00', :st, :k, :tk)", p=who, d=doc, dp=dept, b=branch, day=day, s=start,
                       st=status, k=kind, tk=token)

        first = appointment(asha, anil, skin, EDGE, "09:00", "completed", "new", "T-1")
        second = appointment(bala, anil, skin, TODAY - timedelta(2), "10:00", "no_show", "follow_up", None)
        third = appointment(cara, zoya, hair, TODAY - timedelta(1), "11:00", "cancelled", "new", None)
        appointment(dev, zoya, hair, TODAY - timedelta(45), "12:00", "completed", "new", None)
        for i, key in enumerate((first, second, third)):
            names[key] = f"<appt{i}>"

        def invoice(number, who, appt, when, total, paid, status, method):
            return one('INSERT INTO patient_invoices ("tenantId", "patientId", "appointmentId",'
                       ' "invoiceNumber", "invoiceDate", total, "amountPaid", "amountDue", status,'
                       ' "paymentMethod") VALUES (:t, :p, :a, :n, :w, :tt, :pd, :due, :s, :m)',
                       p=who, a=appt, n=number, w=when, tt=total, pd=paid, due=total - paid,
                       s=status, m=method)

        inv = invoice(f"{tag}-INV-1", asha, first, _at(EDGE, "00:30+00"), 150000.5, 100000, "partial", "UPI")
        invoice(f"{tag}-INV-2", bala, second, _at(TODAY - timedelta(2), "10:00+00"), 700, 700, "paid", "Cash")
        invoice(f"{tag}-INV-3", cara, None, _at(TODAY - timedelta(3), "10:00+00"), 300, 0, "unpaid", None)
        invoice(f"{tag}-INV-4", dev, None, _at(EDGE + timedelta(1), "00:30+00"), 90, 90, "paid", "Card")
        invoice(f"{tag}-INV-5", dev, None, _at(TODAY - timedelta(75), "10:00+00"), 5000, 5000, "paid", "Card")
        for clock, amount, day in (("02:00", 11, EDGE), ("12:00", 22, EDGE), ("02:00", 44, EDGE + timedelta(1))):
            run('INSERT INTO patient_refunds ("tenantId", "invoiceId", amount, "createdAt")'
                " VALUES (:t, :i, :a, :c)", i=inv, a=amount, c=_at(day, clock))

        names[f"LAB-{tag}"] = "<lab>"
        run('INSERT INTO lab_tests (id, "tenantId", name, "shortName", category, department,'
            ' "sampleType", "sampleVolume", "containerType") VALUES (:i, :t, \'CBC\', \'CBC\','
            " 'Blood', 'Path', 'Blood', '2ml', 'EDTA')", i=f"test-{tag}")
        for i, (who, day, status, priority, amount) in enumerate((
                (asha, EDGE, "Completed", "STAT", 500), (bala, TODAY - timedelta(2), "Cancelled", "Routine", 250),
                (cara, TODAY - timedelta(1), "Pending", "Routine", 125))):
            order = f"LAB-{tag}-{i}"
            run('INSERT INTO lab_orders (id, "tenantId", "patientId", "doctorId", "orderDate",'
                ' status, priority, "totalAmount", "paymentStatus") VALUES (:i, :t, :p, :d, :day,'
                " :s, :pr, :a, 'Paid')", i=order, p=who, d=anil, day=day, s=status, pr=priority, a=amount)
            for k in range(3 - i):
                run('INSERT INTO lab_order_items ("orderId", "testId", "testName", "shortName")'
                    " VALUES (:o, :test, :n, 'x')", o=order, test=f"test-{tag}",
                    n=f"Test {k}")

        for code, when, kind, total, due, status, who in (
                ("S-1", _at(EDGE, "12:00"), "Sale", 1234.5, 0, "Paid", asha),
                ("S-2", _at(TODAY - timedelta(2), "12:00"), "Adjustment", 100, 40, "Partial", None),
                ("S-3", _at(EDGE + timedelta(1), "02:00"), "Sale", 9, 9, "Pending", None)):
            run('INSERT INTO pharmacy_pos_sales ("tenantId", code, kind, "branchId", "customerType",'
                ' "patientId", "customerName", "paymentMethod", "totalAmount", "dueAmount",'
                ' "paymentStatus", "itemCount", "createdBy", "createdAt") VALUES (:t, :c, :k, :b,'
                " 'walkin', :p, 'Walk In', 'Cash', :tt, :du, :s, 2, :u, :w)", c=code, k=kind,
                b=branch, p=who, tt=total, du=due, s=status, u=anil, w=when)

        procedure = one('INSERT INTO procedure_catalog ("tenantId", code, name, category,'
                        ' "estimatedDurationMinutes", "baseCost") VALUES (:t, :c, \'Peel\','
                        " 'derm', 30, 100)", c=f"PR{tag}")
        building = one('INSERT INTO hospital_buildings ("tenantId", "branchId", name) VALUES'
                       " (:t, :b, 'A')", b=branch)
        floor = one('INSERT INTO hospital_floors ("tenantId", "buildingId", name, "floorNumber")'
                    " VALUES (:t, :b, 'G', 0)", b=building)
        room = one('INSERT INTO procedure_rooms ("tenantId", name, code, type, floor, building,'
                   ' "floorId") VALUES (:t, \'OT 1\', :c, \'minor\', \'G\', \'A\', :f)',
                   c=f"R{tag}", f=floor)
        booking = one('INSERT INTO procedure_bookings ("tenantId", "appointmentId", "patientId",'
                      ' "doctorId", "branchId", "bookingType", "sourceSnapshot", "scheduledDate",'
                      ' "scheduledTime") VALUES (:t, :a, :p, :d, :b, \'procedure\','
                      " CAST(:s AS jsonb), :day, '10:00')", a=first, p=asha, d=anil, b=branch,
                      s=json.dumps({"code": "BK-7"}), day=EDGE)
        for who, day, status, cost, minutes, room_id, label, book in (
                (asha, EDGE, "Checked Out", 2000, 45, room, None, booking),
                (bala, TODAY - timedelta(2), "Not Available", 300, None, None, "Room 9", None),
                (cara, TODAY - timedelta(1), "Engaged", 50, 20, None, None, None)):
            run('INSERT INTO procedure_scheduled_cases ("tenantId", "patientId", "doctorId",'
                ' "branchId", "procedureId", "scheduledDate", "scheduledTime", status, "totalCost",'
                ' "actualDurationMinutes", "roomId", "roomLabel", "procedureBookingId") VALUES (:t,'
                " :p, :d, :b, :pr, :day, '10:00', :s, :c, :m, :r, :l, :k)", p=who, d=anil, b=branch,
                pr=procedure, day=day, s=status, c=cost, m=minutes, r=room_id, l=label, k=book)

        for number, clock, day, status, seconds, agent, agent_name in (
                ("C-1", "06:00", EDGE, "completed", 125, anil, None),
                ("C-2", "05:00", EDGE, "Failed", 30, None, None),
                ("C-3", "15:00", TODAY - timedelta(3), "Failed", 600, None, "Priya")):
            run('INSERT INTO call_center_call_logs ("tenantId", "callNumber", direction, status,'
                ' "contactName", "contactPhone", "startedAt", "durationSeconds", "agentUserId",'
                ' "agentName") VALUES (:t, :n, \'inbound\', :s, \'Ravi "R" K\', \'0\', :w, :d,'
                " :a, :an)", n=f"{tag}-{number}", s=status, w=_at(day, clock), d=seconds, a=agent, an=agent_name)
        for number, when, status in (("TK-1", _at(EDGE, "13:00"), "open"),
                                     ("TK-2", _at(TODAY - timedelta(4), "13:00"), "closed")):
            run('INSERT INTO support_tickets ("ticketNumber", subject, description, "tenantId",'
                ' status, "createdAt", "assignedToUserId") VALUES (:n, \'Printer\', \'d\', :t, :s,'
                " :w, :a)", n=f"{tag}-{number}", s=status, w=when, a=zoya)
        for action, entity, when, ip in (
                ("patient.create", "patient", _at(EDGE, "12:30"), "10.0.0.1"),
                ("patient.update", "patient", _at(TODAY - timedelta(5), "12:30"), None),
                ("invoice.delete", "invoice", _at(TODAY - timedelta(6), "12:30"), None),
                ("patient.create", "patient", _at(EDGE, "01:00"), None)):
            run('INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
                ' "entityType", "entityId", ip, "createdAt") VALUES (:t, :a, \'tenant\', :ac, :e,'
                " 'E-1', :ip, :w)", a=anil, ac=action, e=entity, ip=ip, w=when)
    return {"names": names, "anil": anil, "zoya": zoya, "skin": skin, "hair": hair, "asha": asha,
            "tag": tag}


def _stable(value):
    """NestJS lists the filter options in no particular order, so compare them by label."""
    if isinstance(value, dict):
        return {k: (sorted(v, key=lambda o: (str(o.get("label")), str(o.get("id"))))
                    if k in ("patients", "doctors", "departments") and isinstance(v, list)
                    and all(isinstance(o, dict) for o in v) else _stable(v))
                for k, v in value.items()}
    return [_stable(v) for v in value] if isinstance(value, list) else value


def _rows_in_a_fixed_order(step, body):
    """Detail pages list rows that tie on the sort key in no fixed order."""
    inner = body.get("data") if isinstance(body, dict) else None
    if step.startswith("details") and isinstance(inner, dict) and isinstance(inner.get("data"), list):
        rows = sorted(inner["data"], key=lambda r: str(sorted(
            (k, v) for k, v in r.items() if k not in ("patientNumber", "id"))) if isinstance(r, dict)
            else str(r))
        return {**body, "data": {**inner, "data": rows}}
    return body


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    unplanned = director_clinic(engine, "analytics.reports", ACTIONS, ())
    data = _seed(engine, clinic)
    foreign = _seed(engine, other)
    t, branch = clinic["tenant"], clinic["branch"]
    call = DeepRecorder(client, "/api/v1/reports", clinic, names=data["names"])
    head = scenario.headers(clinic, "director")
    with engine.connect() as c:
        for user, email in c.execute(text('SELECT id, email FROM users WHERE "tenantId" = :t'),
                                     {"t": t}):
            data["names"].setdefault(email, f"<mail {email.split('-')[0]}>")

    def export(step, query="", path="/export", who=None):
        response = client.get("/api/v1/reports" + path + query, headers=who or head)
        kind = response.headers.get("content-type", "")
        disposition = response.headers.get("content-disposition")
        if response.status_code != 200:
            body = response.json()
        elif "pdf" in kind:
            body = [kind, disposition, response.content[:5].decode()]
        else:
            body = [kind, disposition, call._clean(response.text).split("\n")]
        call.log.append((step, response.status_code, body))

    custom = f"period=custom&dateFrom={EDGE}&dateTo={EDGE}"
    wide = f"period=custom&dateFrom={TODAY - timedelta(90)}&dateTo={TODAY}"

    call("catalog", "GET", "/catalog")
    for label, query in (("default", ""), ("weekly", "?period=weekly"), ("daily", "?period=daily"),
                         ("edge", f"?{custom}"), ("wide", f"?{wide}"),
                         ("by doctor", f"?{wide}&doctorId={data['anil']}"),
                         ("by department", f"?{wide}&departmentId={data['hair']}"),
                         ("by branch", f"?{wide}&branchId={branch}&tab=lab"),
                         ("by patient", f"?{wide}&patientId={data['asha']}"),
                         ("by status", f"?{wide}&status=completed"),
                         ("by method", f"?{wide}&paymentMethod=Cash"),
                         ("search", f"?{wide}&search=ASHA")):
        call(f"analytics {label}", "GET", "/analytics" + query)
    faults = {
        "values": "?report=x&tab=y&period=z&dateFrom=a&dateTo=b&branchId=1&departmentId=2"
                  "&doctorId=3&patientId=4",
        "lists": "?status=a&status=b&search=a&search=b&paymentMethod=a&paymentMethod=b",
        "unknown": "?page=1&zz=2",
        "custom no dates": "?period=custom",
        "custom backwards": f"?period=custom&dateFrom={TODAY}&dateTo={EDGE}",
        "custom compact": "?period=custom&dateFrom=20260101&dateTo=20260102",
        "custom rolled": "?period=custom&dateFrom=2026-04-31&dateTo=2026-05-02",
        "custom month": "?period=custom&dateFrom=2026-13-01&dateTo=2026-14-01",
        "foreign branch": f"?branchId={other['branch']}",
        "foreign department": f"?departmentId={foreign['skin']}",
        "foreign doctor": f"?doctorId={foreign['anil']}",
        "foreign patient": f"?patientId={foreign['asha']}&doctorId={data['anil']}",
    }
    for label, query in faults.items():
        call(f"analytics {label}", "GET", "/analytics" + query)

    reports = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy",
               "procedures", "communications", "audit")
    sorts = {"overview": "amount", "revenue": "total", "patients": "patient",
             "appointments": "time", "lab": "amount", "pharmacy": "amount", "procedures": "cost",
             "communications": "reference", "audit": "date"}
    for report in reports:
        call(f"details {report}", "GET", f"/details?report={report}&{wide}")
        call(f"details {report} sorted", "GET",
             f"/details?tab={report}&{wide}&sortBy={sorts[report]}&sortOrder=asc&limit=2&page=2")
        call(f"details {report} edge", "GET", f"/details?report={report}&{custom}")
        export(f"export {report}", f"?report={report}&{wide}&sortBy={sorts[report]}")
        export(f"pdf {report}", f"?report={report}&{wide}&format=pdf", "/analytics/export")
    call("details search", "GET", f"/details?report=audit&{wide}&search=invoice&sortBy=nothing")
    call("details filtered", "GET",
         f"/details?report=pharmacy&{wide}&status=Paid&branchId={branch}&paymentMethod=Cash")
    call("details past the end", "GET", "/details?page=9")
    call("details faults", "GET", "/details?page=0&limit=101&sortOrder=up&sortBy=a&sortBy=b")
    call("details words", "GET", "/details?page=x&limit=1.5")
    call("details blanks", "GET", "/details?page=&limit=")
    call("details foreign", "GET", f"/details?doctorId={foreign['zoya']}")
    export("export faults", "?format=xml&page=0&report=q")
    export("export custom no dates", "?period=custom")
    export("export foreign", f"?branchId={other['branch']}", "/analytics/export")

    # Screens reuse a result for five minutes; an export reads afresh.
    call("audit before", "GET", "/details?report=audit")
    with engine.begin() as c:
        c.execute(text('INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace",'
                       ' action, "entityType", "createdAt") VALUES (:t, :a, \'tenant\','
                       " 'late.update', 'late', :w)"),
                  {"t": t, "a": data["anil"], "w": _at(TODAY - timedelta(1), "12:00")})
    call("audit cached", "GET", "/details?report=audit")
    call("audit other page size", "GET", "/details?report=audit&limit=50")
    export("audit export afresh", "?report=audit")

    for label, who in (("reader", scenario.headers(clinic, "reader")),
                       ("nobody", scenario.headers(clinic, "nobody")),
                       ("unplanned", scenario.headers(unplanned, "director")),
                       ("other subdomain", scenario.headers(clinic, "director", subdomain=other["slug"])),
                       ("no token", {})):
        for path in ("/catalog", "/analytics", "/details", "/ai/threads"):
            response = client.get("/api/v1/reports" + path, headers=who)
            body = response.json()
            call.log.append((f"{label} {path}", response.status_code,
                             [body["message"], body.get("statusCode")]))
        export(f"{label} export", who=who)
        export(f"{label} analytics export", path="/analytics/export", who=who)
    for method, path in (("POST", "/ai/threads"), ("DELETE", f"/ai/threads/{uuid.uuid4()}"),
                         ("POST", f"/ai/threads/{uuid.uuid4()}/messages")):
        call(f"nobody {method} {path.endswith('messages')}", method, path, who="nobody", json={})

    # AI report chat
    call("threads empty", "GET", "/ai/threads")
    for label, body in {
        "types": {"title": 5, "filters": []},
        "long": {"title": "t" * 161, "filters": "x"},
        "unknown": {"userId": "x"},
    }.items():
        call(f"thread {label}", "POST", "/ai/threads", json=body)
    call("thread default", "POST", "/ai/threads", json={})
    call("thread blank", "POST", "/ai/threads", json={"title": "  \n ", "filters": None})
    made = call("thread named", "POST", "/ai/threads", json={
        "title": "  Money \n matters ",
        "filters": {"report": "revenue", "period": "yearly", "dateFrom": 3, "status": "paid",
                    "patientId": "x", "page": 2, "search": "a"}})["data"]["id"]
    default = next(v for k, v in call.ids.items() if k == "New AI report chat")
    call("threads", "GET", "/ai/threads")
    call("thread get", "GET", f"/ai/threads/{made}")
    call("thread missing", "GET", f"/ai/threads/{uuid.uuid4()}")
    call("thread bad id", "GET", "/ai/threads/abc")
    call("thread foreign", "GET", f"/ai/threads/{made}", who=scenario.headers(other, "director"))
    call("delete foreign", "DELETE", f"/ai/threads/{made}", who=scenario.headers(other, "director"))
    send = f"/ai/threads/{made}/messages"
    for label, body in {
        "empty": {},
        "types": {"question": 4, "filters": "x"},
        "short": {"question": "a", "filters": []},
        "long": {"question": "q" * 2001, "extra": True},
    }.items():
        call(f"send {label}", "POST", send, json=body)
    call("send bad id and body", "POST", "/ai/threads/abc/messages", json={})
    call("send bad id", "POST", "/ai/threads/abc/messages", json={"question": "hello"})
    call("send missing", "POST", f"/ai/threads/{uuid.uuid4()}/messages", json={"question": "hello"})
    call("send foreign", "POST", send, who=scenario.headers(other, "director"),
         json={"question": "hello"})
    call("send custom no dates", "POST", send, json={"question": "hello there",
                                                      "filters": {"period": "custom"}})
    call("send foreign branch filter", "POST", send,
         json={"question": "hello there", "filters": {"branchId": other["branch"]}})
    call("send without provider", "POST", send,
         json={"question": "  Show patient revenue  ", "filters": {"period": "weekly"}})
    with engine.begin() as c:
        c.execute(text('UPDATE ai_reporting_settings SET enabled = false WHERE "tenantId" = :t'),
                  {"t": t})
    call("send reporting off", "POST", send, json={"question": "revenue"})
    with engine.begin() as c:
        c.execute(text('UPDATE ai_reporting_settings SET enabled = true, "dataScopes" ='
                       " CAST(:s AS jsonb) WHERE \"tenantId\" = :t"),
                  {"t": t, "s": json.dumps({"revenue": False, "overview": False})})
    call("send scope off", "POST", send, json={"question": "hello there"})
    with engine.begin() as c:
        c.execute(text('UPDATE ai_reporting_settings SET "featureToggles" = CAST(:s AS jsonb)'
                       ' WHERE "tenantId" = :t'), {"t": t, "s": json.dumps({"report_chat": False})})
    call("send switched off", "POST", send, json={"question": "hello"})
    call("thread after sends", "GET", f"/ai/threads/{made}")
    call("thread delete", "DELETE", f"/ai/threads/{default}")
    call("thread delete again", "DELETE", f"/ai/threads/{default}")
    call("thread delete bad id", "DELETE", "/ai/threads/abc")
    call("threads after", "GET", "/ai/threads")
    with engine.connect() as c:
        for step, sql in (
                ("usage", 'SELECT feature, purpose, "sourceModule", "sourceEntityType", provider, model,'
                          ' operation, status, "errorCode", "errorCategory", "inputTokens",'
                          ' "totalCharge"::text, "userType" FROM ai_usage_events WHERE "tenantId" = :t'),
                ("thread rows", 'SELECT title, "deletedAt" IS NULL, "updatedAt" > "createdAt"'
                                ' FROM ai_report_threads WHERE "tenantId" = :t ORDER BY title, 2')):
            rows = [list(r) for r in c.execute(text(sql), {"t": t})]
            call.log.append((step, 0, rows))
    return [(step, status, _rows_in_a_fixed_order(step, _stable(body)))
            for step, status, body in call.log]


def _results(client, engine):
    return {step: (status, body) for step, status, body in run(client, engine)}


def test_reports(app, providers_off, monkeypatch):
    def refuse(*args):
        raise AssertionError("an AI provider was called")

    monkeypatch.setattr(providers, "post", refuse)
    results = _results(TestClient(app, raise_server_exceptions=False), app.state.engine)
    ok = [s for s in results if s.startswith(("analytics default", "details ", "export ", "pdf ",
                                              "catalog", "analytics by", "thread named"))
          and not s.endswith(("faults", "words", "blanks", "foreign", "dates"))]
    assert {s: results[s][0] for s in ok if results[s][0] not in (200, 201)} == {}
    assert results["send without provider"][0] == 502, results["send without provider"]
    if os.environ.get("NEST_URL"):
        with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
            found = differences(run(nest, app.state.engine), results)
        assert not found, found


def test_answered_chat(app, providers_off, monkeypatch):
    """The answered path, against a stand-in for the provider: nothing leaves the machine and
    what would have left holds no patient name."""
    engine = app.state.engine
    clinic = _clinic(engine)
    _seed(engine, clinic)
    client = TestClient(app)
    head = scenario.headers(clinic, "director")
    sent = []

    def answer(url, headers, body):
        sent.append(json.loads(json.dumps(body)))
        if len(sent) == 1:
            return json.dumps({"usage": {"input_tokens": 10, "output_tokens": 1}, "content": [
                {"type": "tool_use", "id": "u1", "name": "get_report_context",
                 "input": {"scopes": ["audit", "patients"]}}]})
        reply = {"answer": "Mail a@b.co about INV-77", "blocks": [
            {"type": "table", "title": "T", "columns": [{"key": "patientRef", "label": "Ref"},
                                                        {"key": "email", "label": "Email"}],
             "rows": [{"patientRef": "PATIENT_1", "email": "a@b.co"}]},
            {"type": "nonsense"}], "followUpSuggestions": ["More?"]}
        return json.dumps({"usage": {"input_tokens": 20, "output_tokens": 2},
                           "content": [{"type": "text", "text": "ok " + json.dumps(reply)}]})

    monkeypatch.setattr(providers, "post", answer)
    real = providers.config
    monkeypatch.setattr(providers, "config", lambda conn: {**real(conn), "anthropicKey": "stand-in"})
    thread = client.post("/api/v1/reports/ai/threads", headers=head, json={}).json()["data"]["id"]
    response = client.post(f"/api/v1/reports/ai/threads/{thread}/messages", headers=head,
                           json={"question": "list patients"})
    assert response.status_code == 201, response.text
    message = response.json()["data"]
    assert message["content"] == "Mail [masked] about [masked]"
    table = message["blocks"][0]
    assert [c["key"] for c in table["columns"]] == ["patientName", "patientNumber"]
    assert table["rows"][0]["patientName"] in ("Asha Kumar", "Bala Nair", "Cara Jose", "Dev Shah")
    assert len(message["blocks"]) == 1
    assert message["metadata"]["tools"] == ["patients", "audit"]
    assert len(sent) == 2 and sent[1]["messages"][2]["content"][0]["tool_use_id"] == "u1"
    for name in ("Asha", "Bala", "Cara Jose", "Dev Shah", "@example"):
        assert name not in json.dumps(sent), name
    detail = client.get(f"/api/v1/reports/ai/threads/{thread}", headers=head).json()["data"]
    assert detail["title"] == "list patients"
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    with engine.connect() as c:
        usage = c.execute(text('SELECT status, "inputTokens", "outputTokens" FROM ai_usage_events'
                               ' WHERE "tenantId" = :t'), {"t": clinic["tenant"]}).all()
    assert [tuple(r) for r in usage] == [("success", 30, 3)]
