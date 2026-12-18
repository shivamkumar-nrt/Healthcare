"""Quarantine run and batch corrections, compared with NestJS."""

import pytest

from tests.pharmacy_core import Calls, add, app_fixture, clinic, compare, new_id, results_of, sql


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    mine, other = clinic(engine), clinic(engine)
    tenant = mine["tenant"]
    medicine = add(engine, "pharmacy_medicines", tenantId=tenant, code="M1", name="Cream",
                   genericName="G", manufacturer="Acme", category="Others", mrp=10,
                   purchasePrice=5, sellingPrice=8)
    base = {"tenantId": tenant, "medicineId": medicine, "mrp": 10, "purchasePrice": 5,
            "sellingPrice": 8, "stockQty": 4}
    good = add(engine, "pharmacy_medicine_batches", batchNo="B1", expiryDate="2029-01-01", **base)
    two = add(engine, "pharmacy_medicine_batches", batchNo="B2", expiryDate="2029-02-01", **base)
    add(engine, "pharmacy_medicine_batches", batchNo="OLD", expiryDate="2020-01-01",
        notes="kept", **base)
    call = Calls(client, mine, {medicine: "<medicine>", good: "<b1>", two: "<b2>"})
    path = "/batch-corrections"

    call("quarantine", "POST", "/expiry/quarantine-run", json={})
    call("quarantine again", "POST", "/expiry/quarantine-run", json={})
    call("rule", "GET", f"{path}/approval-rule")

    def ask(step, **body):
        data = call(step, "POST", path, json=body)
        if data and "id" in data:
            call.names[data["id"]] = f"<{step}>"
            return data["id"]
        return new_id()

    why = {"reasonCode": "Typing error at purchase"}
    call("ask bad", "POST", path, json={"batchId": "x", "expiryDate": "soon", "approveNow": "y",
                                        "reasonCode": "no", "extra": 1})
    ask("other no note", batchId=good, reasonCode="Other", batchNo="Z")
    ask("nothing", batchId=good, **why)
    ask("empty number", batchId=good, batchNo="  ", **why)
    ask("mfg late", batchId=good, mfgDate="2030-01-01", **why)
    ask("number taken", batchId=good, batchNo="b2", **why)
    ask("missing batch", batchId=new_id(), batchNo="Q", **why)
    first = ask("pending", batchId=good, batchNo="B1X", expiryDate="2028-05-05",
                notes=" fix ", **why)
    ask("already waiting", batchId=good, batchNo="B1Y", **why)
    call("approve", "POST", f"{path}/{first}/decide", json={"approve": True})
    call("approve again", "POST", f"{path}/{first}/decide", json={"approve": True})
    second = ask("second", batchId=two, batchNo="B2X", **why)
    call("refuse", "POST", f"{path}/{second}/decide", json={"approve": False, "reason": " no "})
    ask("apply now", batchId=two, expiryDate="2020-02-02", approveNow=True, **why)
    third = ask("third", batchId=two, batchNo="B2Z", **why)
    sql(engine, 'UPDATE pharmacy_medicine_batches SET "batchNo" = :n WHERE id = :i', n="moved",
        i=two)
    call("changed since", "POST", f"{path}/{third}/decide", json={"approve": True})
    call("decide missing", "POST", f"{path}/{new_id()}/decide", json={"approve": True})
    call("decide bad both", "POST", f"{path}/x/decide", json={"approve": "y"})
    call("list", "GET", path)
    call("list filtered", "GET", f"{path}?status=Approved&batchId={good}&medicineId={medicine}")
    call("list bad", "GET", f"{path}?status=x&batchId=y&q=1")

    sql(engine, "UPDATE roles SET scope = 'pharmacy' WHERE \"tenantId\" = :t", t=tenant)
    call("rule shared", "GET", f"{path}/approval-rule")

    call("foreign list", "GET", path, clinic=other)
    call("foreign ask", "POST", path, clinic=other, json={"batchId": good, "batchNo": "F", **why})
    call("foreign decide", "POST", f"{path}/{third}/decide", clinic=other,
         json={"approve": True})
    call("foreign quarantine", "POST", "/expiry/quarantine-run", clinic=other, json={})
    for step, method, where in (("nobody list", "GET", path), ("reader ask", "POST", path),
                                ("nobody rule", "GET", f"{path}/approval-rule"),
                                ("nobody run", "POST", "/expiry/quarantine-run")):
        call(step, method, where, who="nobody", json={})
    call.rows(engine, "batch rows", 'SELECT "batchNo", "expiryDate", "mfgDate", status::text,'
              ' notes FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
              ' ORDER BY "batchNo", "expiryDate", notes')
    call.rows(engine, "medicine rows", 'SELECT "batchNo", "expiryDate", status::text'
              ' FROM pharmacy_medicines WHERE "tenantId" = :t')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_corrections(ours):
    for step in ("quarantine", "pending", "approve", "refuse", "apply now", "third"):
        assert ours[step][0] == 201, (step, ours[step])
    assert ours["list"][0] == 200
    assert ours["nobody list"][0] == 403


def test_corrections_match_nest(app, ours):
    compare(run, app, ours)
