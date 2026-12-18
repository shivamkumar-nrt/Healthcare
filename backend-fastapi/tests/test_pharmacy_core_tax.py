"""HSN, valuation, tax rates and GST profiles, compared with NestJS."""

import pytest

from tests.pharmacy_core import Calls, add, app_fixture, clinic, compare, new_id, results_of, sql


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    mine, other = clinic(engine), clinic(engine)
    tenant, branch = mine["tenant"], mine["branch"]
    second = add(engine, "branches", tenantId=tenant, name="Second", code="B2")
    sql(engine, 'UPDATE branches SET state = :s WHERE "tenantId" = :t', s="Gujarat", t=tenant)
    base = {"tenantId": tenant, "genericName": "G", "manufacturer": "Acme", "category": "Others",
            "mrp": 100, "purchasePrice": 50, "sellingPrice": 90}
    one = add(engine, "pharmacy_medicines", code="M1", name="Cream", hsnCode="3004",
              gstPercent=18, **base)
    two = add(engine, "pharmacy_medicines", code="M2", name="balm", hsnCode="12",
              gstPercent=5, **base)
    batch = {"tenantId": tenant, "expiryDate": "2029-01-01", "mrp": 100, "sellingPrice": 90}
    for medicine, number, quantity, cost, received in (
            (one, "A", 10, 40, "2026-01-01 10:00"), (one, "B", 5, 0, "2026-02-01 10:00"),
            (two, "C", 3, 7.5, "2026-03-01 10:00")):
        add(engine, "pharmacy_medicine_batches", medicineId=medicine, batchNo=number,
            stockQty=quantity, purchasePrice=cost, receivedAt=received, **batch)
    call = Calls(client, mine, {one: "<one>", two: "<two>", second: "<second>"})

    call("hsn all", "GET", "/hsn-codes")
    for code in ("3004", "30049099", "12", "abcd", "99999", "9999"):
        call(f"hsn {code}", "GET", f"/hsn-codes?code={code}")
    call("hsn bad", "GET", "/hsn-codes?code=123456789012345678901&x=1")
    call("audit", "GET", "/reports/hsn-audit")
    call("valuation", "GET", "/reports/stock-valuation")
    call("valuation category", "GET", "/reports/stock-valuation?category=Nothing")
    call("valuation bad", "GET", "/reports/stock-valuation?pharmacyId=x&z=1")
    call("valuation reader", "GET", "/reports/stock-valuation", who="reader")

    def rate(step, **body):
        data = call(step, "POST", "/tax-rates", json=body)
        if data and "id" in data:
            call.names[data["id"]] = f"<{step}>"
            return data["id"]
        return new_id()

    call("rate bad", "POST", "/tax-rates", json={"ratePercent": 101, "cessPercent": -1,
                                                 "isExempt": "no", "effectiveFrom": "x", "q": 1})
    first = rate("rate", hsnCode=" 3004 ", ratePercent=12, effectiveFrom="2025-04-01",
                 description=" Medicines ", notes=" ")
    rate("rate newer", hsnCode="3004", ratePercent=5.5, cessPercent=1, isExempt=False,
         effectiveFrom="2026-04-01")
    rate("rate future", hsnCode="3004", ratePercent=18, effectiveFrom="2099-04-01")
    rate("rate other", hsnCode="3304", ratePercent=18, effectiveFrom="2026-01-01T00:00:00Z")
    rate("rate duplicate", hsnCode="3004", ratePercent=12, effectiveFrom="2025-04-01")
    rate("rate blank", hsnCode="  ", ratePercent=1, effectiveFrom="2025-04-01")
    call("rate update", "PUT", f"/tax-rates/{first}",
         json={"isActive": False, "description": "", "notes": " n "})
    call("rate update missing", "PUT", f"/tax-rates/{new_id()}", json={})
    call("rate update bad both", "PUT", "/tax-rates/x", json={"isActive": "y"})
    call("rates", "GET", "/tax-rates")
    call("rates all", "GET", "/tax-rates?includeInactive=1&hsnCode=3004")
    call("rates as of", "GET", "/tax-rates?asOf=2026-05-01")
    call("rates bad", "GET", "/tax-rates?asOf=soon&hsnCode=123456789012345678901")

    put = "/gst-profile"
    call("profile none", "GET", put)
    call("profile bad", "PUT", put, json={"gstin": "x", "stateCode": "1", "cin": 5, "upiId": "a",
                                          "hsnDigits": 9, "deliveryChargeGstPercent": 3,
                                          "isActive": "y", "branchId": "z"})
    call("profile second", "PUT", put, json={
        "branchId": second, "legalName": " Second Co ", "gstin": "24AADCS3124K1ZN",
        "invoicePrefix": "s", "deliveryChargeGstPercent": "18", "hsnDigits": "6"})
    call("profile same state", "GET", f"{put}?branchId={branch}")
    call("profile clinic", "PUT", put, json={"legalName": "Main Co", "city": "Surat",
                                             "addressLine": "Old road",
                                             "cin": "l24230gj1993plc019050"})
    sql(engine, 'UPDATE branches SET street = :s, zip = :z WHERE id = :b', s=" New street ",
        z="395001", b=branch)
    call("profile fallback", "GET", f"{put}?branchId={branch}")
    call("profile own", "GET", f"{put}?branchId={second}")
    call("profile default", "GET", put)
    call("profile again", "PUT", put, json={"branchId": second, "legalName": "Second Ltd"})
    call("profile foreign branch", "PUT", put,
         json={"branchId": other["branch"], "legalName": "x"})
    call("profiles", "GET", "/gst-profiles")
    call("profile bad query", "GET", f"{put}?branchId=x")

    for step, path in (("foreign audit", "/reports/hsn-audit"), ("foreign rates", "/tax-rates"),
                       ("foreign valuation", "/reports/stock-valuation"),
                       ("foreign profiles", "/gst-profiles"), ("foreign profile", put)):
        call(step, "GET", path, clinic=other)
    call("foreign rate update", "PUT", f"/tax-rates/{first}", clinic=other, json={})
    for step, method, path in (("nobody hsn", "GET", "/hsn-codes"),
                               ("nobody rates", "GET", "/tax-rates"),
                               ("reader rate", "POST", "/tax-rates"),
                               ("nobody profile", "PUT", put),
                               ("nobody profiles", "GET", "/gst-profiles")):
        call(step, method, path, who="nobody", json={})
    call.rows(engine, "rate rows", 'SELECT "hsnCode", "ratePercent", "effectiveFrom", "isActive",'
              ' notes, description FROM pharmacy_tax_rates WHERE "tenantId" = :t'
              ' ORDER BY "createdAt", id')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_tax(ours):
    for step in ("hsn all", "audit", "valuation", "rate", "rates", "rate update",
                 "profile second", "profile clinic", "profiles", "profile fallback"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["nobody profiles"][0] == 403


def test_tax_matches_nest(app, ours):
    compare(run, app, ours)
