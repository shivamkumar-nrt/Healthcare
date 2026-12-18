"""Parity of IPD orders."""

import os
import re
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.modules.ipd_orders.service import ipd_orders_service as service
from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, medicine, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


class Orders(Ipd):
    """Which order an order's lab tests come back in is PostgreSQL's choice."""

    def _clean(self, value):
        if isinstance(value, dict) and isinstance(value.get("tests"), list) and "labOrderId" in value:
            value = {**value, "tests": sorted(value["tests"], key=lambda x: x["name"])}
        if isinstance(value, str):
            value = re.sub(r"Blood Sugar, Complete Blood Count",
                           "Complete Blood Count, Blood Sugar", value)
        return super()._clean(value)


def stamp(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def placing(call, w, admission, plain, closed, away, tests) -> None:
    """A lab order from the ward, and stopping it before the lab starts."""
    engine, t, (cbc, sugar, old) = w.engine, w.tenant, tests
    place = f"/admissions/{admission}/orders/lab"
    call("lab place empty", "POST", place, json={})
    call("lab place bad", "POST", place,
         json={"testIds": [1], "priority": "x", "clinicalInfo": 1, "zz": 1})
    call("lab place long", "POST", place,
         json={"testIds": ["x" * 61] * 21, "clinicalInfo": "c" * 1001})
    call("lab place none", "POST", place, json={"testIds": []})
    call("lab place text", "POST", place, json={"testIds": "x"})
    call("lab place bad id and body", "POST", "/admissions/abc/orders/lab", json={})
    call("lab place bad id", "POST", "/admissions/abc/orders/lab", json={"testIds": [cbc]})
    call("lab place forbidden", "POST", place, who="reader", json={"testIds": [cbc]})
    call("lab place closed", "POST", f"/admissions/{closed}/orders/lab", json={"testIds": [cbc]})
    call("lab place other branch", "POST", f"/admissions/{away}/orders/lab", who="local",
         json={"testIds": [cbc]})
    call("lab place unknown", "POST", place, json={"testIds": [cbc, "nope"]})
    call("lab place inactive", "POST", place, json={"testIds": [old]})
    call("lab place blank", "POST", place, json={"testIds": [" "]})
    placed = call("lab place", "POST", place, who="doctor", json={
        "testIds": [f" {cbc} ", sugar, cbc], "priority": "STAT",
        "clinicalInfo": "  fever  "})["data"]["id"]
    kept = call("lab place plain", "POST", place, json={"testIds": [sugar]})["data"]["id"]
    call("lab stop placed", "POST", f"/orders/{placed}/stop", json={"reason": " not needed "})
    call("lab stop placed again", "POST", f"/orders/{placed}/stop", json={"reason": "again"})
    run_sql(engine, "UPDATE lab_orders SET status = 'Processing' WHERE id = (SELECT"
                    ' "labOrderId" FROM ipd_order_investigations WHERE "orderId" = :o)', o=kept)
    call("lab stop collected", "POST", f"/orders/{kept}/stop", json={"reason": "late"})
    add(engine, "ipd_bills", tenantId=t, branchId=w.branch, admissionId=plain,
        patientId=run_sql(engine, 'SELECT "patientId" FROM ipd_admissions WHERE id = :i',
                          i=plain)[0][0],
        billNumber=f"FB-{w.tag}", billType="Final", periodFrom=date.today(),
        periodTo=date.today(), subtotal=1, taxTotal=0, netAmount=1, patientShare=1,
        issuedByUserId=w.director, issuedAt=datetime.utcnow())
    call("lab place after final bill", "POST", f"/admissions/{plain}/orders/lab",
         json={"testIds": [cbc]})
    call("lab list", "GET", f"/admissions/{admission}/orders")

    for name, sql in {
        "lab orders": 'SELECT id, status, priority, subtotal, "totalAmount", "paymentStatus",'
                      ' "clinicalNotes", "doctorId", "branchId", "admissionId" FROM lab_orders'
                      ' WHERE "tenantId" = :t AND "admissionId" IS NOT NULL',
        "lab samples": 'SELECT status, priority, "testNames" FROM lab_samples'
                       ' WHERE "tenantId" = :t',
        "charges": 'SELECT "chargeType", "sourceType", "sourceKey", description, qty, rate,'
                   ' "gstPercent", amount, "taxAmount", "serviceDate", status,'
                   ' "reversalOf" IS NULL, note, "postedByUserId" FROM ipd_charges'
                   ' WHERE "tenantId" = :t',
        "investigations": 'SELECT "labOrderId", tests, "clinicalInfo" FROM'
                          ' ipd_order_investigations WHERE "tenantId" = :t',
        "lab notices": 'SELECT "userId", title, message, "entityId" FROM notifications'
                       ' WHERE "tenantId" = :t AND "entityType" = \'lab_order\'',
        "no invoice": 'SELECT notes FROM patient_invoices WHERE "tenantId" = :t',
    }.items():
        found = run_sql(engine, sql, t=t)
        if name == "lab samples":  # testNames follows the unordered lab items
            found = [(row[0], row[1], sorted(row[2])) for row in found]
        call.log.append((f"table {name}", 0, sorted(
            (call._clean([v if v is None or isinstance(v, (list, dict)) else str(v)
                          for v in row]) for row in found), key=repr)))


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    code = re.sub(r"[^A-Z0-9]+", "-", w.clinic["slug"].upper())[:12].strip("-")
    w.names[code] = "<CODE>"
    call = Orders(client, w)
    a = w.ward("A", beds=5)
    n = w.ward("N", branch=w.north)
    meera = w.patient("Meera", allergies=("Penicillin", " nil ", "Sulfa drugs"))
    admission = w.admission(meera, a["beds"][0], a)
    plain = w.admission(w.patient("Kiran"), a["beds"][1], a)
    closed = w.admission(w.patient("Omar"), a["beds"][2], a, status="Discharged")
    away = w.admission(w.patient("Noor"), n["beds"][0], n, branch=w.north)
    w.user("nurse", "Nurse", "Nina", "Nurse")
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())
    t = w.tenant

    def med(name, alias, **values):
        return w.alias(medicine(engine, t, name, **values), alias)

    para = med("Paracetamol 500", "para", genericName="Paracetamol", strength="500 mg")
    para2 = med("Calpol", "calpol", genericName=" paracetamol ")
    amox = med("Mox 500", "amox", genericName="Amoxicillin (500 mg)")
    warf = med("Warf 5", "warf", genericName="Warfarin", composition="Warfarin 5mg",
               schedule="H1")
    fluc = med("Flucan", "fluc", genericName="Fluconazole")
    narc = med("Calm_100%", "narc", isNarcotic=True)
    med("Old Para", "old", genericName="Paracetamol", isActive=False)
    add(engine, "pharmacy_drug_interactions", tenantId=t, ingredientA="warfarin",
        ingredientB="fluconazole", severity="Major", effect="Bleeding", advice="Check INR")
    add(engine, "pharmacy_drug_interactions", tenantId=t, ingredientA="paracetamol",
        ingredientB="warfarin", severity="Moderate", effect="INR up")

    for q in ("", "?q=p", "?q=para", "?q=%25%25", "?q=m_1", "?q=calm_100%25", "?q=a&q=b"):
        call(f"search {q}", "GET", f"/medicines/search{q}")
    call("search forbidden", "GET", "/medicines/search?q=para", who="reader")
    call("search foreign", "GET", "/medicines/search?q=para", who=foreign)

    check = f"/admissions/{admission}/orders/check"
    call("check empty", "POST", check, json={})
    call("check bad id", "POST", "/admissions/abc/orders/check", json={"medicineId": para})
    call("check bad id and body", "POST", "/admissions/abc/orders/check", json={})
    call("check forbidden", "POST", check, who="reader", json={})
    call("check unknown medicine", "POST", check, json={"medicineId": missing})
    call("check unknown stay", "POST", f"/admissions/{missing}/orders/check",
         json={"medicineId": para})
    call("check other branch", "POST", f"/admissions/{away}/orders/check", who="local",
         json={"medicineId": para})
    call("check allergy", "POST", check, json={"medicineId": amox})
    call("check clean closed", "POST", f"/admissions/{closed}/orders/check",
         json={"medicineId": narc})

    orders = f"/admissions/{admission}/orders"
    place = f"{orders}/medication"
    base = {"medicineId": para, "doseAmount": "500", "doseUnit": "mg", "route": "Oral",
            "frequency": "TDS"}
    call("list empty", "GET", orders)
    call("list forbidden", "GET", orders, who="nobody")
    call("list bad id", "GET", "/admissions/abc/orders")
    call("list unknown", "GET", f"/admissions/{missing}/orders")
    call("list other branch", "GET", f"/admissions/{away}/orders", who="local")
    call("place forbidden", "POST", place, who="reader", json=base)
    call("place empty", "POST", place, json={})
    call("place bad", "POST", place, json={
        "medicineId": "1", "doseAmount": "x", "doseUnit": "kg", "route": "Air",
        "frequency": "Often", "durationDays": 1.5, "prnIndication": 5, "indication": 1,
        "instructions": "i" * 501, "priority": "Low", "startAt": "soon",
        "overrideReason": "o" * 501, "aiDraftId": "2", "extra": 1})
    call("place bad limits", "POST", place, json={
        **base, "doseAmount": 0.0001, "durationDays": 91, "indication": "i" * 201})
    call("place prn without", "POST", place, json={**base, "frequency": "PRN"})
    call("place bad id", "POST", "/admissions/abc/orders/medication", json=base)
    call("place bad id and body", "POST", "/admissions/abc/orders/medication", json={})
    call("place closed", "POST", f"/admissions/{closed}/orders/medication", json=base)
    call("place other branch", "POST", f"/admissions/{away}/orders/medication", who="local",
         json=base)
    now = datetime.utcnow().replace(microsecond=0)
    call("place too early", "POST", place,
         json={**base, "startAt": stamp(now - timedelta(hours=3))})
    call("place too late", "POST", place,
         json={**base, "startAt": stamp(now + timedelta(days=8))})
    call("place prn duration", "POST", place, json={
        **base, "frequency": "PRN", "prnIndication": "pain", "durationDays": 3})
    call("place unknown medicine", "POST", place, json={**base, "medicineId": missing})
    call("place needs override", "POST", place, json={**base, "medicineId": amox})
    call("place short override", "POST", place,
         json={**base, "medicineId": amox, "overrideReason": "  ok   "})

    def draft(use_case, stay=admission):
        return add(engine, "ipd_ai_drafts", tenantId=t, branchId=w.branch, admissionId=stay,
                   patientId=meera, createdByUserId=w.director, useCase=use_case,
                   transcript="t", result={}, status="Draft")

    call("place wrong draft", "POST", place,
         json={**base, "aiDraftId": draft("ipd_nursing_note")})
    call("place unknown draft", "POST", place, json={**base, "aiDraftId": missing})

    first = call("place tds", "POST", place, who="doctor", json={
        **base, "durationDays": 5, "indication": "  fever  ", "instructions": "  ",
        "priority": "Urgent", "startAt": stamp(now), "aiDraftId": draft("ipd_orders"),
        "prnIndication": 7})["data"]["id"]
    call("check duplicate", "POST", check, json={"medicineId": para2})
    call("place duplicate", "POST", place, json={**base, "medicineId": para2})
    warfarin = call("place warfarin", "POST", place, json={
        **base, "medicineId": warf, "frequency": "OD", "doseAmount": 2.5,
        "overrideReason": " already on it "})["data"]["id"]
    call("check interaction", "POST", check, json={"medicineId": fluc})
    call("place interaction", "POST", place, json={**base, "medicineId": fluc})

    others = f"/admissions/{plain}/orders/medication"
    made = {}
    for index, frequency in enumerate(
            ("STAT", "ONCE", "BD", "QID", "HS", "Q4H", "Q6H", "Q8H", "Q12H")):
        made[frequency] = call(f"place {frequency}", "POST", others, json={
            "medicineId": med(f"Drug {index}", f"drug{index}"), "doseAmount": 1,
            "doseUnit": "tablet", "route": "Oral", "frequency": frequency,
            "durationDays": None if frequency != "Q8H" else "2",
            "startAt": stamp(now + timedelta(minutes=5))})["data"]["id"]
    prn = call("place prn", "POST", others, json={
        "medicineId": para, "doseAmount": 1, "doseUnit": "tablet", "route": "Oral",
        "frequency": "PRN", "prnIndication": "  pain  "})["data"]["id"]
    high = call("place prn high", "POST", others, json={
        "medicineId": narc, "doseAmount": 1, "doseUnit": "ml", "route": "IV",
        "frequency": "PRN", "prnIndication": "anxiety"})["data"]["id"]

    instruct = f"{orders}/instruction"
    call("instruct empty", "POST", instruct, json={})
    call("instruct bad", "POST", instruct, json={
        "orderType": "Lab", "instruction": "ab", "priority": "x", "aiDraftId": "1", "no": 1})
    call("instruct blank", "POST", instruct, json={"orderType": "Diet", "instruction": "  a  "})
    call("instruct forbidden", "POST", instruct, who="reader", json={})
    call("instruct closed", "POST", f"/admissions/{closed}/orders/instruction",
         json={"orderType": "Diet", "instruction": "Soft diet"})
    diet = call("instruct", "POST", instruct, json={
        "orderType": "Diet", "instruction": "  Soft diet  ", "priority": "STAT"})["data"]["id"]

    reason = {"reason": "  Patient asleep "}
    call("hold forbidden", "POST", f"/orders/{first}/hold", who="reader", json=reason)
    call("hold empty", "POST", f"/orders/{first}/hold", json={})
    call("hold bad id and body", "POST", "/orders/abc/hold", json={})
    call("hold unknown", "POST", f"/orders/{missing}/hold", json=reason)
    call("hold with north active", "POST", f"/orders/{first}/hold", who=scenario.headers(
        w.clinic, "local") | {"x-active-branch-id": w.north}, json=reason)
    call("resume after that", "POST", f"/orders/{first}/resume")
    call("hold", "POST", f"/orders/{first}/hold", who="doctor", json=reason)
    call("hold again", "POST", f"/orders/{first}/hold", json=reason)
    call("resume bad id", "POST", "/orders/abc/resume")
    call("resume", "POST", f"/orders/{first}/resume")
    call("stop", "POST", f"/orders/{first}/stop", json={"reason": "Course over"})
    call("stop again", "POST", f"/orders/{first}/stop", json=reason)
    call("resume stopped", "POST", f"/orders/{first}/resume")
    call("hold diet", "POST", f"/orders/{diet}/hold", json=reason)
    call("resume diet", "POST", f"/orders/{diet}/resume")
    call("hold high prn", "POST", f"/orders/{high}/hold", json=reason)

    call("prn empty", "POST", f"/orders/{prn}/prn-doses", json={})
    call("prn forbidden", "POST", f"/orders/{prn}/prn-doses", who="reader", json=reason)
    call("prn blank", "POST", f"/orders/{prn}/prn-doses", json={"reason": "  a   "})
    call("prn unknown", "POST", f"/orders/{missing}/prn-doses", json=reason)
    call("prn not prn", "POST", f"/orders/{warfarin}/prn-doses", json=reason)
    call("prn not medicine", "POST", f"/orders/{diet}/prn-doses", json=reason)
    call("prn held", "POST", f"/orders/{high}/prn-doses", json=reason)
    call("prn dose", "POST", f"/orders/{prn}/prn-doses", who="nurse", json=reason)
    call("resume high", "POST", f"/orders/{high}/resume")
    call("prn high dose", "POST", f"/orders/{high}/prn-doses", who="nurse", json=reason)

    # lab: the test list, and orders the lab module made
    def lab_test(name, short, **values):
        made_id = w.alias("T" + uuid.uuid4().hex[:10], name)
        add(engine, "lab_tests", id=made_id, tenantId=t, name=name, shortName=short,
            category="Blood", department="Path", sampleType="EDTA", sampleVolume="2ml",
            containerType="Vial", price=250.5, **values)
        return made_id

    cbc = lab_test("Complete Blood Count", "CBC", fastingRequired=True)
    sugar = lab_test("Blood Sugar", "BS")
    old = lab_test("Blood Old", "BO", isActive=False)
    for q in ("", "?q=b", "?q=blood", "?q=cbc"):
        call(f"tests {q}", "GET", f"/lab/tests{q}")
    call("tests forbidden", "GET", "/lab/tests?q=blood", who="reader")

    def lab_order(name, status, results=(), billed=False, age=10):
        # ends in a letter, so it takes no part in the lab's numbering
        lab_id = w.alias("LAB-" + uuid.uuid4().hex[:10] + "z", f"lab {name}")
        add(engine, "lab_orders", id=lab_id, tenantId=t, patientId=meera, doctorId=w.doctor,
            orderDate=date.today(), status=status)
        item = add(engine, "lab_order_items", orderId=lab_id, testId=name_of, testName=name,
                   shortName=name[:3], status=status)
        for parameter, flag in results:
            add(engine, "lab_result_entries", orderItemId=item, paramName=parameter, value="9",
                unit="g", refRange="1-2", flag=flag)
        at = now - timedelta(minutes=age)  # distinct: the list is ordered by it
        order = add(engine, "ipd_orders", tenantId=t, branchId=w.branch, admissionId=admission,
                    patientId=meera, orderType="Lab", orderedByUserId=w.doctor, orderedAt=at,
                    startAt=at, instruction=name)
        add(engine, "ipd_order_investigations", tenantId=t, orderId=order, labOrderId=lab_id,
            tests=[{"name": name}], clinicalInfo="why")
        if billed:
            bill = add(engine, "ipd_bills", tenantId=t, branchId=w.branch, admissionId=admission,
                       patientId=meera, billNumber=f"IB-{w.tag}", billType="Interim",
                       periodFrom=date.today(), periodTo=date.today(), subtotal=1, taxTotal=0,
                       netAmount=1, patientShare=1, issuedByUserId=w.director, issuedAt=at)
            add(engine, "ipd_charges", tenantId=t, branchId=w.branch, admissionId=admission,
                patientId=meera, chargeType="Lab", sourceType="ipd_lab",
                sourceKey=f"{lab_id}:{name_of}", description="Lab", qty=1, rate=1, amount=1,
                serviceDate=date.today(), status="Billed", billId=bill, postedAt=at)
        return w.alias(order, f"order {name}")

    name_of = lab_test("Haemoglobin", "Hb")
    done = lab_order("Done", "Completed", (("Hb", "Critical"),))
    pending = lab_order("Pending", "Pending", age=11)
    billed = lab_order("Billed", "Pending", billed=True, age=12)
    call("list", "GET", orders, who="reader")
    call("list plain", "GET", f"/admissions/{plain}/orders")
    call("lab hold", "POST", f"/orders/{pending}/hold", json=reason)
    call("lab resume", "POST", f"/orders/{pending}/resume")
    call("lab stop started", "POST", f"/orders/{done}/stop", json=reason)
    call("lab stop billed", "POST", f"/orders/{billed}/stop", json=reason)
    placing(call, w, admission, plain, closed, away, (cbc, sugar, old))
    call.journal()
    doses = run_sql(
        engine, 'SELECT "medicationName", status, "isPrn", "isHighAlert", count(*),'
        ' "doseAmount"::text, notes FROM ipd_medication_administrations WHERE "tenantId" = :t'
        ' GROUP BY "medicationName", status, "isPrn", "isHighAlert", "doseAmount", notes'
        " ORDER BY 1, 2", t=t)
    call.log.append(("doses", 0, call._clean(doses)))
    call.log.append(("pending lab order", 0, pending))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    mine = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    return mine, theirs


def test_same_responses_as_nestjs(results):
    mine, theirs = results
    ours = statuses(mine)
    compared = [entry for entry in theirs if entry[0] != "pending lab order"]
    assert not differences(compared, ours), differences(compared, ours)
    for step in ("search ?q=para", "tests ?q=blood", "list", "list plain"):
        assert ours[step][0] == 200 and ours[step][1]["data"], step
    for step in ("place tds", "instruct", "hold", "resume", "stop", "prn dose",
                 "prn high dose", "lab place", "lab place plain", "lab stop placed"):
        assert ours[step][0] == 201, step


def test_top_up_finishes_a_course(app):  # noqa: F811
    """The hourly job has no route, so only this server is checked."""
    engine = app.state.engine
    client = TestClient(app, raise_server_exceptions=False)
    w = World(engine)
    ward = w.ward("T")
    admission = w.admission(w.patient("Tara"), ward["beds"][0], ward)
    drug = medicine(engine, w.tenant, "Topup")
    headers = scenario.headers(w.clinic, "director")
    order = client.post(
        f"/api/v1/ipd/admissions/{admission}/orders/medication", headers=headers,
        json={"medicineId": drug, "doseAmount": 1, "doseUnit": "mg", "route": "Oral",
              "frequency": "Q6H", "durationDays": 1}).json()["data"]
    assert order["doses"]["pending"] == 4
    run_sql(engine, "UPDATE ipd_medication_administrations SET status = 'Administered'"
                    ' WHERE "orderId" = :o', o=order["id"])
    service.extend_schedules(engine, datetime.utcnow() + timedelta(days=2))
    listed = client.get(f"/api/v1/ipd/admissions/{admission}/orders", headers=headers).json()
    assert listed["data"][0]["status"] == "Completed"
    assert listed["data"][0]["statusHistory"][-1]["byName"] == "System"
