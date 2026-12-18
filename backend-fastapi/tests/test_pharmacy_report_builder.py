"""Custom Report Builder, saved reports and schedules, alone and against NestJS."""

import uuid

import pytest
from sqlalchemy import text

from app.modules.pharmacy_report_builder.entity import pharmacy_report_builder_registry_entity as registry
from tests import test_pharmacy_reconciliation as seeds
from tests.pharmacy_support import Recorder, _user, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both

B = "/report-builder"
WINDOW = {"dateFrom": "2026-01-01", "dateTo": "2026-12-31"}
# A column with a different value on every row, so no two runs order ties differently.
SORT_KEY = {"sales_lines": "qty", "sales_bills": "sale_code", "tenders": "amount",
            "purchase_lines": "grn_code medicine_name", "supplier_bills": "code", "purchase_orders": "code",
            "stock": "batch_no", "stock_movements": "code"}


def spec(dataset, columns, **extra):
    return {"dataset": dataset, "columns": columns, **WINDOW, **extra}


def stock_data(engine, found):
    t, main, north = found["tenant"], found["branch"], found["north"]
    director = found["users"]["director"]
    shelf = insert(engine, "pharmacy_locations", tenantId=t, name="Shelf", code="SH", branchId=main,
                    stockMode="independent")
    side = insert(engine, "pharmacy_locations", tenantId=t, name="Side", code="SD", branchId=north,
                    stockMode="independent")
    store = insert(engine, "pharmacy_warehouses", tenantId=t, name="Store", code="WH")
    para = medicine(engine, t, "Paracetamol", "P1", schedule="H", category="Tablet")
    amox = medicine(engine, t, "Amoxicillin", "A1", schedule="H1", category="Capsule")
    batches = {}
    for number, drug, price in (("B1", para, 5), ("B2", para, 6), ("B3", amox, 7)):
        batches[number] = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=drug,
                                 batchNo=number, expiryDate="2027-01-01", mrp=price * 2,
                                 purchasePrice=price, sellingPrice=price * 1.5, stockQty=10)
    for number, drug, place, qty in (("B1", para, ("pharmacyId", shelf), 10),
                                     ("B2", para, ("pharmacyId", side), 20),
                                     ("B3", amox, ("warehouseId", store), 30)):
        extra = {"warehouseBranchId": main} if place[0] == "warehouseId" else {}
        insert(engine, "pharmacy_stock_balances", tenantId=t, medicineId=drug,
               batchId=batches[number], locationType="warehouse" if extra else "pharmacy",
               stockQty=qty, reorderLevel=qty // 2, **{place[0]: place[1]}, **extra)
    for index, (kind, qty, place) in enumerate((("Stock In", 10, shelf), ("Dispensed", 2, shelf),
                                                ("Write Off", 1, side), ("Adjustment", 3, None))):
        extra = {"warehouseBranchId": north} if place is None else {"pharmacyId": place}
        insert(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=para,
               code=f"TX-{index}", type=kind, quantity=qty, previousStock=0, newStock=qty,
               createdBy=director, transactionDate=f"2026-03-0{index + 1} 10:00:00",
               batchNo=f"B{index}", unitPrice=5 + index, amount=(5 + index) * qty,
               referenceType="Manual", referenceCode=f"R{index}", **extra)
    return para, amox, batches


def sale_lines(engine, found, para, amox, batches):
    t = found["tenant"]
    with engine.connect() as c:
        ids = {code: i for code, i in c.execute(text(
            'SELECT code, id FROM pharmacy_pos_sales WHERE "tenantId" = :t'), {"t": t}).all()}
    for index, (code, drug, name, number) in enumerate((("POS-1", para, "Para", "B1"),
                                                         ("POS-1", amox, "Amox", "B3"),
                                                         ("POS-2", para, "Para", "B2"),
                                                         ("POS-3", para, "Para", None))):
        insert(engine, "pharmacy_pos_sale_items", saleId=ids[code], medicineId=drug,
               medicineName=name, medicineCode=f"M{index}", qty=index + 2, unitPrice=10 + index,
               gstPercent=12 if index % 2 else 5, subtotal=20 + index, taxableValue=18 + index,
               totalAmount=21 + index, batchNo=number, batchId=batches.get(number),
               hsnCode="3004")


def run(client, engine):
    found = clinic(engine)
    t, main = found["tenant"], found["branch"]
    seeds.payments(engine, found)
    seeds.purchases(engine, found)
    para, amox, batches = stock_data(engine, found)
    sale_lines(engine, found, para, amox, batches)
    reader = _user(engine, found, "Reporter", "reporter",
                   ("tenant:nav.pharmacy.reports:read", "tenant:pharmacy.inventory:stock"))
    insert(engine, "user_branch_assignments", tenantId=t, userId=reader, branchId=main,
           isPrimary=True)
    _user(engine, found, "Floater", "floater", ("tenant:nav.pharmacy.reports:read",))
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())

    def made(*args, **kwargs):
        """The id of what a call created; a refusal stops the scenario with its answer."""
        body = call(*args, **kwargs)
        assert body.get("data"), (args[0], body)
        return body["data"]["id"]

    for who in ("director", "reporter", "clerk", "floater", "nobody"):
        call(f"datasets {who}", "GET", B + "/datasets", who=who)

    # Every field of every dataset, as the director sees it.
    for key, dataset in registry.DATASETS.items():
        keys = SORT_KEY[key].split()
        names = [n for n in dataset["fields"] if n not in keys]
        for part in range(0, len(names), 24):
            call(f"all fields {key}{' ' + str(part // 24 + 1) if part else ''}", "POST",
                 B + "/preview", json=spec(key, [*keys, *names[part:part + 24]],
                                            sort=[{"field": k, "dir": "asc"} for k in keys]))
    call("sales lines narrow", "POST", B + "/preview", json=spec(
        "sales_lines", ["sale_code", "medicine_name", "qty", "unit_cost", "margin_amount"],
        sort=[{"field": "sale_code", "dir": "asc"}, {"field": "qty", "dir": "desc"}], limit=2))
    call("sales adjustments", "POST", B + "/preview", json=spec(
        "sales_bills", ["sale_code", "bill_kind"], filters=[{"field": "bill_kind", "op": "eq",
                                                             "value": "Adjustment"}]))
    for step in ("reporter", "clerk"):
        call(f"sales bills {step}", "POST", B + "/preview", who=step, json=spec(
            "sales_bills", ["sale_code", "branch_name", "total_amount"],
            sort=[{"field": "sale_code", "dir": "asc"}]))
    call("reporter purchase", "POST", B + "/preview", who="reporter",
         json=spec("purchase_orders", ["code"]))
    call("reporter cost", "POST", B + "/preview", who="reporter",
         json=spec("stock", ["batch_no", "stock_value"]))
    call("reporter stock", "POST", B + "/preview", who="reporter", json=spec(
        "stock", ["batch_no", "stock_qty", "mrp_value"], sort=[{"field": "batch_no", "dir": "asc"}]))
    call("reporter other branch", "POST", B + "/preview", who="reporter",
         json=spec("stock", ["batch_no"], branchId=found["north"]))
    call("director branch", "POST", B + "/preview", json=spec(
        "stock", ["batch_no"], branchId=found["north"], sort=[{"field": "batch_no", "dir": "asc"}]))
    call("director branch purchases", "POST", B + "/preview",
         json=spec("purchase_orders", ["code"], branchId=main))
    call("floater preview", "POST", B + "/preview", who="floater",
         json=spec("sales_bills", ["sale_code"]))

    # Grouped reports, every function, every operator.
    call("grouped", "POST", B + "/preview", json=spec(
        "sales_lines", ["medicine_name"], groupBy=["medicine_name"], aggregates=[
            {"field": "*", "fn": "count"}, {"field": "qty", "fn": "sum"},
            {"field": "unit_price", "fn": "avg"}, {"field": "qty", "fn": "min"},
            {"field": "qty", "fn": "max"}, {"field": "expiry_date", "fn": "max"},
            {"field": "batch_no", "fn": "countDistinct"}],
        sort=[{"aggAlias": "sum__qty", "dir": "desc"}]))
    call("grouped month", "POST", B + "/preview", json=spec(
        "tenders", [], groupBy=["collected_month", "method"],
        aggregates=[{"field": "amount", "fn": "sum"}], sort=[
            {"field": "collected_month", "dir": "asc"}, {"field": "method", "dir": "asc"}]))
    call("aggregate only", "POST", B + "/preview", json=spec(
        "supplier_bills", [], aggregates=[{"field": "outstanding_amount", "fn": "sum"},
                                          {"field": "bill_date", "fn": "min"}]))
    filters = (
        ("eq", {"field": "status", "op": "eq", "value": "Unpaid"}),
        ("neq", {"field": "code", "op": "neq", "value": "BILL-1"}),
        ("gt", {"field": "total_amount", "op": "gt", "value": "100"}),
        ("lte", {"field": "total_amount", "op": "lte", "value": 150}),
        ("between", {"field": "bill_date", "op": "between", "value": ["2026-03-06", "2026-03-12"]}),
        ("in", {"field": "code", "op": "in", "value": ["BILL-1", "BILL-2", "BILL-3"]}),
        ("notin", {"field": "code", "op": "notIn", "value": ["BILL-1", "BILL-2"]}),
        ("contains", {"field": "supplier_bill_no", "op": "contains", "value": "%"}),
        ("starts", {"field": "supplier_bill_no", "op": "startsWith", "value": "x"}),
        ("isnull", {"field": "due_date", "op": "isNull"}),
        ("notnull", {"field": "due_date", "op": "notNull"}))
    for name, flt in filters:
        call(f"filter {name}", "POST", B + "/preview", json=spec(
            "supplier_bills", ["code", "total_amount"], filters=[flt],
            sort=[{"field": "code", "dir": "asc"}]))
    call("filter default override", "POST", B + "/preview", json=spec(
        "sales_bills", ["sale_code", "bill_kind"], filters=[
            {"field": "bill_kind", "op": "in", "value": ["Sale", "Adjustment"]}],
        sort=[{"field": "sale_code", "dir": "asc"}]))
    call("truncated", "POST", B + "/preview", json=spec(
        "supplier_bills", ["code"], limit=3, sort=[{"field": "code", "dir": "asc"}]))

    # Spec faults.
    def one(**kw):
        return spec("tenders", ["amount"], **kw)

    def flt(field, op, **kw):
        return one(filters=[{"field": field, "op": op, **kw}])

    bad = {
        "empty": {}, "types": {"dataset": 1, "columns": "x", "filters": {}, "groupBy": 3,
                               "aggregates": "q", "sort": 1, "dateFrom": 5, "dateTo": [],
                               "limit": "5", "branchId": 4, "zz": 1},
        "unknown dataset": spec("nothing", ["a"]), "constructor": spec("constructor", ["a"]),
        "unknown column": spec("tenders", ["nothing"]),
        "inherited column": spec("tenders", ["constructor"]),
        "no columns": spec("tenders", []), "dup column": spec("tenders", ["amount", "amount"]),
        "too many": spec("tenders", ["amount"] * 26), "bad key": spec("tenders", ["Amount"]),
        "group not groupable": spec("tenders", [], groupBy=["amount"]),
        "ungrouped column": spec("tenders", ["amount"], groupBy=["method"]),
        "agg unknown fn": spec("tenders", [], aggregates=[{"field": "amount", "fn": "median"}]),
        "agg star sum": spec("tenders", [], aggregates=[{"field": "*", "fn": "sum"}]),
        "agg wrong fn": spec("tenders", [], aggregates=[{"field": "method", "fn": "sum"}]),
        "agg dup": spec("tenders", [], aggregates=[{"field": "amount", "fn": "sum"}] * 2),
        "agg too many": spec("tenders", [], aggregates=[{"field": "amount", "fn": "sum"}] * 11),
        "filter op": flt("method", "gt", value="a"), "filter unknown op": flt("amount", "like",
                                                                              value=1),
        "filter number": flt("amount", "eq", value="abc"),
        "filter date": flt("collected_on", "eq", value="2026-02-30"),
        "filter enum": flt("entry_type", "eq", value="Nope"), "filter string": flt(
            "method", "eq", value=""), "filter between": flt("amount", "between", value=[3]),
        "filter reversed": flt("amount", "between", value=[9, 3]),
        "filter in empty": flt("method", "in", value=[]),
        "filter null value": flt("amount", "isNull", value=1),
        "filter too many": one(filters=[{"field": "amount", "op": "gt", "value": 1}] * 11),
        "sort none": one(sort=[{"dir": "asc"}]),
        "sort both": one(sort=[{"field": "amount", "aggAlias": "sum__x", "dir": "asc"}]),
        "sort dir": one(sort=[{"field": "amount", "dir": "up"}]),
        "sort field": one(sort=[{"field": "method", "dir": "asc"}]),
        "sort alias": spec("tenders", [], aggregates=[{"field": "amount", "fn": "sum"}],
                           sort=[{"aggAlias": "sum__nothing", "dir": "asc"}]),
        "sort alias shape": one(sort=[{"aggAlias": "x", "dir": "asc"}]),
        "sort too many": one(sort=[{"field": "amount", "dir": "asc"}] * 4),
        "dates missing": {"dataset": "tenders", "columns": ["amount"]},
        "dates impossible": {**one(), "dateFrom": "2026-02-30"},
        "dates reversed": {**one(), "dateFrom": "2026-12-31", "dateTo": "2026-01-01"},
        "dates long": {**one(), "dateTo": "2027-02-01"},
        "limit": one(limit=1001), "limit zero": one(limit=0), "limit float": one(limit=1.5),
        "branch": spec("stock", ["batch_no"], branchId="x"),
        "branch unknown": spec("stock", ["batch_no"], branchId=missing),
    }
    for step, body in bad.items():
        call(f"bad {step}", "POST", B + "/preview", json=body)

    # Saved reports.
    mine = spec("tenders", ["method", "amount"], sort=[{"field": "amount", "dir": "asc"}])
    private = made("save private", "POST", B + "/reports", json={
        "name": " Tenders by amount ", "visibility": "private", "spec": mine})
    shared = made("save shared", "POST", B + "/reports", json={
        "name": "Shared =HYPERLINK(1)", "visibility": "shared",
        "spec": spec("supplier_bills", ["code", "supplier_name", "supplier_bill_no"],
                     sort=[{"field": "code", "dir": "asc"}])})
    other = made("save by checker", "POST", B + "/reports", who="checker", json={
        "name": "Checker private", "visibility": "private",
        "spec": spec("sales_bills", ["sale_code"])})
    call("save empty", "POST", B + "/reports", json={})
    call("save types", "POST", B + "/reports", json={"name": 5, "visibility": "x", "spec": 7,
                                                       "zz": 1})
    call("save nested", "POST", B + "/reports", json={
        "name": "", "visibility": "private", "spec": {"dataset": "x", "columns": [1],
                                                         "filters": [{"op": "zz"}], "yy": 1}})
    call("save long", "POST", B + "/reports", json={"name": "n" * 121, "visibility": "private",
                                                      "spec": mine})
    call("save bad spec", "POST", B + "/reports", json={"name": "x", "visibility": "private",
                                                          "spec": spec("tenders", ["nothing"])})
    call("save no spec", "POST", B + "/reports", json={"name": "x", "visibility": "private"})
    call("save cost", "POST", B + "/reports", who="reporter", json={
        "name": "x", "visibility": "private", "spec": spec("stock", ["stock_value"])})
    call("save nobody", "POST", B + "/reports", who="nobody", json={})
    call("list", "GET", B + "/reports?sortBy=name:ASC")
    call("list checker", "GET", B + "/reports?sortBy=name:ASC", who="checker")
    call("list filtered", "GET", B + "/reports?filter.visibility=shared&search=shared")
    call("list by dataset", "GET", B + "/reports?filter.dataset=$eq:tenders&limit=1&page=1")
    call("list reporter", "GET", B + "/reports", who="reporter")
    call("list nobody", "GET", B + "/reports", who="nobody")
    for step, rid, who in (("get", private, "director"), ("get shared", shared, "clerk"),
                           ("get private of other", private, "checker"),
                           ("get missing", missing, "director"), ("get bad id", "abc", "director")):
        call(step, "GET", f"{B}/reports/{rid}", who=who)
    call("patch", "PATCH", f"{B}/reports/{private}", json={"name": "Renamed", "visibility": "shared"})
    call("patch same", "PATCH", f"{B}/reports/{private}", json={"name": "Renamed"})
    call("patch empty", "PATCH", f"{B}/reports/{private}", json={})
    call("patch spec", "PATCH", f"{B}/reports/{private}", json={"spec": spec(
        "tenders", ["method"], groupBy=["method"], sort=[{"field": "method", "dir": "asc"}])})
    call("patch shared by other", "PATCH", f"{B}/reports/{shared}", who="checker",
         json={"name": "Edited by accounting"})
    call("patch visibility by other", "PATCH", f"{B}/reports/{shared}", who="checker",
         json={"visibility": "private"})
    call("patch invisible", "PATCH", f"{B}/reports/{other}", json={"name": "x"})
    call("patch reporter", "PATCH", f"{B}/reports/{shared}", who="reporter", json={"name": "x"})
    call("patch faults", "PATCH", f"{B}/reports/abc", json={"name": "", "visibility": "q",
                                                              "spec": {"zz": 1}})
    call("patch null name", "PATCH", f"{B}/reports/{private}", json={"name": None})
    call("patch bad spec", "PATCH", f"{B}/reports/{private}",
         json={"spec": spec("tenders", ["nothing"])})
    call("patch missing", "PATCH", f"{B}/reports/{missing}", json={"name": "x"})
    call("run", "POST", f"{B}/reports/{private}/run", json={})
    call("run override", "POST", f"{B}/reports/{shared}/run",
         json={"dateFrom": "2026-03-10", "dateTo": "2026-03-16", "limit": 2})
    call("run branch", "POST", f"{B}/reports/{shared}/run", json={"branchId": main})
    call("run by other", "POST", f"{B}/reports/{shared}/run", who="reporter", json={})
    call("run faults", "POST", f"{B}/reports/abc/run", json={"dateFrom": "x", "limit": 0,
                                                              "branchId": 1, "zz": 1})
    call("run missing", "POST", f"{B}/reports/{missing}/run", json={})
    call("run invisible", "POST", f"{B}/reports/{other}/run", json={})
    call("run bad dates", "POST", f"{B}/reports/{shared}/run", json={"dateFrom": "2030-01-01"})
    call("export", "GET", f"{B}/reports/{shared}/export?format=csv")
    call("export override", "GET", f"{B}/reports/{shared}/export?format=csv&dateFrom=2026-03-10"
                                   "&dateTo=2026-03-16")
    call("export faults", "GET", f"{B}/reports/abc/export?format=pdf&dateFrom=x&zz=1")
    call("export no format", "GET", f"{B}/reports/{shared}/export")
    call("export missing", "GET", f"{B}/reports/{missing}/export?format=csv")
    call("export invisible", "GET", f"{B}/reports/{other}/export?format=csv")
    call("export nobody", "GET", f"{B}/reports/{shared}/export?format=csv", who="nobody")

    # Schedules.
    base = {"reportDefinitionId": shared, "frequency": "daily", "hour": 8,
            "rangePreset": "yesterday", "recipients": ["Ann@Example.test", "ann@example.test"]}
    call("schedule empty", "POST", B + "/schedules", json={})
    call("schedule types", "POST", B + "/schedules", json={
        "reportDefinitionId": 1, "frequency": "hourly", "hour": 24, "dayOfWeek": 7,
        "dayOfMonth": 29, "rangePreset": "x", "format": "pdf", "recipients": ["a", 1],
        "enabled": "yes", "zz": 1})
    call("schedule recipients", "POST", B + "/schedules", json={**base, "recipients": []})
    call("schedule many", "POST", B + "/schedules", json={
        **base, "recipients": [f"a{n}@example.test" for n in range(11)]})
    call("schedule long", "POST", B + "/schedules", json={
        **base, "recipients": [f"{'a' * 250}@example.test"]})
    call("schedule weekly", "POST", B + "/schedules", json={**base, "frequency": "weekly"})
    call("schedule monthly", "POST", B + "/schedules", json={**base, "frequency": "monthly"})
    call("schedule missing report", "POST", B + "/schedules",
         json={**base, "reportDefinitionId": missing})
    call("schedule invisible", "POST", B + "/schedules", json={**base, "reportDefinitionId": other})
    call("schedule reporter", "POST", B + "/schedules", who="reporter", json=base)
    daily = made("schedule daily", "POST", B + "/schedules", json=base)
    weekly = made("schedule weekly ok", "POST", B + "/schedules", who="checker", json={
        **base, "frequency": "weekly", "dayOfWeek": 3, "dayOfMonth": 5, "rangePreset": "last7",
        "enabled": False, "recipients": ["b@example.test"]})
    monthly = made("schedule monthly ok", "POST", B + "/schedules", json={
        **base, "frequency": "monthly", "dayOfMonth": 28, "rangePreset": "lastMonth", "hour": 0,
        "recipients": ["c@example.test"], "reportDefinitionId": private})
    call("schedule list", "GET", B + "/schedules?sortBy=createdAt:ASC")
    call("schedule list checker", "GET", B + "/schedules?sortBy=createdAt:ASC", who="checker")
    call("schedule list filtered", "GET", B + "/schedules?filter.enabled=false")
    call("schedule list reporter", "GET", B + "/schedules", who="reporter")
    call("schedule get", "GET", f"{B}/schedules/{daily}")
    call("schedule get other", "GET", f"{B}/schedules/{weekly}", who="reporter")
    call("schedule get missing", "GET", f"{B}/schedules/{missing}")
    call("schedule get bad", "GET", f"{B}/schedules/abc")
    call("schedule patch", "PATCH", f"{B}/schedules/{daily}", json={
        "frequency": "weekly", "dayOfWeek": 0, "hour": 23, "recipients": ["Z@Example.test"],
        "rangePreset": "mtd"})
    call("schedule patch same", "PATCH", f"{B}/schedules/{daily}", json={})
    call("schedule patch weekly no day", "PATCH", f"{B}/schedules/{daily}",
         json={"dayOfWeek": None})
    call("schedule patch monthly", "PATCH", f"{B}/schedules/{daily}",
         json={"frequency": "monthly", "dayOfMonth": 1})
    call("schedule disable", "PATCH", f"{B}/schedules/{daily}", json={"enabled": False})
    call("schedule enable", "PATCH", f"{B}/schedules/{daily}", json={"enabled": True})
    call("schedule enable weekly", "PATCH", f"{B}/schedules/{weekly}", who="checker",
         json={"enabled": True})
    call("schedule patch faults", "PATCH", f"{B}/schedules/abc", json={
        "frequency": "x", "hour": 99, "recipients": [], "enabled": 1, "zz": 1})
    call("schedule patch other", "PATCH", f"{B}/schedules/{weekly}", who="reporter",
         json={"hour": 1})
    call("schedule patch accounting", "PATCH", f"{B}/schedules/{weekly}", json={"hour": 2})
    call("schedule patch missing", "PATCH", f"{B}/schedules/{missing}", json={})
    call("run now", "POST", f"{B}/schedules/{monthly}/run-now")
    call("run now bad", "POST", f"{B}/schedules/abc/run-now")
    call("run now missing", "POST", f"{B}/schedules/{missing}/run-now")
    call("run now other", "POST", f"{B}/schedules/{weekly}/run-now", who="reporter")
    call("runs", "GET", f"{B}/schedules/{monthly}/runs")
    call("runs filtered", "GET", f"{B}/schedules/{monthly}/runs?filter.status=SKIPPED&limit=1")
    call("runs empty", "GET", f"{B}/schedules/{daily}/runs")
    call("runs bad", "GET", f"{B}/schedules/abc/runs")
    call("runs other", "GET", f"{B}/schedules/{weekly}/runs", who="reporter")
    call("schedule delete other", "DELETE", f"{B}/schedules/{weekly}", who="reporter")
    call("schedule delete", "DELETE", f"{B}/schedules/{weekly}", who="checker")
    call("schedule delete again", "DELETE", f"{B}/schedules/{weekly}", who="checker")
    call("schedule delete bad", "DELETE", f"{B}/schedules/abc")
    call("delete report", "DELETE", f"{B}/reports/{private}")
    call("delete report again", "DELETE", f"{B}/reports/{private}")
    call("delete report bad", "DELETE", f"{B}/reports/abc")
    call("delete invisible", "DELETE", f"{B}/reports/{other}")
    call("delete by reporter", "DELETE", f"{B}/reports/{shared}", who="reporter")
    call("schedules after delete", "GET", B + "/schedules?sortBy=createdAt:ASC")
    call("delete shared by accounting", "DELETE", f"{B}/reports/{shared}", who="checker")

    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign datasets", "GET", B + "/datasets")
    stranger("foreign preview", "POST", B + "/preview", json=spec("tenders", ["amount"]))
    stranger("foreign list", "GET", B + "/reports")
    stranger("foreign get", "GET", f"{B}/reports/{shared}")
    stranger("foreign run", "POST", f"{B}/reports/{shared}/run", json={})
    stranger("foreign export", "GET", f"{B}/reports/{shared}/export?format=csv")
    stranger("foreign schedule", "GET", f"{B}/schedules/{daily}")
    stranger("foreign schedules", "GET", B + "/schedules")
    stranger("foreign schedule run", "POST", f"{B}/schedules/{daily}/run-now")
    stranger("foreign runs", "GET", f"{B}/schedules/{daily}/runs")
    stranger("foreign create", "POST", B + "/schedules", json={**base, "reportDefinitionId": other})
    call.raw += stranger.raw
    queries = (
        ("db definitions", 'SELECT name, dataset, visibility, spec::text, "deletedAt" IS NOT NULL'
                        ' FROM pharmacy_report_definitions WHERE "tenantId" = :t ORDER BY name'),
        ("db schedules", "SELECT frequency, hour, \"dayOfWeek\", \"dayOfMonth\", \"rangePreset\","
                      " recipients::text, enabled, to_char(\"nextRunAt\" AT TIME ZONE"
                      " 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI'), \"lastRunAt\" IS NOT NULL,"
                      ' "deletedAt" IS NOT NULL FROM pharmacy_report_schedules WHERE'
                      ' "tenantId" = :t ORDER BY frequency, hour, "dayOfMonth"'),
        ("db runs", 'SELECT status, "rowCount", "recipientCount", "failureReason", "triggeredBy"'
                 ' FROM pharmacy_report_runs WHERE "tenantId" = :t ORDER BY "createdAt"'),
        ("db journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                    ' WHERE "tenantId" = :t AND "entityType" LIKE \'pharmacy_report_%\''
                    ' ORDER BY "createdAt", action, "entityType"'))
    with engine.connect() as cn:
        for step, sql in queries:
            call.note(step, [[str(x) for x in r] for r in cn.execute(text(sql), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_report_builder(results):
    for step in ("datasets director", "datasets reporter", "sales lines narrow", "grouped",
                 "list", "get", "run", "export", "schedule list", "runs", "all fields tenders",
                 "all fields sales_lines", "all fields stock", "all fields stock_movements",
                 "all fields purchase_lines", "all fields supplier_bills"):
        assert results[step][0] in (200, 201), (step, results[step])
    for key in ("tenders", "sales_lines", "purchase_lines", "supplier_bills", "stock_movements"):
        assert results[f"all fields {key}"][1]["data"]["rowCount"] > 0, key
    assert results["all fields stock"][1]["data"]["rowCount"] == 3
    assert results["bad empty"][0] == 400 and results["datasets nobody"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)

