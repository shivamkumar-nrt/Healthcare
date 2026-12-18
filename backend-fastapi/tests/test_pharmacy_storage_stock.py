"""Stock rolled up the storage tree, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t, main, north = found["tenant"], found["branch"], found["north"]

    def node(branch, node_type, code, parent=None, **extra):
        return insert(engine, "pharmacy_storage_locations", tenantId=t, branchId=branch,
                      nodeType=node_type, code=code, fullCode=code, parentId=parent,
                      name=f"Node {code}", **extra)

    room = node(main, "Room", "R1")
    rack = node(main, "Rack", "R1-A", room)
    shelf1 = node(main, "Shelf", "R1-A-1", rack)
    shelf2 = node(main, "Shelf", "R1-A-2", rack)
    node(main, "Shelf", "R1-A-3", rack, isActive=False)
    far = node(north, "Shelf", "N1")
    on_shelf = medicine(engine, t, "Alpha", "M1", storageLocationId=shelf1)
    split = medicine(engine, t, "Beta", "M2")
    text_only = medicine(engine, t, "Gamma", "M3", rackLocation="r1-a-2")
    loose = medicine(engine, t, "Delta", "M4")
    empty = medicine(engine, t, "Epsilon", "M5", storageLocationId=shelf2)
    elsewhere = medicine(engine, t, "Zeta", "M6")
    for place, primary, item in ((shelf1, True, split), (shelf2, False, split), (far, True, elsewhere)):
        insert(engine, "pharmacy_medicine_placements", tenantId=t, branchId=main
               if place != far else north, medicineId=item, storageLocationId=place,
               isPrimary=primary)
    batches = {}
    for n, (item, qty, price) in enumerate(((on_shelf, 10, 2.5), (split, 4, 10), (text_only, 7, 1),
                                            (loose, 3, 100), (elsewhere, 5, 4))):
        batches[item] = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=item,
                               batchNo=f"B{n}", expiryDate="2030-01-01", stockQty=qty,
                               purchasePrice=price)
    call = Recorder(client, "/api/v1/pharmacy/storage-locations/stock", found)
    missing = str(uuid.uuid4())

    call("empty tree", "GET", "", who="checker")
    call("faults", "GET", f"?branchId=x&storageLocationId=y&zz=1&includeUnplaced=maybe")
    call("missing node", "GET", f"?storageLocationId={missing}")
    call("node other branch", "GET", f"?storageLocationId={shelf1}&branchId={north}")
    call("single", "GET")
    call("single unplaced", "GET", "?includeUnplaced=true&withStockOnly=false")
    call("single node", "GET", f"?storageLocationId={rack}&includeUnplaced=true")
    call("single stock only", "GET", f"?storageLocationId={room}&withStockOnly=true")
    call("single branch", "GET", f"?branchId={north}")
    call("clerk", "GET", "", who="clerk")
    with engine.begin() as c:
        c.execute(text('INSERT INTO pharmacy_pos_settings ("tenantId", "enableMultiplePharmacies")'
                       " VALUES (:t, true)"), {"t": t})
    counter = insert(engine, "pharmacy_locations", tenantId=t, name="Counter", code="C1", stockMode="independent",
                     branchId=main)
    for item, qty, where in ((on_shelf, 6, {"pharmacyId": counter}),
                             (split, 2, {"warehouseBranchId": main, "locationType": "warehouse"}),
                             (loose, 9, {"departmentStoreId": insert(
                                 engine, "pharmacy_department_stores", tenantId=t, name="Ward", code="W1",
                                 branchId=main), "locationType": "department"})):
        insert(engine, "pharmacy_stock_balances", tenantId=t, medicineId=item,
               batchId=batches[item], stockQty=qty,
               **({"locationType": "pharmacy"} | where))
    call("multi", "GET", "?includeUnplaced=true")
    call("multi branch", "GET", f"?branchId={main}&storageLocationId={shelf1}")
    call("no permission", "GET", who="nobody")
    other = Recorder(client, "/api/v1/pharmacy/storage-locations/stock", clinic(engine),
                     names=call.names)
    other("foreign node", "GET", f"?storageLocationId={shelf1}")
    other("foreign", "GET")
    call.raw += other.raw
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_storage_stock(results):
    for step in ("single", "single unplaced", "single node", "multi"):
        assert results[step][0] == 200, (step, results[step])
    assert results["single"][1]["data"]["totals"]["itemCount"] >= 3
    assert results["single node"][1]["data"]["items"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
