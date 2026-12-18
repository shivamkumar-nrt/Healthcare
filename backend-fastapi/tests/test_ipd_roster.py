"""Parity of the nurse roster, on-duty list and station stock."""

import os
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, medicine, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    call = Ipd(client, w)
    a = w.ward("A", beds=3)
    b = w.ward("B", beds=1)
    n = w.ward("N", branch=w.north)
    nurse = w.user("nurse", "Nurse", "Nina", "Nurse")
    sister = w.user("nurse2", "Nurse", "Sara", "Sister")
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    w.user("manager", "Manager", "Mo", "Manager", slugs=["tenant:ipd.roster:manage"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    north = {**scenario.headers(w.clinic, "director"), "x-active-branch-id": w.north}
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())
    local_now = datetime.utcnow() + timedelta(hours=5, minutes=30)
    today = local_now.date()
    day = lambda n: (today + timedelta(days=n)).isoformat()

    def assign(step, who="director", ward=a, nurse_id=nurse, date=None, shift="Morning", **extra):
        return call(step, "POST", "/roster", who=who, json={
            "wardId": ward["ward"], "nurseUserId": nurse_id, "shiftDate": date or day(1),
            "shift": shift, **extra})

    call("roster empty", "GET", "/roster")
    call("roster forbidden", "GET", "/roster", who="nobody")
    call("roster foreign", "GET", "/roster", who=foreign)
    call("assign forbidden", "POST", "/roster", who="reader", json={})
    call("assign empty", "POST", "/roster", json={})
    call("assign bad", "POST", "/roster", json={
        "wardId": "1", "nurseUserId": 2, "shiftDate": "soon", "shift": "Day", "dutyRole": "Boss",
        "note": "n" * 301, "extra": 1})
    call("assign unknown ward", "POST", "/roster", json={
        "wardId": missing, "nurseUserId": nurse, "shiftDate": day(1), "shift": "Night"})
    assign("assign impossible date", date="2026-02-30")
    assign("assign unknown nurse", nurse_id=missing)
    assign("assign other branch", who="local", ward=n, date=day(7))
    first = assign("assign", who="manager", dutyRole="Incharge", note="keys")["data"]
    assign("assign again")
    assign("assign clash same time", ward=b)
    assign("assign evening", shift="Evening")
    assign("assign night", shift="Night")
    assign("assign morning after night", date=day(2))
    assign("assign night before", nurse_id=sister, date=day(3), shift="Morning")
    assign("assign night clash", nurse_id=sister, date=day(2), shift="Night")
    assign("assign evening after", nurse_id=sister, date=day(3), shift="Evening", dutyRole=None)
    away = assign("assign north", ward=n, nurse_id=sister, date=day(5))["data"]
    call("roster one day", "GET", f"/roster?from={day(1)}", who="manager")
    call("roster week", "GET", f"/roster?from={day(1)}&to={day(5)}", who="reader")
    call("roster ward", "GET", f"/roster?wardId={a['ward']}&from={day(1)}&to={day(3)}")
    call("roster blank ward", "GET", f"/roster?wardId=&from={day(1)}")
    call("roster bad ward", "GET", "/roster?wardId=abc")
    call("roster north active", "GET", f"/roster?from={day(1)}&to={day(5)}", who=north)
    call("roster local", "GET", f"/roster?from={day(1)}&to={day(5)}", who="local")
    call("roster bad from", "GET", "/roster?from=today")
    call("roster blank from", "GET", "/roster?from=")
    call("roster bad day", "GET", "/roster?from=2026-02-30")
    call("roster backwards", "GET", f"/roster?from={day(2)}&to={day(1)}")
    call("roster too long", "GET", f"/roster?from={day(0)}&to={day(62)}")
    call("roster longest", "GET", f"/roster?from={day(10)}&to={day(71)}")
    call("roster only to", "GET", f"/roster?to={day(1)}")

    # NestJS takes any user id, another clinic's included, and answers with their name.
    other = World(engine)
    w.alias(other.doctor, "another clinic's user")
    assign("assign other clinic's user", nurse_id=other.doctor, date=day(20))
    off = f"/roster/{first['id']}"
    call("off forbidden", "DELETE", off, who="reader")
    call("off bad id", "DELETE", "/roster/abc")
    call("off unknown", "DELETE", f"/roster/{missing}")
    call("off other branch", "DELETE", f"/roster/{away['id']}", who="local")
    call("off", "DELETE", off, who="manager")
    call("off again", "DELETE", off)

    # -- on duty now: everyone on every shift of yesterday and today
    meera = w.patient("Meera")
    admission = w.admission(meera, a["beds"][0], a)
    for offset in (-1, 0):
        for index, shift in enumerate(("Morning", "Evening", "Night")):
            add(engine, "ipd_nurse_shifts", tenantId=w.tenant, branchId=w.branch,
                wardId=a["ward"], nurseUserId=nurse if index else sister,
                shiftDate=day(offset), shift=shift, dutyRole="Staff", assignedByUserId=w.director)
    for shift in ("Morning", "Evening", "Night"):
        add(engine, "ipd_handovers", tenantId=w.tenant, branchId=w.branch, admissionId=admission,
            patientId=meera, shift=shift, fromUserId=nurse, situation="s",
            handedOverAt=datetime.utcnow().replace(microsecond=0))
    duty = f"/wards/{a['ward']}/on-duty"
    call("on duty", "GET", duty, who="reader")
    call("on duty empty", "GET", f"/wards/{b['ward']}/on-duty", who="manager")
    call("on duty forbidden", "GET", duty, who="nobody")
    call("on duty bad id", "GET", "/wards/abc/on-duty")
    call("on duty unknown", "GET", f"/wards/{missing}/on-duty")
    call("on duty other branch", "GET", f"/wards/{n['ward']}/on-duty", who="reader")

    # -- station stock
    stock = f"/wards/{a['ward']}/station-stock"
    call("stock no store", "GET", stock)
    store = w.alias(add(engine, "pharmacy_department_stores", tenantId=w.tenant, name="Station A",
                        code="S" + w.tag, branchId=w.branch, wardId=a["ward"]), "store")

    def balance(name, quantity, level):
        item = w.alias(medicine(engine, w.tenant, name), name)
        batch = add(engine, "pharmacy_medicine_batches", tenantId=w.tenant, medicineId=item,
                    batchNo=name + w.tag, expiryDate="2030-01-01")
        add(engine, "pharmacy_stock_balances", tenantId=w.tenant, medicineId=item, batchId=batch,
            locationType="DEPARTMENT", departmentStoreId=store, stockQty=quantity,
            reorderLevel=level)

    balance("Zinc", 5, 10)
    balance("Aspirin", 50, 10)
    balance("Gauze", 3, None)
    balance("Empty", 0, None)
    balance("Out", 0, 0)
    call("stock", "GET", stock, who="reader")
    call("stock forbidden", "GET", stock, who="manager")
    call("stock bad id", "GET", "/wards/abc/station-stock")
    call("stock unknown", "GET", f"/wards/{missing}/station-stock")

    call.log.append(("tables", 0, call._clean(run_sql(
        engine, 'SELECT shift, "dutyRole", note, "deletedAt" IS NULL FROM ipd_nurse_shifts'
        ' WHERE "tenantId" = :t ORDER BY "shiftDate", shift, "dutyRole", note', t=w.tenant))))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_roster(results):
    for step in ("roster week", "roster ward", "on duty", "stock", "off"):
        assert results[step][0] == 200, (step, results[step])
    assert results["assign"][0] == 201, results["assign"]
    assert results["assign other clinic's user"][1]["data"]["nurseName"] == "Asha Rao"
    assert results["roster week"][1]["data"]["shifts"]
    assert results["on duty"][1]["data"]["nurses"]
    assert len(results["stock"][1]["data"]["lines"]) == 4


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
