"""The OTC storefront, staff and patient sides, alone and against NestJS.
Setup: see test_tax_rates.py. No clinic here has a payment gateway and no patient has a phone
or email, so neither server has anything to send."""

import json
import os
import uuid
from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences, director_clinic
from tests.platform_admin import rows, scrub
from tests.test_live_chat import patient_headers
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PLAN = ("pharmacy.inventory.stock", "pharmacy.dispensing.issue")
NOTHING = "01890000-0000-7000-8000-000000000000"
STAFF = "/api/v1/pharmacy/storefront"
PORTAL = "/api/v1/patient-portal/pharmacy"


def run_sql(engine, sql, **params):
    with engine.begin() as c:
        c.execute(text(sql), params)


def one(engine, sql, **params):
    with engine.begin() as c:
        return scenario._one(c, sql, **params)


def clinic_for(engine):
    clinic = director_clinic(engine, "pharmacy.inventory", ("stock",), PLAN)
    with engine.begin() as c:
        c.execute(text(
            'INSERT INTO permissions (slug, permission, "user", feature) SELECT :s, \'issue\','
            " 'tenant', 'pharmacy.dispensing' WHERE NOT EXISTS (SELECT 1 FROM permissions"
            " WHERE slug = :s)"), {"s": "tenant:pharmacy.dispensing:issue"})
        c.execute(text(
            'INSERT INTO role_permissions ("roleId", "permissionId") SELECT u."roleId", p.id FROM'
            " users u, permissions p WHERE u.id = :u AND p.slug = :s"),
            {"u": clinic["users"]["director"], "s": "tenant:pharmacy.dispensing:issue"})
    return clinic


def medicine(engine, tenant, code, name, price, mrp, **columns):
    values = {"tenantId": tenant, "code": code, "name": name, "genericName": f"{name} generic",
              "category": "General", "manufacturer": "Acme", "schedule": "OTC",
              "purchasePrice": 1, "sellingPrice": price, "mrp": mrp, "onlineListed": True,
              **columns}
    return one(engine, "INSERT INTO pharmacy_medicines ("
               + ", ".join(f'"{k}"' for k in values) + ") VALUES ("
               + ", ".join(f":{k}" for k in values) + ")", **values)


def batch(engine, tenant, item, number, expiry, qty, status="Active"):
    return one(engine, 'INSERT INTO pharmacy_medicine_batches ("tenantId", "medicineId",'
                       ' "batchNo", "expiryDate", "stockQty", status) VALUES'
                       " (:t, :m, :n, :e, :q, :s)", t=tenant, m=item, n=number, e=expiry, q=qty,
               s=status)


def patient(engine, name, *clinics):
    made = one(engine, 'INSERT INTO patients ("fullName") VALUES (:n)', n=name)
    for clinic in clinics:
        run_sql(engine, 'INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES'
                        " (:p, :t)", p=made, t=clinic["tenant"])
    return made


def unordered(value):
    """A reservation's items are read without an ORDER BY."""
    if isinstance(value, dict):
        return {k: sorted(map(unordered, v), key=lambda i: i["batchNo"])
                if k == "items" and v and isinstance(v[0], dict) and "batchNo" in v[0]
                else unordered(v) for k, v in value.items()}
    return [unordered(v) for v in value] if isinstance(value, list) else value


def run(client, engine):
    clinic, other = clinic_for(engine), clinic_for(engine)
    tag = uuid.uuid4().hex[:8]
    t, main = clinic["tenant"], clinic["branch"]
    run_sql(engine, "UPDATE tenants SET name = :n WHERE id = :t", n=f"A {tag}", t=t)
    run_sql(engine, "UPDATE tenants SET name = :n WHERE id = :t", n=f"B {tag}",
            t=other["tenant"])
    run_sql(engine, 'INSERT INTO pharmacy_gst_profiles ("tenantId", "legalName", gstin,'
                    " \"stateCode\") VALUES (:t, 'Clinic Ltd', '29ABCDE1234F1Z5', '29')", t=t)
    run_sql(engine, 'INSERT INTO pharmacy_tax_rates ("tenantId", "hsnCode", "ratePercent",'
                    " \"effectiveFrom\") VALUES (:t, '3004', 5, '2020-01-01'),"
                    " (:t, '3004', 40, '2099-01-01')", t=t)
    alpha = medicine(engine, t, "M1", "Alpha", 32, 35, hsnCode="3004", gstPercent=18,
                     strength="500mg", dosageForm="Tablet", packSize="10")
    beta = medicine(engine, t, "M2", "Beta", 10.55, 0, gstPercent=12, onlineListed=False)
    capped = medicine(engine, t, "M3", "Capped", 100, 100, gstPercent=18)
    rx = medicine(engine, t, "M4", "Rx", 50, 60, schedule="Schedule H", onlineListed=False)
    sneaky = medicine(engine, t, "M5", "Sneaky", 20, 25, prescriptionRequired=True)
    idle = medicine(engine, t, "M6", "Idle", 20, 25, isActive=False)
    empty = medicine(engine, t, "M7", "Empty", 20, 25)
    foreign = medicine(engine, other["tenant"], "M1", "Foreign", 20, 25)
    batch(engine, t, alpha, "A-LATE", "2099-06-30", 100)
    batch(engine, t, alpha, "A-SOON", "2098-01-31", 3)
    batch(engine, t, alpha, "A-GONE", "2020-01-31", 500)
    batch(engine, t, alpha, "A-HELD", "2099-01-31", 500, status="Quarantined")
    first_beta = batch(engine, t, beta, "B-1", "2099-06-30", 80)
    batch(engine, t, capped, "C-1", "2099-06-30", 80)
    batch(engine, t, rx, "R-1", "2099-06-30", 80)
    pat = patient(engine, "Pat Patient", clinic)
    sam = patient(engine, "Sam Patient", clinic)
    both = patient(engine, "Both Patient", clinic, other)
    lone = patient(engine, "Lone Patient")

    names = {tag: "<tag>", clinic["slug"]: "<slug>", other["slug"]: "<slug2>"}
    log = []

    def call(step, method, url, who="director", headers=None, ip=None, **kwargs):
        if headers is None:
            headers = scenario.headers(clinic, "director") if who == "director" \
                else patient_headers(who)
        headers = {**headers, "x-forwarded-for": ip or f"{tag}-{step}"}
        response = client.request(method, url, headers=headers, **kwargs)
        body = response.json()
        assert step not in [s for s, *_ in log], step
        log.append((step, response.status_code, scrub(body, names)))
        return body.get("data")

    settings = {"enabled": True, "fulfilmentBranchId": main, "deliveryCharge": "40",
                "freeDeliveryAbove": 500, "minOrderValue": 50.5,
                "serviceablePincodes": ["560001", " 560 002 ", "", "560001"],
                "allowPickup": True, "allowHomeDelivery": True, "holdHours": 48,
                "notes": "  Collect by 8pm "}
    order = {"items": [{"medicineId": alpha, "qty": 5}], "fulfilment": "pickup"}

    call("settings none", "GET", STAFF + "/settings")
    call("store closed", "GET", PORTAL, who=pat)
    call("catalogue closed", "GET", PORTAL + "/catalogue", who=pat)
    call("order closed", "POST", PORTAL + "/orders", who=pat, json=order)
    call("orders none", "GET", PORTAL + "/orders", who=pat)

    for label, body in {
        "empty": {},
        "types": {"enabled": "yes", "deliveryCharge": "x", "minOrderValue": -1, "holdHours": 1.5,
                  "serviceablePincodes": [1, "x" * 13], "allowPickup": 1, "allowHomeDelivery": 0,
                  "notes": 5, "fulfilmentBranchId": "x", "fulfilmentPharmacyId": 1, "zz": 1},
        "limits": {**settings, "deliveryCharge": 100001, "freeDeliveryAbove": 1.234,
                   "holdHours": 721, "serviceablePincodes": ["1"] * 501, "notes": "n" * 1001},
        "pins": {**settings, "serviceablePincodes": ["012345", "abc", "560001"]},
        "branch": {**settings, "fulfilmentBranchId": NOTHING},
        "other branch": {**settings, "fulfilmentBranchId": other["branch"]},
        "counter": {**settings, "fulfilmentPharmacyId": NOTHING},
        "no way": {**settings, "allowPickup": False, "allowHomeDelivery": False},
    }.items():
        call(f"settings {label}", "PUT", STAFF + "/settings", json=body)
    call("settings create", "PUT", STAFF + "/settings", json=settings)
    call("settings get", "GET", STAFF + "/settings")
    call("settings update", "PUT", STAFF + "/settings",
         json={**settings, "freeDeliveryAbove": None, "notes": None, "holdHours": "24"})
    call("settings restore", "PUT", STAFF + "/settings", json=settings)

    call("staff catalogue", "GET", STAFF + "/catalogue")
    call("staff catalogue query", "GET", STAFF + "/catalogue?search=a&sortBy=sellingPrice:DESC"
         "&limit=2&filter.onlineListed=$eq:true")
    call("staff catalogue schedule", "GET", STAFF + "/catalogue?filter.schedule=$in:OTC,x")
    for label, body in {
        "empty": {}, "none": {"medicineIds": [], "listed": True},
        "bad": {"medicineIds": ["x", 1], "listed": "no"},
        "many": {"medicineIds": [NOTHING] * 201, "listed": True},
    }.items():
        call(f"listing {label}", "PATCH", STAFF + "/catalogue", json=body)
    call("listing unknown", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [beta, NOTHING], "listed": True})
    call("listing foreign", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [foreign], "listed": False})
    call("listing rx", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [beta, rx], "listed": True})
    call("listing idle", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [idle], "listed": True})
    call("listing", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [beta, beta], "listed": True})
    call("listing again", "PATCH", STAFF + "/catalogue",
         json={"medicineIds": [beta, alpha], "listed": True})

    call("store", "GET", PORTAL, who=pat)
    call("catalogue", "GET", PORTAL + "/catalogue", who=pat)
    call("catalogue query", "GET",
         PORTAL + "/catalogue?search=alp&sortBy=sellingPrice:DESC&limit=100", who=pat)

    for label, body in {
        "empty": {}, "shape": {"items": "x", "fulfilment": "post", "price": 1},
        "no lines": {"items": [], "fulfilment": "pickup"},
        "many lines": {"items": [{"medicineId": alpha, "qty": 1}] * 26, "fulfilment": "pickup"},
        "line": {"items": [{"medicineId": "x", "qty": 0, "unitPrice": 1}], "fulfilment": "pickup"},
        "delivery fields": {**order, "fulfilment": "delivery", "pincode": "0"},
        "delivery types": {**order, "fulfilment": "delivery", "address": 1, "pincode": 560001},
        "notes": {**order, "notes": "n" * 301},
        "blank address": {**order, "fulfilment": "delivery", "address": " ", "pincode": "560001"},
        "far": {**order, "fulfilment": "delivery", "address": "1 Road", "pincode": "110001"},
        "too many": {"items": [{"medicineId": alpha, "qty": 30}] * 2, "fulfilment": "pickup"},
        "unknown item": {"items": [{"medicineId": NOTHING, "qty": 1}], "fulfilment": "pickup"},
        "foreign item": {"items": [{"medicineId": foreign, "qty": 1}], "fulfilment": "pickup"},
        "rx": {"items": [{"medicineId": rx, "qty": 1}], "fulfilment": "pickup"},
        "flagged": {"items": [{"medicineId": sneaky, "qty": 1}], "fulfilment": "pickup"},
        "idle": {"items": [{"medicineId": idle, "qty": 1}], "fulfilment": "pickup"},
        "out": {"items": [{"medicineId": empty, "qty": 1}], "fulfilment": "pickup"},
        "minimum": {"items": [{"medicineId": alpha, "qty": 1}], "fulfilment": "pickup"},
    }.items():
        call(f"order {label}", "POST", PORTAL + "/orders", who=pat, json=body)
    first = call("order pickup", "POST", PORTAL + "/orders", who=pat,
                 json={**order, "address": 5, "pincode": "zz", "notes": " ring first "})
    second = call("order delivery", "POST", PORTAL + "/orders", who=pat, json={
        "items": [{"medicineId": beta, "qty": "2"}, {"medicineId": capped, "qty": 1},
                  {"medicineId": beta, "qty": 1}],
        "fulfilment": "delivery", "address": " 12, 4th Cross ", "pincode": "560002"})
    call("order only left", "POST", PORTAL + "/orders", who=sam,
         json={"items": [{"medicineId": alpha, "qty": 50}], "fulfilment": "pickup"})
    call("order rest", "POST", PORTAL + "/orders", who=sam,
         json={"items": [{"medicineId": alpha, "qty": 50}], "fulfilment": "pickup"})
    if first:
        held = datetime.fromisoformat(first["holdUntil"].replace("Z", "+00:00"))
        made = datetime.fromisoformat(first["createdAt"].replace("Z", "+00:00"))
        log.append(("hold hours", 0, round((held - made).total_seconds() / 3600)))

    call("my orders", "GET", PORTAL + "/orders", who=pat)
    call("my orders query", "GET", PORTAL + "/orders?limit=1&sortBy=totalAmount:ASC"
         "&filter.fulfilment=$eq:delivery", who=pat)
    call("sam orders", "GET", PORTAL + "/orders", who=sam)
    call("staff orders", "GET", STAFF + "/orders")
    call("staff orders query", "GET", STAFF + "/orders?search=RSV-000002"
         "&filter.reservation.status=$in:Held,Paid")
    call("summary", "GET", STAFF + "/orders/summary")

    cancel = (PORTAL + "/orders/{}/cancel").format
    call("cancel bad id", "POST", cancel("x"), who=pat)
    call("cancel missing", "POST", cancel(NOTHING), who=pat)
    call("cancel other patient", "POST", cancel(first["id"]), who=sam)
    call("cancel", "POST", cancel(first["id"]), who=pat)
    call("cancel again", "POST", cancel(first["id"]), who=pat)
    run_sql(engine, "UPDATE pharmacy_stock_reservations SET \"paymentStatus\" = 'paid',"
                    " status = 'Paid' WHERE \"tenantId\" = :t AND code = 'RSV-000002'", t=t)
    call("cancel paid", "POST", cancel(second["id"]), who=pat)
    call("summary after", "GET", STAFF + "/orders/summary")
    call("orders after", "GET", PORTAL + "/orders", who=pat)
    for attempt in range(11):
        call(f"cancel throttle {attempt}", "POST", cancel(NOTHING), who=sam, ip=f"{tag}-burst")

    # which clinic the patient is at
    host = {"x-tenant-subdomain": other["slug"]}
    call("both default", "GET", PORTAL, who=both)
    call("both by query", "GET", PORTAL + f"?tenantSlug={other['slug'].upper()}", who=both)
    call("both by host", "GET", PORTAL, headers={**patient_headers(both), **host})
    call("both portal host", "GET", PORTAL,
         headers={**patient_headers(both), "x-tenant-subdomain": "patient"})
    call("not my clinic", "GET", PORTAL + f"?tenantSlug={other['slug']}", who=pat)
    call("not my host", "GET", PORTAL, headers={**patient_headers(pat), **host})
    call("bad query slug", "GET", PORTAL + "?tenantSlug=..%2f", who=pat)
    call("no clinic", "GET", PORTAL, who=lone)

    routes = [("GET", PORTAL), ("GET", PORTAL + "/catalogue"), ("POST", PORTAL + "/orders"),
              ("GET", PORTAL + "/orders"), ("POST", cancel(NOTHING))]
    for method, url in routes:
        call(f"staff on {method} {url}", method, url)
        call(f"anonymous {method} {url}", method, url, headers={})
    staff_routes = [("GET", "/settings"), ("PUT", "/settings"), ("GET", "/catalogue"),
                    ("PATCH", "/catalogue"), ("GET", "/orders"), ("GET", "/orders/summary")]
    for method, path in staff_routes:
        call(f"patient on {method} {path}", method, STAFF + path, who=pat)
        call(f"nobody on {method} {path}", method, STAFF + path,
             headers=scenario.headers(clinic, "nobody"))
    call("wrong subdomain", "GET", STAFF + "/settings",
         headers={**scenario.headers(clinic, "director"), "x-tenant-subdomain": other["slug"]})

    # several counters: stock is per counter and the chosen one must be open
    run_sql(engine, 'UPDATE pharmacy_pos_settings SET "enableMultiplePharmacies" = true WHERE'
                    ' "tenantId" = :t', t=t)
    counter = one(engine, 'INSERT INTO pharmacy_locations ("tenantId", name, code, "branchId",'
                          " \"stockMode\") VALUES (:t, 'Front', 'F', :b, 'independent')",
                  t=t, b=main)
    run_sql(engine, 'INSERT INTO pharmacy_stock_balances ("tenantId", "medicineId", "batchId",'
                    " \"locationType\", \"pharmacyId\", \"stockQty\") VALUES"
                    " (:t, :m, :b, 'pharmacy', :p, 9)", t=t, m=beta, b=first_beta, p=counter)
    call("paused store", "GET", PORTAL, who=pat)
    call("paused catalogue", "GET", PORTAL + "/catalogue", who=pat)
    call("paused order", "POST", PORTAL + "/orders", who=pat,
         json={"items": [{"medicineId": beta, "qty": 5}], "fulfilment": "pickup"})
    call("settings need counter", "PUT", STAFF + "/settings", json=settings)
    call("settings with counter", "PUT", STAFF + "/settings",
         json={**settings, "fulfilmentBranchId": None, "fulfilmentPharmacyId": counter})
    call("counter store", "GET", PORTAL, who=pat)
    call("counter catalogue", "GET", PORTAL + "/catalogue", who=pat)
    call("counter staff catalogue", "GET", STAFF + "/catalogue")
    call("counter too many", "POST", PORTAL + "/orders", who=sam,
         json={"items": [{"medicineId": beta, "qty": 10}], "fulfilment": "pickup"})
    call("counter order", "POST", PORTAL + "/orders", who=sam,
         json={"items": [{"medicineId": beta, "qty": 5}], "fulfilment": "pickup"})
    run_sql(engine, 'UPDATE pharmacy_locations SET "isActive" = false WHERE id = :i', i=counter)
    call("settings closed counter", "PUT", STAFF + "/settings",
         json={**settings, "fulfilmentPharmacyId": counter})
    call("closed counter store", "GET", PORTAL, who=pat)
    run_sql(engine, 'UPDATE pharmacy_locations SET "isActive" = true WHERE id = :i', i=counter)
    run_sql(engine, 'UPDATE pharmacy_gst_profiles SET "deletedAt" = now() WHERE "tenantId" = :t',
            t=t)
    call("no billing identity", "POST", PORTAL + "/orders", who=sam,
         json={"items": [{"medicineId": beta, "qty": 1}], "fulfilment": "pickup"})

    stored = lambda label, sql: log.append(
        (label, 0, json.loads(json.dumps(rows(engine, names, sql, t=t), default=str))))
    stored("journal", 'SELECT action::text, "entityType", "actorNamespace"::text, "oldData",'
                      ' "newData" FROM activity_logs WHERE "tenantId" = :t'
                      ' ORDER BY "createdAt", id')
    log[-1] = ("journal", 0, unordered(log[-1][2]))
    stored("reservations", 'SELECT code, status, source, "totalAmount"::text,'
                           ' "paymentStatus", "paymentLinkUrl", "releaseReason", notes,'
                           ' "customerName", "releasedAt" IS NOT NULL,'
                           ' round(extract(epoch FROM "expiresAt" - LOCALTIMESTAMP) / 3600)::int'
                           ' FROM pharmacy_stock_reservations WHERE "tenantId" = :t ORDER BY code')
    stored("held lines", 'SELECT r.code, i."medicineName", i."batchNo", i.qty,'
                         ' i."unitPrice"::text, i.amount::text FROM'
                         ' pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r'
                         ' ON r.id = i."reservationId" WHERE i."tenantId" = :t'
                         " ORDER BY 1, 2, 3")
    stored("orders stored", 'SELECT fulfilment, "deliveryAddress", pincode, subtotal::text,'
                            ' "deliveryCharge"::text, "totalAmount"::text, notes,'
                            ' "cancelledAt" IS NOT NULL, "updatedAt" > "createdAt" FROM'
                            ' pharmacy_online_orders WHERE "tenantId" = :t ORDER BY "createdAt"')
    stored("settings stored", 'SELECT "serviceablePincodes", "updatedAt" > "createdAt", notes,'
                              ' "fulfilmentBranchId" IS NOT NULL FROM'
                              ' pharmacy_storefront_settings WHERE "tenantId" = :t')
    stored("notices", 'SELECT title, message, "actionUrl" FROM notifications WHERE'
                      " \"tenantId\" = :t AND \"entityType\" = 'pharmacy_online_order'"
                      " ORDER BY message")
    return log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_pharmacy_storefront(results):
    for step in ("settings none", "settings create", "settings get", "settings update",
                 "staff catalogue", "listing", "store", "catalogue", "my orders",
                 "staff orders", "summary", "counter catalogue"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("order pickup", "order delivery", "cancel", "counter order"):
        assert results[step][0] == 201, (step, results[step])
    assert results["hold hours"][1] == 48
    assert results["order closed"][0] == 403
    assert results["not my clinic"][0] == 403
    assert results["staff on GET " + PORTAL][0] == 403
    assert results["cancel throttle 10"][0] == 429


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
