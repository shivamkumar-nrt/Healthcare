"""Parity of the package master and the package on a stay.

apply and remove post charges through ipd_billing.
"""

import os
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    call = Ipd(client, w)
    a = w.ward("A", beds=5)
    n = w.ward("N", branch=w.north)
    meera = w.patient("Meera")
    admission = w.admission(meera, a["beds"][0], a)
    kiran = w.patient("Kiran")
    second = w.admission(kiran, a["beds"][1], a)
    omar = w.patient("Omar")
    billed_stay = w.admission(omar, a["beds"][2], a)
    away = w.admission(w.patient("Noor"), n["beds"][0], n, branch=w.north)
    add(engine, "ipd_tariffs", tenantId=w.tenant, chargeType="Nursing", ratePerDay=300,
        gstPercent=0)
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.billing:read"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())
    master = "/billing/packages"

    call("list empty", "GET", master)
    call("list forbidden", "GET", master, who="nobody")
    call("list foreign", "GET", master, who=foreign)
    call("list bad query", "GET", f"{master}?extra=1")
    call("save forbidden", "PUT", master, who="reader", json={})
    call("save empty", "PUT", master, json={})
    call("save bad", "PUT", master, json={
        "id": "x", "code": 4, "name": "ab", "description": 5, "price": "abc",
        "gstPercent": 101, "includedDays": 1.5, "includedChargeTypes": "Bed",
        "branchId": "y", "isActive": "yes", "extra": 1})
    call("save bad limits", "PUT", master, json={
        "code": "c" * 31, "name": "n" * 151, "description": "d" * 1001, "price": 0.5,
        "gstPercent": -1, "includedDays": "", "includedChargeTypes": []})
    call("save bad many", "PUT", master, json={
        "code": "AB", "name": "Abc", "price": 100.555, "includedDays": 366,
        "includedChargeTypes": ["Nope"] * 10})
    good = {"code": " nvd-1 ", "name": " Normal delivery ", "description": "  ",
            "price": "4000", "gstPercent": 5, "includedDays": 2,
            "includedChargeTypes": ["Bed", "Nursing", "Lab"]}
    call("save code", "PUT", master, json={**good, "code": "-a b"})
    call("save blank name", "PUT", master, json={**good, "name": "  a   "})
    call("save twice listed", "PUT", master,
         json={**good, "includedChargeTypes": ["Bed", "Bed"]})
    call("save unknown branch", "PUT", master, json={**good, "branchId": missing})
    call("save other branch", "PUT", master, who="local", json={**good, "branchId": w.north})
    call("save unknown id", "PUT", master, json={**good, "id": missing})
    first = w.alias(call("create", "PUT", master, json=good)["data"]["id"], "package")
    call("duplicate code", "PUT", master, json=good)
    north = w.alias(call("create north", "PUT", master, json={
        "code": "NORTH", "name": "North only", "price": 100, "includedDays": None,
        "includedChargeTypes": ["Other"], "branchId": w.north, "gstPercent": None,
        "description": None})["data"]["id"], "north package")
    retired = w.alias(call("create old", "PUT", master, json={
        "code": "OLD", "name": "Zeta old", "price": 10.5,
        "includedChargeTypes": ["Other"]})["data"]["id"], "old package")
    call("update", "PUT", master, json={
        **good, "id": first, "description": " Two nights ", "isActive": True})
    call("update null active", "PUT", master, json={**good, "id": first, "isActive": None})
    call("retire forbidden", "POST", f"{master}/{retired}/retire", who="reader")
    call("retire bad id", "POST", f"{master}/abc/retire")
    call("retire unknown", "POST", f"{master}/{missing}/retire")
    call("retire", "POST", f"{master}/{retired}/retire")
    call("list", "GET", master)
    call("list all", "GET", f"{master}?all=true")
    call("list all no", "GET", f"{master}?all=1", who="reader")

    path = f"/admissions/{admission}/package"
    apply = {"packageId": first}
    call("stay none", "GET", path)
    call("stay forbidden", "GET", path, who="nobody")
    call("stay bad id", "GET", "/admissions/abc/package")
    call("stay unknown", "GET", f"/admissions/{missing}/package")
    call("stay other branch", "GET", f"/admissions/{away}/package", who="local")
    call("apply forbidden", "POST", path, who="reader", json=apply)
    call("apply empty", "POST", path, json={})
    call("apply bad", "POST", path, json={"packageId": "1", "extra": 2})
    call("apply bad id", "POST", "/admissions/abc/package", json=apply)
    call("apply bad id and body", "POST", "/admissions/abc/package", json={})
    call("apply unknown stay", "POST", f"/admissions/{missing}/package", json=apply)
    call("apply other branch", "POST", f"/admissions/{away}/package", who="local", json=apply)
    call("apply unknown", "POST", path, json={"packageId": missing})
    call("apply retired", "POST", path, json={"packageId": retired})
    call("apply wrong branch", "POST", path, json={"packageId": north})
    call("remove none", "POST", f"{path}/remove", json={"reason": "Changed plan"})

    today = date.today()

    def charge(stay, patient, kind, amount, tax=0, **more):
        return add(engine, "ipd_charges", tenantId=w.tenant, branchId=w.branch, admissionId=stay,
                   patientId=patient, chargeType=kind, description=f"{kind} item", qty=1,
                   rate=amount, gstPercent=0, amount=amount, taxAmount=tax,
                   serviceDate=more.pop("serviceDate", today), postedAt=datetime.utcnow().replace(microsecond=0), **more)

    charge(admission, meera, "Lab", 5000, 250)
    charge(admission, meera, "Pharmacy", 700)
    call("apply", "POST", path, json=apply)
    call("apply twice", "POST", path, json=apply)
    call("stay", "GET", path, who="reader")
    call("list used", "GET", master)
    call("remove forbidden", "POST", f"{path}/remove", who="reader", json={})
    call("remove empty", "POST", f"{path}/remove", json={})
    call("remove long", "POST", f"{path}/remove", json={"reason": "r" * 501, "x": 1})
    call("remove bad id and body", "POST", "/admissions/abc/package/remove", json={})
    call("remove blank", "POST", f"{path}/remove", json={"reason": "  ab    "})
    call("remove", "POST", f"{path}/remove", json={"reason": "  Changed plan  "})
    call("remove again", "POST", f"{path}/remove", json={"reason": "Changed plan"})
    call("history", "GET", path)
    # NestJS fails to post the cover lines a second time, after saving the package.
    call("apply again", "POST", path, json=apply)
    call("stay after apply again", "GET", path)

    def bill(stay, patient, number, kind="Interim"):
        return add(engine, "ipd_bills", tenantId=w.tenant, branchId=w.branch, admissionId=stay,
                   patientId=patient, billNumber=number, billType=kind, periodFrom=today,
                   periodTo=today, subtotal=100, taxTotal=0, netAmount=100, patientShare=100,
                   issuedByUserId=w.director,
                   issuedAt=datetime.utcnow().replace(microsecond=0) - timedelta(minutes=1))

    interim = bill(billed_stay, omar, f"IB-{w.tag}")
    charge(billed_stay, omar, "Lab", 100, status="Billed", billId=interim,
           serviceDate=today - timedelta(days=3))
    third = f"/admissions/{billed_stay}/package"
    call("apply billed", "POST", third, json=apply)

    run_sql(engine, "UPDATE ipd_charges SET status = 'Billed', \"billId\" = :b WHERE"
            " \"admissionId\" = :a AND \"sourceType\" = 'ipd_package' AND \"chargeType\" ="
            " 'Package'", a=admission, b=bill(admission, meera, f"IB2-{w.tag}"))
    call("locked by billed line", "GET", path)
    call("remove billed", "POST", f"{path}/remove", json={"reason": "Changed plan"})
    bill(admission, meera, f"FB-{w.tag}", "Final")
    call("locked by final", "GET", path)
    call("remove final", "POST", f"{path}/remove", json={"reason": "Changed plan"})
    bill(second, kiran, f"FB2-{w.tag}", "Final")
    call("apply final", "POST", f"/admissions/{second}/package", json=apply)
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    mine = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    return mine, theirs


def test_same_responses_as_nestjs(results):
    mine, theirs = results
    done = statuses(mine)
    assert not differences(theirs, done), differences(theirs, done)
    assert [done[s][0] for s in ("create", "list", "stay", "apply", "remove", "retire")] == [
        201 if s in ("apply", "remove", "retire") else 200
        for s in ("create", "list", "stay", "apply", "remove", "retire")]
    assert done["apply billed"][0] == 409 and done["apply final"][0] == 409
    assert done["remove billed"][0] == 409 and done["remove final"][0] == 409
