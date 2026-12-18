"""H1 register and discount policies, compared with NestJS."""

import pytest

from tests import scenario
from tests.pharmacy_core import Calls, add, app_fixture, clinic, compare, new_id, results_of


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    mine, other = clinic(engine), clinic(engine)
    tenant = mine["tenant"]
    medicine = add(engine, "pharmacy_medicines", tenantId=tenant, code="M1", name="Cream",
                   genericName="G", manufacturer="Acme", category="Others", mrp=10,
                   purchasePrice=5, sellingPrice=8, unitsPerPurchaseUnit=15)
    for serial, date in ((2, "2026-03-01"), (1, "2026-03-01"), (3, "2026-05-01")):
        add(engine, "pharmacy_schedule_h1_register", tenantId=tenant, medicineId=medicine,
            serialNo=serial, entryDate=date, medicineName="Cream", quantity=serial, schedule="H1", dispensedByUserId=new_id(),
            patientName="P", prescriberName="Dr", batchNo="B1", saleId=new_id(),
            )
    call = Calls(client, mine, {medicine: "<medicine>"})

    me = scenario.headers(mine, "director", role="Director")
    call("h1", "GET", "/h1-register")
    call("h1 filtered", "GET", f"/h1-register?dateFrom=2026-04-01&dateTo=2026-06-01"
                               f"&medicineId={medicine}")
    call("h1 bad", "GET", "/h1-register?dateFrom=x&dateTo=y&medicineId=z&q=1")

    put = "/discount-policies"
    call("policy bad", "PUT", put, json={"maxDiscountPercent": 101, "x": 1,
                                         "requiresApprovalAbovePercent": "5", "isActive": 1})
    call("policy", "PUT", put, json={"roleName": "  Cashier ", "maxDiscountPercent": 10})
    call("policy own", "PUT", put, json={"roleName": "director", "maxDiscountPercent": 15.5,
                                         "requiresApprovalAbovePercent": 5})
    call("mine one", "GET", f"{put}/mine", headers=me)
    call("policy own upper", "PUT", put, json={"roleName": "DIRECTOR", "maxDiscountPercent": 7,
                                               "requiresApprovalAbovePercent": 3})
    call("mine two", "GET", f"{put}/mine", headers=me)
    call("mine no role", "GET", f"{put}/mine")
    call("policy again", "PUT", put, json={"roleName": "Cashier", "maxDiscountPercent": 20,
                                           "isActive": False})
    call("policy same", "PUT", put, json={"roleName": "Cashier", "maxDiscountPercent": 20})
    call("policies", "GET", put)
    call("roles", "GET", f"{put}/roles")
    call("mine reader", "GET", f"{put}/mine", who="reader")

    call("foreign policies", "GET", put, clinic=other)
    call("foreign h1", "GET", "/h1-register", clinic=other)
    call("nobody h1", "GET", "/h1-register", who="nobody")
    call("nobody put", "PUT", put, who="nobody", json={})
    call("nobody mine", "GET", f"{put}/mine", who="nobody")
    return call.log


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_compliance(ours):
    for step in ("h1", "policy", "policy own", "mine one", "mine two", "policies", "roles"):
        assert ours[step][0] == 200, (step, ours[step])
    assert len(ours["h1"][1]["data"]) == 3
    assert ours["nobody h1"][0] == 403


def test_compliance_matches_nest(app, ours):
    compare(run, app, ours)
