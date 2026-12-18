"""The `masters` routes of TenantPharmacyController, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    call = core.Calls(client, clinic)
    q = "/masters?kind="

    call("empty summary", "GET", "/masters/summary")
    units = call("units seeded", "GET", q + "unit")
    tablet, ml = (next(u["id"] for u in units["rows"] if u["name"] == n)
                  for n in ("Tablet", "Millilitre"))
    for label, body in {
        "empty": {}, "types": {"kind": "x", "name": 1, "code": "c" * 41, "parentId": "a",
                               "unitMeasure": "m", "factorToBase": 0, "sortOrder": 10000,
                               "details": "no"},
        "details": {"kind": "manufacturer", "name": "D", "details": {
            "gstin": "abc", "pan": 1, "email": "x", "stateCode": "1", "zz": 1, "phone": "ab"}},
        "unknown": {"kind": "salt", "name": "S", "zz": 1}, "blank": {"kind": "salt", "name": "  "},
        "nest": {"kind": "salt", "name": "S", "parentId": core.new_id()},
        "details kind": {"kind": "salt", "name": "S", "details": {"city": "Surat"}},
        "pan mismatch": {"kind": "manufacturer", "name": "M", "details": {
            "gstin": "24aadcs3124k1zn", "pan": "ABCDE1234F"}},
    }.items():
        call(f"refused {label}", "POST", "/masters", json=body)
    cipla = call("create", "POST", "/masters", json={
        "kind": "manufacturer", "name": " Cipla   Ltd ", "code": " CIP ", "description": "",
        "details": {"city": " Surat ", "website": " ", "gstin": "24aadcs3124k1zn"}})["id"]
    sun = call("create sun", "POST", "/masters",
               json={"kind": "manufacturer", "name": "Sun Pharma", "sortOrder": "5"})["id"]
    brand = call("create brand", "POST", "/masters",
                 json={"kind": "brand", "name": "Crocin", "manufacturerId": cipla})["id"]
    strip = call("create strip", "POST", "/masters", json={
        "kind": "unit", "name": "Strip", "baseUnitId": tablet, "factorToBase": "10"})["id"]
    call("create duplicate", "POST", "/masters", json={"kind": "manufacturer", "name": "cipla ltd"})
    call("create duplicate unit", "POST", "/masters", json={"kind": "unit", "name": "tablet"})
    core.add(engine, "pharmacy_medicines", tenantId=clinic["tenant"], code="M1", name="Item",
             genericName="g", category="", manufacturer="Cipla Ltd", mrp=1, purchasePrice=1,
             sellingPrice=1, manufacturerId=cipla)
    call("list", "GET", q + "manufacturer")
    call("list search", "GET", q + "manufacturer&search=cip&limit=1&page=1")
    call("list page", "GET", q + "unit&limit=3&page=2")
    call("list brand", "GET", q + "brand")
    call("list bad", "GET", "/masters?kind=x&page=0&limit=500&parentId=1&includeRetired=false&z=1")
    call("summary", "GET", "/masters/summary")
    call("convert", "GET", f"/masters/convert?quantity=2.5&fromUnitId={strip}&toUnitId={tablet}")
    call("convert back", "GET", f"/masters/convert?quantity=25&fromUnitId={tablet}&toUnitId={strip}")
    call("convert measure", "GET", f"/masters/convert?quantity=1&fromUnitId={ml}&toUnitId={tablet}")
    call("convert unrelated", "GET",
         f"/masters/convert?quantity=1&fromUnitId={strip}&toUnitId={ml}")
    call("convert unknown", "GET",
         f"/masters/convert?quantity=1&fromUnitId={core.new_id()}&toUnitId={ml}")
    call("convert bad", "GET", "/masters/convert?quantity=-1&fromUnitId=1")
    call("bad id and body", "PUT", "/masters/abc", json={"zz": 1})
    call("update bad body", "PUT", f"/masters/{cipla}", json={"name": 1, "details": {"zz": 1}})
    call("update same", "PUT", f"/masters/{cipla}", json={})
    call("update rename", "PUT", f"/masters/{cipla}", json={"name": "Cipla", "code": "C2"})
    call("update clash", "PUT", f"/masters/{cipla}", json={"name": "sun pharma"})
    call("update blank", "PUT", f"/masters/{cipla}", json={"name": " "})
    call("update null code", "PUT", f"/masters/{cipla}", json={"code": None})
    call("update self parent", "PUT", f"/masters/{brand}", json={"parentId": brand})
    call("update no nest", "PUT", f"/masters/{cipla}", json={"parentId": brand})
    call("update self base", "PUT", f"/masters/{strip}", json={"baseUnitId": strip})
    call("update factor", "PUT", f"/masters/{strip}", json={"factorToBase": 15, "details": None})
    call("switch off system", "PUT", f"/masters/{tablet}", json={"isActive": False})
    call("update foreign", "PUT", f"/masters/{cipla}", clinic=other, json={"name": "x"})
    call("delete system", "DELETE", f"/masters/{tablet}")
    call("delete used", "DELETE", f"/masters/{cipla}")
    call("delete bad id", "DELETE", "/masters/1")
    call("delete foreign", "DELETE", f"/masters/{brand}", clinic=other)
    call("merge bad", "POST", f"/masters/abc/merge", json={})
    call("merge self", "POST", f"/masters/{cipla}/merge", json={"intoId": cipla})
    call("merge kinds", "POST", f"/masters/{cipla}/merge", json={"intoId": brand})
    call("merge missing", "POST", f"/masters/{cipla}/merge", json={"intoId": core.new_id()})
    call("merge", "POST", f"/masters/{cipla}/merge", json={"intoId": sun})
    call("merge again", "POST", f"/masters/{cipla}/merge", json={"intoId": sun})
    call("update merged", "PUT", f"/masters/{cipla}", json={"name": "y"})
    call("list retired", "GET", q + "manufacturer&includeRetired=true")
    call("delete", "DELETE", f"/masters/{brand}")
    call("delete again", "DELETE", f"/masters/{brand}")
    call("needs permission", "GET", q + "unit", who="nobody")
    call("reader cannot write", "POST", "/masters", who="nobody", json={})
    call.journal(engine)
    call.rows(engine, "items", 'SELECT manufacturer FROM pharmacy_medicines WHERE "tenantId" = :t')
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def results(app):
    return core.results_of(run, app)


def test_statuses(results):
    for step in ("create", "create sun", "create brand", "create strip"):
        assert results[step][0] == 201, results[step]
    for step in ("list", "convert", "update rename", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["merge"][0] == 201
    assert results["needs permission"][0] == 403


def test_same_responses_as_nestjs(app, results):
    core.compare(run, app, results)
