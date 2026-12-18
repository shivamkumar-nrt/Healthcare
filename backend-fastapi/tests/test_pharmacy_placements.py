"""An item's shelves per branch, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t, main, north = found["tenant"], found["branch"], found["north"]
    plain = medicine(engine, t, "Plain", "M1")
    cold = medicine(engine, t, "Cold", "M2", isRefrigerated=True)

    def shelf(branch, code, **extra):
        return insert(engine, "pharmacy_storage_locations", tenantId=t, branchId=branch,
                      nodeType="Shelf", code=code, fullCode=code, name=f"Shelf {code}", **extra)

    a, b, c = shelf(main, "A1"), shelf(main, "A2"), shelf(main, "A3", isRefrigerated=True)
    retired = shelf(main, "OLD", isActive=False)
    far = shelf(north, "N1")
    call = Recorder(client, "/api/v1/pharmacy/medicines", found)
    missing = str(uuid.uuid4())
    P = f"/{plain}/placements"

    call("empty", "GET", P)
    call("bad id", "GET", "/abc/placements")
    call("missing", "GET", f"/{missing}/placements")
    call("query faults", "GET", P + "?branchId=x&zz=1")
    call("faults", "PUT", P, json={})
    call("faults rows", "PUT", P, json={"branchId": "x", "locations": [{}, {"isPrimary": 1}, 2]})
    call("bad both", "PUT", "/abc/placements", json={"branchId": "x", "locations": "y"})
    call("too many", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": str(uuid.uuid4())} for _ in range(21)]})
    call("missing medicine", "PUT", f"/{missing}/placements",
         json={"branchId": main, "locations": []})
    call("twice", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": a}, {"storageLocationId": a}]})
    call("two primaries", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": a, "isPrimary": True}, {"storageLocationId": b, "isPrimary": True}]})
    call("unknown shelf", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": missing}]})
    call("other branch", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": far}]})
    call("retired", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": retired}]})
    call("warm", "PUT", f"/{cold}/placements", json={"branchId": main, "locations": [
        {"storageLocationId": a}]})
    call("clerk other branch", "PUT", P, who="clerk", json={"branchId": main, "locations": []})
    call("set", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": a}, {"storageLocationId": b}]})
    call("set again", "PUT", P, json={"branchId": main, "locations": [
        {"storageLocationId": b, "isPrimary": True}, {"storageLocationId": a},
        {"storageLocationId": c}]})
    call("set cold", "PUT", f"/{cold}/placements", json={"branchId": main, "locations": [
        {"storageLocationId": c}]})
    call("north", "PUT", P, json={"branchId": north, "locations": [
        {"storageLocationId": far, "isPrimary": False}]})
    call("list", "GET", P)
    call("list main", "GET", P + f"?branchId={main}")
    call("list clerk", "GET", P, who="clerk")
    call("list clerk main", "GET", P + f"?branchId={main}", who="clerk")
    call("clear", "PUT", P, json={"branchId": main, "locations": []})
    call("list after", "GET", P)
    for step, method in (("list", "GET"), ("set", "PUT")):
        call(f"no permission {step}", method, P, json={}, who="nobody")
    other = Recorder(client, "/api/v1/pharmacy/medicines", clinic(engine), names=call.names)
    other("foreign list", "GET", P)
    other("foreign set", "PUT", P, json={"branchId": other.clinic["branch"], "locations": []})
    call.raw += other.raw
    with engine.connect() as cn:
        for step, sql in (
            ("medicines", 'SELECT code, "storageLocationId", "rackLocation" FROM pharmacy_medicines'
                          ' WHERE "tenantId" = :t ORDER BY code'),
            ("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM'
                        ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", action')):
            call.note(step, [[str(x) if isinstance(x, uuid.UUID) else x for x in r]
                             for r in cn.execute(text(sql), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_placements(results):
    for step in ("empty", "set", "list", "list main"):
        assert results[step][0] == 200, (step, results[step])
    assert len(results["list main"][1]["data"]["placements"]) == 3
    assert results["list main"][1]["data"]["placements"][0]["isPrimary"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)

