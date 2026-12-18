"""Biomedical equipment register and contracts, against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.biomedical_seed import clinic, refusals
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def day(offset: int) -> str:
    return str(date.today() + timedelta(days=offset))


def run(client, engine):
    s = clinic(client, engine)
    other = clinic(client, engine)
    nothing = str(uuid.uuid4())
    branch, annex = s.ids["branch"], s.ids["annex"]

    imaging = s.data("category", "POST", "/categories", json={"name": "Imaging Kit"})["id"]
    retired = s.data("category retired", "POST", "/categories", json={"name": "Old Kit"})["id"]
    s("category retire", "PATCH", f"/categories/{retired}/active", json={"isActive": False})
    vendor = s.data("vendor", "POST", "/vendors", json={"name": "Service Co"})["id"]
    gone = s.data("vendor gone", "POST", "/vendors", json={"name": "Gone Co"})["id"]
    s("vendor retire", "PATCH", f"/vendors/{gone}/active", json={"isActive": False})
    for i, (code, status, wday) in enumerate((("PA-1", "Available", 30), ("PA-2", "Retired", None),
                                              ("PA-3", "Under Maintenance", -5))):
        s.add("procedure_equipment_assets", tenantId=s.tenant, code=code, name=f"Asset {i}",
              category="Monitor", branchId=branch if i != 2 else annex,
              departmentId=s.ids["dept"], locationLabel=f"Bay {i}", manufacturer="Acme",
              modelNumber="M1", serialNumber=f"SN{i}", status=status,
              purchaseDate=day(-100 + i), warrantyExpiryDate=day(wday) if wday else None)
    s.add("procedure_equipment_assets", tenantId=s.tenant, code="PA-4", name="Bare",
          category="Monitor", status="Available")

    s("locations", "GET", f"/locations?branchId={branch}")
    s("locations annex", "GET", f"/locations?branchId={annex}")
    s("locations none", "GET", "/locations")
    s("locations bad", "GET", "/locations?branchId=1")
    s("locations unknown", "GET", f"/locations?branchId={nothing}")
    s("locations foreign", "GET", f"/locations?branchId={other.ids['branch']}")

    base = {"branchId": branch, "name": "  Ventilator ", "categoryId": imaging,
            "criticality": "Critical"}
    for label, body in {
        "empty": {}, "types": {"branchId": 1, "name": 2, "categoryId": 3, "criticality": "High"},
        "short": {**base, "name": "a"}, "long": {**base, "make": "m" * 121, "notes": "n" * 1001,
                                                  "locationNote": "l" * 201},
        "dates": {**base, "purchaseDate": "01/02/2024", "installationDate": "x"},
        "cost": {**base, "purchaseCost": -1}, "cost high": {**base, "purchaseCost": 1e13},
        "cost text": {**base, "purchaseCost": "a"}, "ids": {**base, "departmentId": "x"},
        "extra": {**base, "zz": 1},
    }.items():
        s(f"equipment invalid {label}", "POST", "/equipment", json=body)
    s("equipment retired category", "POST", "/equipment", json={**base, "categoryId": retired})
    s("equipment unknown category", "POST", "/equipment", json={**base, "categoryId": nothing})
    s("equipment unknown vendor", "POST", "/equipment", json={**base, "supplierVendorId": nothing})
    s("equipment retired vendor", "POST", "/equipment", json={**base, "supplierVendorId": gone})
    s("equipment unknown department", "POST", "/equipment",
      json={**base, "departmentId": nothing})
    s("equipment unknown ward", "POST", "/equipment", json={**base, "wardId": nothing})
    s("equipment ward of other branch", "POST", "/equipment",
      json={**base, "wardId": s.ids["annex_ward"]})
    s("equipment unknown room", "POST", "/equipment", json={**base, "roomId": nothing})
    s("equipment room of other ward", "POST", "/equipment",
      json={**base, "wardId": s.ids["ward"], "roomId": s.ids["annex_room"]})
    s("equipment install before purchase", "POST", "/equipment", json={
        **base, "purchaseDate": day(-10), "installationDate": day(-20)})
    s("equipment unknown branch", "POST", "/equipment", json={**base, "branchId": nothing})
    s("equipment foreign branch", "POST", "/equipment",
      json={**base, "branchId": other.ids["branch"]})
    first = s.data("equipment add", "POST", "/equipment", json={
        **base, "make": " GE ", "model": "V1", "serialNumber": " SER-1 ",
        "departmentId": s.ids["dept"], "wardId": s.ids["ward"], "roomId": s.ids["room"],
        "locationNote": " Bay 1 ", "purchaseDate": day(-60), "purchaseCost": 125000.5,
        "installationDate": day(-50), "supplierVendorId": vendor, "notes": "  "})
    second = s.data("equipment add 2", "POST", "/equipment", json={
        "branchId": annex, "name": "Infusion Pump", "categoryId": imaging,
        "criticality": "Normal", "purchaseDate": day(-400)})
    third = s.data("equipment add 3", "POST", "/equipment", json={
        "branchId": branch, "name": "Autoclave", "categoryId": imaging, "criticality": "High"})
    fourth = s.data("equipment add 4", "POST", "/equipment", json={
        "branchId": branch, "name": "Suction", "categoryId": imaging, "criticality": "Normal"})
    s("equipment duplicate serial", "POST", "/equipment",
      json={**base, "name": "Another", "serialNumber": "SER-1"})

    s("equipment bad id and body", "PUT", "/equipment/abc", json={"name": 1})
    s("equipment bad id", "PUT", "/equipment/abc", json={**base})
    s("equipment unknown", "PUT", f"/equipment/{nothing}", json=base)
    s("equipment foreign", "PUT", f"/equipment/{first['id']}", json=base, who=other.headers())
    s("equipment save", "PUT", f"/equipment/{first['id']}", json={
        **base, "name": "Ventilator X", "make": "", "serialNumber": "SER-1", "notes": " ok ",
        "purchaseCost": 90000})
    s("equipment save same", "PUT", f"/equipment/{first['id']}", json={
        **base, "name": "Ventilator X", "serialNumber": "SER-1", "notes": "ok",
        "purchaseCost": 90000})
    s("equipment move branch", "PUT", f"/equipment/{third['id']}",
      json={**base, "name": "Autoclave", "branchId": annex, "criticality": "High"})

    s("get", "GET", f"/equipment/{first['id']}")
    s("get bad id", "GET", "/equipment/abc")
    s("get unknown", "GET", f"/equipment/{nothing}")
    s("get foreign", "GET", f"/equipment/{first['id']}", who=other.headers())
    s("equipment list", "GET", "/equipment")
    s("equipment list page", "GET", "/equipment?page=2&limit=1")
    s("equipment list out of range", "GET", "/equipment?page=9&limit=1")
    s("equipment list branch", "GET", f"/equipment?branchId={annex}")
    s("equipment list filter", "GET",
      f"/equipment?categoryId={imaging}&status=In%20Service&criticality=High&search=auto")
    s("equipment list ward", "GET", f"/equipment?wardId={s.ids['ward']}")
    s("equipment list empty filters", "GET", "/equipment?branchId=&status=&criticality=")
    s("equipment list bad", "GET", "/equipment?branchId=1&status=x&criticality=y&page=0&limit=101")
    s("equipment list search long", "GET", f"/equipment?search={'x' * 101}")
    s("equipment list junk", "GET", "/equipment?zz=1&page=a")

    s("status bad id and body", "POST", "/equipment/abc/status", json={"status": "x"})
    s("status bad id", "POST", "/equipment/abc/status", json={"status": "Out of Service"})
    s("status bad", "POST", f"/equipment/{second['id']}/status", json={"status": "Condemned"})
    s("status empty", "POST", f"/equipment/{second['id']}/status", json={})
    s("status unknown", "POST", f"/equipment/{nothing}/status", json={"status": "Out of Service"})
    s("status idle", "POST", f"/equipment/{second['id']}/status", json={"status": "Out of Service"})
    s("status same", "POST", f"/equipment/{second['id']}/status", json={"status": "Out of Service"})
    s("status maintenance", "POST", f"/equipment/{second['id']}/status",
      json={"status": "Under Maintenance"})
    s("status service", "POST", f"/equipment/{second['id']}/status",
      json={"status": "In Service"})

    s("condemn bad id and body", "POST", "/equipment/abc/condemn", json={"reason": "x"})
    s("condemn short", "POST", f"/equipment/{third['id']}/condemn", json={"reason": " ab "})
    s("condemn unknown", "POST", f"/equipment/{nothing}/condemn", json={"reason": "beyond repair"})
    s("condemn", "POST", f"/equipment/{third['id']}/condemn", json={"reason": " beyond repair "})
    s("condemn again", "POST", f"/equipment/{third['id']}/condemn", json={"reason": "again"})
    s("save condemned", "PUT", f"/equipment/{third['id']}", json=base)
    s("status condemned", "POST", f"/equipment/{third['id']}/status", json={"status": "Out of Service"})

    s("importable", "GET", "/equipment/import/procedures")
    for label, body in {
        "empty": {}, "types": {"assetIds": "x", "branchId": 1, "categoryId": 2},
        "none": {"assetIds": [], "branchId": branch, "categoryId": imaging},
        "bad ids": {"assetIds": ["x"], "branchId": branch, "categoryId": imaging},
        "too many": {"assetIds": [str(uuid.uuid4()) for _ in range(201)], "branchId": branch,
                     "categoryId": imaging},
        "retired category": {"assetIds": [nothing], "branchId": branch, "categoryId": retired},
        "unknown branch": {"assetIds": [nothing], "branchId": nothing, "categoryId": imaging},
    }.items():
        s(f"import invalid {label}", "POST", "/equipment/import/procedures", json=body)
    assets = {r["code"]: r["id"] for r in s.data("importable again", "GET",
                                                  "/equipment/import/procedures")}
    s("import", "POST", "/equipment/import/procedures", json={
        "assetIds": [assets["PA-1"], assets["PA-1"], assets["PA-2"], assets["PA-3"],
                     assets["PA-4"], nothing],
        "branchId": branch, "categoryId": imaging})
    s("import again", "POST", "/equipment/import/procedures", json={
        "assetIds": [assets["PA-1"], nothing], "branchId": branch, "categoryId": imaging})
    s("importable after", "GET", "/equipment/import/procedures")

    due = {"contractType": "AMC", "startDate": day(-300), "endDate": day(20)}
    for label, body in {
        "empty": {}, "types": {"equipmentId": 1, "contractType": "X", "startDate": 1,
                               "endDate": "a", "visitsPerYear": 99, "contractValue": -1},
        "dates": {**due, "equipmentId": first["id"], "startDate": "2024/01/01"},
        "terms": {**due, "equipmentId": first["id"], "terms": "t" * 2001,
                  "contractNumber": "n" * 81},
        "order": {**due, "equipmentId": first["id"], "startDate": day(30), "endDate": day(10)},
        "unknown equipment": {**due, "equipmentId": nothing},
        "unknown vendor": {**due, "equipmentId": first["id"], "vendorId": nothing},
        "retired vendor": {**due, "equipmentId": fourth["id"], "vendorId": gone},
        "unknown file": {**due, "equipmentId": first["id"], "documentFileId": nothing},
        "condemned": {**due, "equipmentId": third["id"]},
    }.items():
        s(f"contract invalid {label}", "POST", "/contracts", json=body)
    c1 = s.data("contract add", "POST", "/contracts", json={
        **due, "equipmentId": first["id"], "vendorId": vendor, "contractNumber": " AMC-1 ",
        "contractValue": 5000, "visitsPerYear": 4, "terms": " yearly "})
    c2 = s.data("contract add 2", "POST", "/contracts", json={
        "equipmentId": second["id"], "contractType": "Warranty", "startDate": day(-400),
        "endDate": day(-10)})
    c3 = s.data("contract add 3", "POST", "/contracts", json={
        "equipmentId": second["id"], "contractType": "CMC", "startDate": day(-20),
        "endDate": day(200)})
    s("contract add 4", "POST", "/contracts", json={
        "equipmentId": first["id"], "contractType": "Warranty", "startDate": day(-100),
        "endDate": day(400)})
    s("contract bad id and body", "PUT", "/contracts/abc", json={"contractType": "x"})
    s("contract bad id", "PUT", "/contracts/abc", json=due)
    s("contract unknown", "PUT", f"/contracts/{nothing}", json=due)
    s("contract foreign", "PUT", f"/contracts/{c1['id']}", json=due, who=other.headers())
    s("contract save", "PUT", f"/contracts/{c1['id']}", json={
        **due, "endDate": day(25), "contractNumber": "", "terms": " renewed "})
    s("contract save order", "PUT", f"/contracts/{c1['id']}", json={
        **due, "startDate": day(40), "endDate": day(25)})
    for state in ("Active", "Expiring", "Expired", "Renewal", "Cancelled"):
        s(f"contracts {state}", "GET", f"/contracts?state={state}")
    s("contracts", "GET", "/contracts")
    s("contracts equipment", "GET", f"/contracts?equipmentId={second['id']}")
    s("contracts branch", "GET", f"/contracts?branchId={annex}&page=1&limit=1")
    s("contracts empty filters", "GET", "/contracts?equipmentId=&branchId=&state=")
    s("contracts bad", "GET", "/contracts?equipmentId=1&branchId=2&state=x&page=0&limit=500")
    s("cancel bad id and body", "POST", "/contracts/abc/cancel", json={"reason": "x"})
    s("cancel short", "POST", f"/contracts/{c2['id']}/cancel", json={"reason": "no"})
    s("cancel unknown", "POST", f"/contracts/{nothing}/cancel", json={"reason": "not needed"})
    s("cancel", "POST", f"/contracts/{c2['id']}/cancel", json={"reason": " not needed "})
    s("cancel again", "POST", f"/contracts/{c2['id']}/cancel", json={"reason": "not needed"})
    s("save cancelled", "PUT", f"/contracts/{c2['id']}", json=due)
    s("contracts after", "GET", "/contracts?state=Cancelled")
    s("contract c3", "GET", f"/contracts?equipmentId={c3['equipmentId']}")

    fifth = s.data("equipment add 5", "POST", "/equipment", json={
        "branchId": branch, "name": "Scale", "categoryId": imaging, "criticality": "Normal"})
    s("contract time stamp", "POST", "/contracts", json={
        **due, "equipmentId": fifth["id"], "endDate": "2030-01-01T10:00:00Z"})
    s("contract time stamp update", "PUT", f"/contracts/{c3['id']}", json={
        **due, "endDate": "2030-01-01T10:00:00Z"})
    sixth = s.data("equipment add 6", "POST", "/equipment", json={
        "branchId": branch, "name": "Trolley", "categoryId": imaging, "criticality": "Normal"})
    s("delete history", "DELETE", f"/equipment/{second['id']}")
    s("delete bad id", "DELETE", "/equipment/abc")
    s("delete unknown", "DELETE", f"/equipment/{nothing}")
    s("delete foreign", "DELETE", f"/equipment/{second['id']}", who=other.headers())
    s("delete", "DELETE", f"/equipment/{sixth['id']}")
    s("delete again", "DELETE", f"/equipment/{sixth['id']}")
    s("get deleted", "GET", f"/equipment/{sixth['id']}")

    refusals(s, (("locations", "GET", "/locations"), ("list", "GET", "/equipment"),
                 ("importable", "GET", "/equipment/import/procedures"),
                 ("add", "POST", "/equipment"), ("contracts", "GET", "/contracts"),
                 ("contract add", "POST", "/contracts"), ("delete", "DELETE", "/equipment/abc")))
    for name, grants in {
        "reader": ("tenant:biomedical.equipment:read",),
        "maintainer": ("tenant:biomedical.maintenance:manage",),
        "reporter": ("tenant:biomedical.reports:read",),
    }.items():
        t = clinic(client, engine, grants)
        t(f"{name} list", "GET", "/equipment")
        t(f"{name} contracts", "GET", "/contracts")
        t(f"{name} add", "POST", "/equipment", json=base)
        t(f"{name} contract add", "POST", "/contracts", json={**due, "equipmentId": nothing})
        t(f"{name} status", "POST", f"/equipment/{nothing}/status", json={"status": "Out of Service"})
        s.log.extend(t.log)

    s.table("equipment stored", 'SELECT "assetCode", name, make, model, "serialNumber",'
                                ' criticality, status, "purchaseDate", "purchaseCost",'
                                ' "installationDate", notes, "condemnReason", "condemnedAt"'
                                ' IS NULL, "deletedAt" IS NULL, "procedureAssetId" IS NULL,'
                                ' "wardId" IS NULL, "supplierVendorId" IS NULL FROM'
                                ' bme_equipment WHERE "tenantId" = :t ORDER BY "assetCode"')
    s.table("contracts stored", 'SELECT "contractType", "contractNumber", "startDate", "endDate",'
                                ' "contractValue", "visitsPerYear", terms, "cancelReason",'
                                ' "cancelledAt" IS NULL, "vendorId" IS NULL FROM bme_contracts'
                                ' WHERE "tenantId" = :t ORDER BY "endDate", "contractType"')
    s.table("counters", 'SELECT * FROM (SELECT kind, "lastValue" FROM bme_counters WHERE'
                        ' "tenantId" = :t) x ORDER BY kind')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("category", "vendor", "locations", "equipment add", "equipment add 2",
                 "equipment add 3", "equipment save", "get", "equipment list", "equipment list page",
                 "equipment list filter", "status idle", "status maintenance", "condemn",
                 "importable", "import", "contract add", "contract add 2", "contract save",
                 "contracts", "contracts Active", "contracts Renewal", "cancel", "delete",
                 "reader list", "maintainer contracts"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
