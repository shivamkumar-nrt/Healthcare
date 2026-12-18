"""Routes 1-10 of TenantPharmacyController, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    t, branch = clinic["tenant"], clinic["branch"]
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=t, code="SUP-1", name="Acme Pharma")
    call = core.Calls(client, clinic, {supplier: "<supplier>"})
    base = {"name": " Paracetamol 500 ", "genericName": "Paracetamol", "category": "Tablet",
            "manufacturer": "Cipla  Ltd", "batchNo": "B1", "expiryDate": "2031-12-31",
            "mfgDate": "2026-01-01", "mrp": 35.5, "purchasePrice": 18, "stockQty": 40,
            "minStockLevel": 50, "strength": "500mg", "supplierId": supplier,
            "salesUnitLabel": "tablet", "purchaseUnitLabel": "strip", "unitsPerPurchaseUnit": 10,
            "barcode": "890100", "gstPercent": 12, "ptr": 20.25}

    call("empty list", "GET", "/medicines")
    call("empty summary", "GET", "/medicines/summary")
    call("empty facets", "GET", "/medicines/facets")
    call("empty company", "GET", "/stock/company-wise")
    first = call("create", "POST", "/medicines", json=base)
    second = call("create no stock", "POST", "/medicines",
                  json={"name": "Cetirizine", "manufacturer": "Sun", "isNarcotic": True})
    call("create expired", "POST", "/medicines", json={
        "name": "Old", "manufacturer": "Sun", "batchNo": "O1", "expiryDate": "2020-01-01",
        "stockQty": 3, "mrp": 10, "category": "Syrup", "composition": "Para, Cet"})
    for label, body in {
        "empty": {}, "types": {
            "name": 1, "genericName": 2, "manufacturer": 3, "unitsPerPurchaseUnit": 0,
            "purchaseUnitsPerCase": 1.5, "mrp": -1, "purchasePrice": "4", "stockQty": "x",
            "warehouseId": "z", "isAntibiotic": "y", "taxType": "No", "ptr": 1.234,
            "discountCapPercent": 101, "expiryDate": "soon", "supplierId": 4, "isActive": 1},
        "long": {"name": "a", "manufacturer": "m" * 256, "hsnCode": "h" * 21},
        "unknown": {**base, "zzz": 1},
    }.items():
        call(f"validation {label}", "POST", "/medicines", json=body)
    for label, change in {
        "duplicate": {}, "duplicate barcode": {"name": "Other"},
        "bad supplier": {"name": "S", "supplierId": core.new_id()},
        "bad hsn": {"name": "H", "barcode": "x", "hsnCode": "12345"},
        "stock without batch": {"name": "N", "barcode": "n", "batchNo": "  "},
        "batch without expiry": {"name": "E", "barcode": "e", "expiryDate": None},
        "expiry without batch": {"name": "F", "barcode": "f", "batchNo": "", "stockQty": 0},
        "mfg after expiry": {"name": "G", "barcode": "g", "mfgDate": "2032-01-01"},
        "blank name": {"name": "  ", "barcode": "q"},
    }.items():
        call(f"refused {label}", "POST", "/medicines", json={**base, **change})
    call("list", "GET", "/medicines?sortBy=name:ASC")
    call("list reader", "GET", "/medicines?sortBy=name:ASC", who="reader")
    call("list search", "GET", "/medicines?search=cet&limit=2")
    call("list filtered", "GET", "/medicines?filter.manufacturer=Sun&filter.isNarcotic=true")
    call("list extra", "GET",
         "/medicines?gstPercent=12&unit=STRIP&conversionMin=5&conversionMax=20&sortBy=name:ASC")
    call("list dump", "GET", "/medicines?dumpDays=30&sortBy=name:ASC")
    call("list both places", "GET",
         f"/medicines?warehouseId={core.new_id()}&pharmacyId={core.new_id()}")
    call("list bad warehouse", "GET", "/medicines?warehouseId=1")
    call("list no warehouse", "GET", f"/medicines?warehouseId={core.new_id()}")
    call("list bad branch", "GET", f"/medicines?branchId={core.new_id()}")
    call("catalogue", "GET", "/pos/catalogue")
    call("catalogue reader", "GET", "/pos/catalogue")
    call("catalogue bad", "GET", "/pos/catalogue?pharmacyId=1")
    call("summary", "GET", "/medicines/summary")
    call("summary branch", "GET", f"/medicines/summary?branchId={branch}")
    call("summary reader", "GET", "/medicines/summary", who="reader")
    call("summary unknown", "GET", "/medicines/summary?x=1")
    call("template", "GET", "/medicines/import-template")
    call("template bad", "GET", "/medicines/import-template?format=pdf")
    call("facets", "GET", "/medicines/facets")
    call("company", "GET", "/stock/company-wise")
    call("company search", "GET", "/stock/company-wise?search=cip")
    call("company reader", "GET", "/stock/company-wise", who="reader")

    mine = (first or {}).get("id") or core.new_id()
    plain = (second or {}).get("id") or core.new_id()
    call("get", "GET", f"/medicines/{mine}")
    call("get reader", "GET", f"/medicines/{mine}", who="reader")
    call("get bad id", "GET", "/medicines/abc")
    call("get missing", "GET", f"/medicines/{core.new_id()}")
    call("get foreign", "GET", f"/medicines/{mine}", clinic=other)
    call("needs permission", "GET", "/medicines", who="nobody")
    call("reader cannot create", "POST", "/medicines", who="nobody", json=base)

    call("bad id and body", "PUT", "/medicines/abc", json={"zz": 1})
    call("update same", "PUT", f"/medicines/{mine}", json={})
    call("update", "PUT", f"/medicines/{mine}", json={
        "genericName": "Acetaminophen", "sellingPrice": 30, "minStockLevel": 5,
        "supplierId": None, "rackLocation": " A1 "})
    call("update null name", "PUT", f"/medicines/{mine}", json={"name": None})
    call("update batch", "PUT", f"/medicines/{mine}",
         json={"batchNo": "b1", "expiryDate": "2030-06-30", "mrp": 40})
    call("update supplier on none", "PUT", f"/medicines/{plain}", json={"supplierId": supplier})
    call("update duplicate", "PUT", f"/medicines/{plain}", json={"barcode": "890100"})
    call("update foreign", "PUT", f"/medicines/{mine}", clinic=other, json={"mrp": 1})
    call("delete bad id", "DELETE", "/medicines/abc")
    call("delete foreign", "DELETE", f"/medicines/{mine}", clinic=other)
    call("delete", "DELETE", f"/medicines/{plain}")
    call("delete again", "DELETE", f"/medicines/{plain}")
    call("after", "GET", "/medicines?sortBy=name:ASC")
    call.journal(engine)
    call.rows(engine, "ledger", 'SELECT code, type, quantity, "previousStock", "newStock",'
              ' "unitPrice", amount, reason, "batchNo", "referenceCode"'
              ' FROM pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY code')
    call.rows(engine, "masters", 'SELECT kind, name, "unitMeasure" FROM pharmacy_master_records'
              ' WHERE "tenantId" = :t ORDER BY kind, name')
    call.rows(engine, "batches", 'SELECT "batchNo", "expiryDate", "stockQty", mrp, "purchasePrice",'
              ' "sellingPrice", status FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
              ' ORDER BY "batchNo"')
    call.rows(engine, "notices", 'SELECT title, message, "actionUrl" ~ \'MED\' FROM notifications'
              ' WHERE "tenantId" = :t ORDER BY title, message')
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def results(app):
    return core.results_of(run, app)


def test_statuses(results):
    for step in ("create", "create no stock", "create expired"):
        assert results[step][0] == 201, results[step]
    for step in ("list", "list search", "list extra", "catalogue", "summary", "facets", "company",
                 "get", "update", "delete", "after"):
        assert results[step][0] == 200, (step, results[step])
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403


def test_same_responses_as_nestjs(app, results):
    core.compare(run, app, results)
