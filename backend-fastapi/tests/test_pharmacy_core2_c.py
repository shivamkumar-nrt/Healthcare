"""Approval PINs, export log, message templates and DPDP routes, against NestJS."""

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_pharmacy_core2_a import journal, seed
from tests.test_pharmacy_core2_b import first_value, other_headers

BASE = "/api/v1/pharmacy"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    s = seed(engine, c)
    t = c["tenant"]
    users = c["users"]
    insert(engine, "user_profiles", userId=users["checker"], firstName="Zed", lastName="Boss")
    insert(engine, "user_profiles", userId=users["director"], firstName="Dee", lastName="Rector")
    insert(engine, "pharmacy_discount_policies", tenantId=t, roleName=" clerk ",
           maxDiscountPercent=5)
    insert(engine, "pharmacy_discount_policies", tenantId=t, roleName="Director",
           maxDiscountPercent=50, requiresApprovalAbovePercent=20)
    insert(engine, "patient_communications", tenantId=t, patientId=s["patient"],
           channel=first_value(engine, "patient_communications_channel_enum"),
           direction=first_value(engine, "patient_communications_direction_enum"),
           title="Refill", body="x" * 300, occurredAt="2026-03-05 10:00:00")
    insert(engine, "patient_wallet_entries", tenantId=t, patientId=s["patient"], amount=10,
           source="top_up", note="n", createdAt="2026-03-01 09:00:00")
    insert(engine, "pharmacy_refill_confirmations", tenantId=t, patientId=s["patient"],
           medicineName="M", tokenHash=f"h-{t}", expiresAt="2027-01-01")
    package = insert(engine, "patient_packages", tenantId=t, patientId=s["patient"],
                     packageName="Glow", sittingsPurchased=3, purchaseDate="2026-01-01",
                     expiryDate="2027-01-01")
    insert(engine, "pharmacy_package_entitlements", tenantId=t, patientPackageId=package,
           medicineId=s["m1"], includedQty=5, claimedQty=1)
    call = Recorder(client, BASE, c, {v: f"<{k}>" for k, v in s.items()})
    stranger = other_headers(other)

    pin = "/discount-approval-pin"
    call("status", "GET", pin)
    for step, value in (("short", "12"), ("letters", "12a4"), ("common", "1234"),
                        ("repeat", "7777"), ("run", "34567"), ("down", "9876")):
        call(f"pin {step}", "POST", pin, json={"pin": value})
    call("pin long", "POST", pin, json={"pin": "1" * 13})
    call("pin none", "POST", pin, json={"x": 1})
    call("pin set", "POST", pin, json={"pin": "73 91"})
    call("pin reset", "POST", pin, json={"pin": "8264"})
    call("pin checker", "POST", pin, who="checker", json={"pin": "5914"})
    call("pin clerk", "POST", pin, who="clerk", json={"pin": "5914"})
    call("status after", "GET", pin)
    for percent in ("0", "3", "10", "30", "60", "abc"):
        call(f"approvers {percent}", "GET", f"/discount-approvers?discountPercent={percent}")
    call("approvers none", "GET", "/discount-approvers")
    call("approvers foreign", "GET", "/discount-approvers?discountPercent=3", who=stranger)

    export = {"kind": "tally", "format": "xml", "dateFrom": "2026-03-01", "dateTo": "2026-03-31",
              "voucherCount": "4", "totalValue": "10.5", "content": "<a/>", "mode": "vouchers"}
    call("export", "POST", "/exports", json=export)
    call("export same", "POST", "/exports", json=export)
    call("export changed", "POST", "/exports", json={**export, "content": "<b/>"})
    call("export gstr", "POST", "/exports", json={
        "kind": "gstr1", "format": "csv", "dateFrom": "2026-03-01", "dateTo": "2026-03-31",
        "voucherCount": 0, "content": "", "branchId": c["branch"]})
    call("export bad", "POST", "/exports", json={"kind": "x", "format": "pdf", "voucherCount": -1,
                                                  "totalValue": "a", "content": 5, "mode": 1,
                                                  "branchId": "b", "z": 1})
    call("export empty", "POST", "/exports", json={})
    call("exports", "GET", "/exports")
    call("exports one", "GET", "/exports?kind=tally&limit=2")
    call("exports bad", "GET", "/exports?kind=x&limit=0")
    call("exports foreign", "GET", "/exports", who=stranger)

    templates = "/message-templates"
    call("templates", "GET", templates)
    wording = {"templateKey": "invoice", "language": "en", "title": " Bill {{invoiceNumber}} ",
               "body": "Hi {{ patientName }}"}
    call("template save", "PUT", templates, json=wording)
    call("template again", "PUT", templates, json={**wording, "body": "Hello {{patientName}}"})
    call("template off", "PUT", templates, json={**wording, "language": "hi", "isActive": False})
    call("template unknown", "PUT", templates, json={**wording, "body": "{{a}} {{b}} {{a}}"})
    call("template one unknown", "PUT", templates, json={**wording, "title": "{{batchNo}}"})
    call("template blank", "PUT", templates, json={**wording, "title": "  "})
    call("template bad", "PUT", templates, json={"templateKey": "x", "language": "fr",
                                                  "title": 1, "isActive": "yes"})
    call("templates after", "GET", templates)
    call("templates foreign", "GET", templates, who=stranger)

    patient = f"/patients/{s['patient']}"
    call("disclosure", "GET", f"{patient}/data-disclosure")
    call("disclosure foreign", "GET", f"{patient}/data-disclosure", who=stranger)
    call("disclosure bad", "GET", "/patients/x/data-disclosure")
    call("erase bad both", "POST", "/patients/x/erase", json={})
    call("erase bad id", "POST", "/patients/x/erase", json={"reason": "r"})
    call("erase blank", "POST", f"{patient}/erase", json={"reason": "  "})
    call("erase foreign", "POST", f"{patient}/erase", who=stranger, json={"reason": "asked"})
    call("erase", "POST", f"{patient}/erase", json={"reason": " asked "})
    call("erase again", "POST", f"{patient}/erase", json={"reason": "asked"})
    call("disclosure after", "GET", f"{patient}/data-disclosure")
    with engine.connect() as conn:
        rows = conn.execute(text('SELECT "customerName", "customerMobile" FROM pharmacy_pos_sales'
                                 ' WHERE "tenantId" = :t'), {"t": t}).all()
    call.note("sales", [list(r) for r in rows])
    journal(engine, call, c)
    return call.log


from sqlalchemy import text  # noqa: E402


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_reaches_the_routes(ours):
    for step in ("status", "pin set", "approvers 3", "export", "exports", "templates",
                 "template save", "disclosure", "erase"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nest(app, ours):
    compare(run, app, ours)
