"""Purchase indents and quotations, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    para = medicine(engine, t, "Para", "M1", purchaseUnitLabel="Strip", unitsPerPurchaseUnit=10)
    amox = medicine(engine, t, "Amox", "M2")
    zinc = medicine(engine, t, "Zinc", "M3")
    acme = insert(engine, "pharmacy_suppliers", tenantId=t, name="Acme", code="S1",
                  contactPerson="A", phone="9876543210", email="a@example.test", address="x")
    beta = insert(engine, "pharmacy_suppliers", tenantId=t, name="Beta", code="S2",
                  contactPerson="B", phone="9876500000", email="b@example.test", address="y")
    insert(engine, "pharmacy_gst_profiles", tenantId=t, legalName="Legal Co", tradeName="Trade",
           gstin="27ABCDE1234F1Z5", stateCode="27", state="MH", city="Pune",
           addressLine="1 Road", pincode="411001")
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    P = "/purchase-indents"

    call("empty", "GET", P)
    for label, body in {
        "empty": {}, "types": {"requiredBy": "x", "notes": 1, "items": "a", "source": "z",
                               "supplierIds": "a", "extra": 1},
        "no items": {"items": [], "supplierIds": [acme, acme, "q"]},
        "bad item": {"items": [{"medicineId": "a", "qty": 0, "notes": 5, "x": 1}, 3]},
        "foreign medicine": {"items": [{"medicineId": missing, "qty": 1}]},
        "foreign supplier": {"items": [{"medicineId": para, "qty": 1}], "supplierIds": [missing]},
    }.items():
        call(f"create {label}", "POST", P, json=body)
    made = call("create", "POST", P, json={
        "items": [{"medicineId": para, "qty": 5, "notes": " n "}, {"medicineId": amox, "qty": 2},
                  {"medicineId": para, "qty": 3}],
        "supplierIds": [acme], "requiredBy": "2027-01-31", "notes": " urgent "})["data"]
    one = made["id"]
    call("list", "GET", P + "?search=PIN&status=Draft&from=2020-01-01&to=2099-01-01")
    call("list faults", "GET", P + "?page=0&limit=500&status=x&from=q&zz=1")
    call("detail", "GET", f"{P}/{one}")
    call("detail bad id", "GET", f"{P}/abc")
    call("detail missing", "GET", f"{P}/{missing}")
    call("pdf", "GET", f"{P}/{one}/request-pdf")
    call("pdf bad both", "GET", f"{P}/abc/request-pdf?quotationId=z")
    call("pdf unknown supplier", "GET", f"{P}/{one}/request-pdf?quotationId={missing}")
    call("update bad id and body", "PUT", f"{P}/abc", json={"items": []})
    call("update bad id", "PUT", f"{P}/abc", json={"items": [{"medicineId": para, "qty": 1}]})
    call("update", "PUT", f"{P}/{one}", json={"items": [
        {"medicineId": para, "qty": 4}, {"medicineId": amox, "qty": 2},
        {"medicineId": zinc, "qty": 1}]})
    call("add none", "POST", f"{P}/{one}/quotations", json={"supplierIds": []})
    call("add same", "POST", f"{P}/{one}/quotations", json={"supplierIds": [acme]})
    added = call("add", "POST", f"{P}/{one}/quotations", json={"supplierIds": [beta]})["data"]
    quotes = {q["supplierName"]: q["id"] for q in added["quotations"]}
    qa, qb = quotes["Acme"], quotes["Beta"]
    items = {i["medicineName"]: i["id"] for i in added["items"]}
    base = f"{P}/{one}/quotations"
    call("order too early", "POST", f"{P}/{one}/purchase-orders",
         json={"orderDate": "2027-01-01", "awards": [
             {"indentItemId": items["Para"], "quotationItemId": missing}]})
    call("close draft", "POST", f"{P}/{one}/close", json={})
    call("send faults", "POST", f"{base}/{qa}/send", json={"channels": ["x", "x"]})
    call("send empty", "POST", f"{base}/abc/send", json={"channels": []})
    call("send channels no settings", "POST", f"{base}/{qa}/send",
         json={"channels": ["email", "whatsapp"]})
    call("send manual", "POST", f"{base}/{qa}/send", json={"channels": ["manual"]})
    call("record faults", "PUT", f"{base}/abc", json={"lines": [], "deliveryDays": 500})
    call("record line faults", "PUT", f"{base}/{qa}", json={"lines": [{"rate": -1, "qty": 1.5}]})
    call("record bad ids", "PUT", f"{P}/a/quotations/b", json={"lines": [
        {"indentItemId": missing, "available": True, "qty": 1, "rate": 1}]})
    call("record not on indent", "PUT", f"{base}/{qa}", json={"lines": [
        {"indentItemId": missing, "available": True, "qty": 1, "rate": 1}]})
    call("record zero rate", "PUT", f"{base}/{qa}", json={"lines": [
        {"indentItemId": items["Para"], "available": True, "qty": 1, "rate": 0}]})
    call("record none available", "PUT", f"{base}/{qa}", json={"lines": [
        {"indentItemId": items["Para"], "available": False, "qty": 0, "rate": 0}]})

    def lines(para_rate, amox_rate, free=0):
        return [{"indentItemId": items["Para"], "available": True, "qty": 4, "rate": para_rate,
                 "gstPercent": 12, "discountPercent": 2.5, "freeQty": free},
                {"indentItemId": items["Amox"], "available": True, "qty": 2, "rate": amox_rate,
                 "remarks": " r "}]

    call("record acme", "PUT", f"{base}/{qa}", json={
        "supplierRef": "AC-1", "deliveryDays": 3, "paymentTerms": "30 days",
        "lines": lines(100.5, 20, 1)})
    call("record beta", "PUT", f"{base}/{qb}", json={"lines": lines(90, 30), "deliveryDays": 1,
                                                     "validUntil": "2027-03-01"})
    call("remove received", "DELETE", f"{base}/{qa}")
    call("send received", "POST", f"{base}/{qa}/send", json={"channels": ["manual"]})
    offers = call("quoted", "GET", f"{P}/{one}")["data"]["items"]
    pick = {(i["medicineName"], o["supplierName"]): o["quotationItemId"]
            for i in offers for o in i["offers"]}

    def award(medicine_, supplier, **extra):
        return {"indentItemId": items[medicine_], "quotationItemId": pick[(medicine_, supplier)],
                **extra}

    orders = f"{P}/{one}/purchase-orders"
    call("order faults", "POST", orders, json={"awards": []})
    call("order needs reason", "POST", orders,
         json={"orderDate": "2027-01-01", "awards": [award("Amox", "Beta")]})
    call("order twice", "POST", orders, json={
        "orderDate": "2027-01-01", "awards": [award("Para", "Acme", reason="x")] * 2})
    call("order wrong offer", "POST", orders, json={
        "orderDate": "2027-01-01", "awards": [
            {"indentItemId": items["Zinc"], "quotationItemId": pick[("Para", "Acme")]}]})
    call("order", "POST", orders, json={"orderDate": "2027-01-01", "awards": [
        award("Para", "Acme", reason="faster"), award("Amox", "Beta", reason="stock")]})
    call("order again", "POST", orders,
         json={"orderDate": "2027-01-01", "awards": [award("Amox", "Beta", reason="y")]})
    call("record ordered", "PUT", f"{base}/{qa}", json={"lines": lines(1, 1)})
    call("decline ordered", "POST", f"{base}/{qa}/decline", json={})
    call("cancel ordered", "POST", f"{P}/{one}/cancel", json={"reason": "no"})
    direct = f"{P}/{one}/direct-order"
    call("direct faults", "POST", direct, json={"lines": [{"unitPrice": 0, "qty": 0}]})
    call("direct not item", "POST", direct, json={
        "supplierId": acme, "orderDate": "2027-01-02",
        "lines": [{"indentItemId": missing, "qty": 1, "unitPrice": 1}]})
    call("direct ordered line", "POST", direct, json={
        "supplierId": acme, "orderDate": "2027-01-02",
        "lines": [{"indentItemId": items["Para"], "qty": 1, "unitPrice": 1}]})
    call("direct foreign supplier", "POST", direct, json={
        "supplierId": missing, "orderDate": "2027-01-02",
        "lines": [{"indentItemId": items["Zinc"], "qty": 1, "unitPrice": 1}]})
    call("direct", "POST", direct, json={
        "supplierId": beta, "orderDate": "2027-01-02", "notes": " now ",
        "lines": [{"indentItemId": items["Zinc"], "qty": 7, "unitPrice": 12.5, "gstPercent": 5}]})

    two = call("create two", "POST", P, json={
        "items": [{"medicineId": zinc, "qty": 2}], "supplierIds": [beta, acme],
        "source": "Reorder"})["data"]
    second = {q["supplierName"]: q["id"] for q in two["quotations"]}
    other = f"{P}/{two['id']}/quotations"
    call("decline", "POST", f"{other}/{second['Acme']}/decline", json={"reason": " busy "})
    call("send declined", "POST", f"{other}/{second['Acme']}/send", json={"channels": ["manual"]})
    call("remove", "DELETE", f"{other}/{second['Beta']}")
    call("remove gone", "DELETE", f"{other}/{second['Beta']}")
    call("remove bad ids", "DELETE", f"{P}/a/quotations/b")
    call("cancel empty", "POST", f"{P}/{two['id']}/cancel", json={"reason": "  "})
    call("cancel faults", "POST", f"{P}/abc/cancel", json={})
    call("cancel", "POST", f"{P}/{two['id']}/cancel", json={"reason": " dup "})
    call("cancel again", "POST", f"{P}/{two['id']}/cancel", json={"reason": "x"})
    call("update cancelled", "PUT", f"{P}/{two['id']}",
         json={"items": [{"medicineId": para, "qty": 1}]})
    three = call("create three", "POST", P,
                 json={"items": [{"medicineId": zinc, "qty": 1}], "supplierIds": [acme]})["data"]
    call("send three", "POST", f"{P}/{three['id']}/quotations/{three['quotations'][0]['id']}/send",
         json={"channels": ["manual"]})
    call("close", "POST", f"{P}/{three['id']}/close", json={"reason": " done "})
    call("list all", "GET", P + "?sortBy=code:ASC&limit=2&page=2")
    call("quotations", "GET", "/purchase-quotations?sortBy=code:ASC")
    call("quotations filtered", "GET",
         f"/purchase-quotations?status=Received&supplierId={acme}&search=acm")
    call("quotations faults", "GET", "/purchase-quotations?status=x&supplierId=1&limit=0")

    call("no permission list", "GET", P, who="nobody")
    call("no permission create", "POST", P, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign detail", "GET", f"{P}/{one}")
    stranger("foreign close", "POST", f"{P}/{one}/close", json={})
    stranger("foreign create", "POST", P, json={"items": [{"medicineId": para, "qty": 1}]})
    stranger("foreign list", "GET", "/purchase-quotations")
    call.raw += stranger.raw

    call.note("orders", [list(map(str, r)) for r in _rows(
        engine, 'SELECT code, subtotal, "gstAmount", "totalAmount", notes, "expectedDelivery",'
                ' status FROM pharmacy_purchase_orders WHERE "tenantId" = :t ORDER BY code', t)])
    call.note("suppliers", [list(map(str, r)) for r in _rows(
        engine, 'SELECT name, "totalOrders", "lastOrderDate" FROM pharmacy_suppliers'
                ' WHERE "tenantId" = :t ORDER BY name', t)])
    call.note("journal", [list(r) for r in _rows(
        engine, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                ' WHERE "tenantId" = :t ORDER BY "createdAt", "entityType", action', t)])
    call.note("messages", [list(map(str, r)) for r in _rows(
        engine, 'SELECT "eventId", channel, status, reason, "recipientMasked"'
                ' FROM pharmacy_message_log WHERE "tenantId" = :t ORDER BY channel', t)])
    return call.log


def _rows(engine, sql, tenant):
    from sqlalchemy import text
    with engine.connect() as c:
        return c.execute(text(sql), {"t": tenant}).all()


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_purchase_indent(results):
    for step in ("list", "detail", "pdf", "quotations", "quoted"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("create", "add", "order", "direct", "cancel", "close", "decline"):
        assert results[step][0] == 201, (step, results[step])
    assert results["no permission list"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
