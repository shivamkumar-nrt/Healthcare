"""Storage tree and shelf assignment, compared with NestJS."""

import pytest

from tests.pharmacy_core import Calls, add, app_fixture, clinic, compare, new_id, results_of

WHERE = "/storage-locations"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    mine, other = clinic(engine), clinic(engine)
    second = add(engine, "branches", tenantId=mine["tenant"], name="Second", code="B2")
    medicine = add(engine, "pharmacy_medicines", tenantId=mine["tenant"], code="M1", name="Cream",
                   category="Others", genericName="G", manufacturer="Acme", mrp=10, purchasePrice=5, sellingPrice=8)
    cold = add(engine, "pharmacy_medicines", tenantId=mine["tenant"], code="M2", name="Vaccine",
               category="Others", genericName="G", manufacturer="Acme", mrp=10, purchasePrice=5, sellingPrice=8, isRefrigerated=True)
    call = Calls(client, mine, {second: "<second>", medicine: "<medicine>", cold: "<cold>"})
    branch = mine["branch"]

    def make(step, **body):
        data = call(step, "POST", WHERE, json={"branchId": branch, **body})
        if data and "id" in data:
            call.names[data["id"]] = f"<{step}>"
            return data["id"]
        return new_id()

    call("bad create", "POST", WHERE, json={"nodeType": "Box", "code": "a-b", "name": "",
                                            "minCelsius": "x", "maxCelsius": 99, "extra": 1,
                                            "notes": 5})
    call("empty create", "POST", WHERE, json={})
    room = make("room", nodeType="Room", code="dw1", name=" Dispensing ", notes="  ")
    rack = make("rack", nodeType="Rack", code="R10", name="Rack ten", parentId=room,
                minCelsius=2, maxCelsius="8.5", isRefrigerated="false")
    shelf = make("shelf", nodeType="Shelf", code="S1", name="Shelf", parentId=rack)
    make("rack2", nodeType="Rack", code="R9", name="Rack nine", parentId=room)
    make("room2", nodeType="Room", code="FR.1", name="Fridge", isRefrigerated=True)
    make("orphan rack", nodeType="Rack", code="X", name="x")
    make("room in room", nodeType="Room", code="X", name="x", parentId=room)
    make("duplicate", nodeType="Room", code="DW1", name="again")
    make("half band", nodeType="Room", code="H", name="h", minCelsius=1)
    make("upside band", nodeType="Room", code="H", name="h", minCelsius=5, maxCelsius=1)
    make("missing parent", nodeType="Rack", code="Z", name="z", parentId=new_id())
    call("parent other branch", "POST", WHERE, json={
        "branchId": second, "nodeType": "Rack", "code": "Q", "name": "q", "parentId": room})

    call("list", "GET", WHERE)
    call("list branch", "GET", f"{WHERE}?branchId={second}")
    call("list bad", "GET", f"{WHERE}?branchId=x&other=1")

    put = f"/medicines/{medicine}/storage-location"
    call("assign", "PATCH", put, json={"storageLocationId": shelf})
    call("reassign", "PATCH", put, json={"storageLocationId": rack})
    call("warm vaccine", "PATCH", f"/medicines/{cold}/storage-location",
         json={"storageLocationId": shelf})
    call("assign missing", "PATCH", put, json={"storageLocationId": new_id()})
    call("assign missing medicine", "PATCH", f"/medicines/{new_id()}/storage-location", json={})
    call("assign bad both", "PATCH", "/medicines/x/storage-location",
         json={"storageLocationId": "y", "z": 1})
    call("assign bad id", "PATCH", "/medicines/x/storage-location", json={})

    one = f"{WHERE}/{room}"
    call("rename", "PATCH", one, json={"code": "dw2", "name": "Main", "notes": "note"})
    call("band", "PATCH", f"{WHERE}/{rack}", json={"minCelsius": 3, "isRefrigerated": True})
    call("drop half", "PATCH", f"{WHERE}/{rack}", json={"minCelsius": None})
    call("cycle", "PATCH", one, json={"parentId": shelf})
    call("self", "PATCH", one, json={"parentId": room})
    call("cannot sit", "PATCH", f"{WHERE}/{rack}", json={"parentId": shelf.upper()})
    call("to root", "PATCH", f"{WHERE}/{rack}", json={"parentId": None})
    call("unknown parent", "PATCH", f"{WHERE}/{shelf}", json={"parentId": new_id()})
    call("move", "PATCH", f"{WHERE}/{shelf}", json={"parentId": room})
    call("retire", "PATCH", f"{WHERE}/{shelf}", json={"isActive": False})
    call("retired shelf", "PATCH", put, json={"storageLocationId": shelf})
    call("list after", "GET", WHERE)
    call("list all", "GET", f"{WHERE}?includeInactive=true")
    call("patch bad both", "PATCH", f"{WHERE}/x", json={"code": "-", "minCelsius": -50})
    call("patch bad id", "PATCH", f"{WHERE}/x", json={})
    call("patch missing", "PATCH", f"{WHERE}/{new_id()}", json={})

    call("delete used", "DELETE", one)
    call("delete placed", "DELETE", f"{WHERE}/{rack}")
    call("unassign", "PATCH", put, json={"storageLocationId": None})
    call("unassign again", "PATCH", put, json={})
    call("delete rack", "DELETE", f"{WHERE}/{rack}")
    call("delete again", "DELETE", f"{WHERE}/{rack}")
    call("delete bad", "DELETE", f"{WHERE}/x")

    call("nobody list", "GET", WHERE, who="nobody")
    call("reader create", "POST", WHERE, who="nobody", json={})
    call("nobody delete", "DELETE", one, who="nobody")
    call("foreign list", "GET", WHERE, clinic=other)
    call("foreign patch", "PATCH", one, clinic=other, json={"name": "n"})
    call("foreign delete", "DELETE", one, clinic=other)
    call("foreign assign", "PATCH", put, clinic=other, json={})
    call.rows(engine, "medicines", 'SELECT code, "storageLocationId", "rackLocation"'
              ' FROM pharmacy_medicines WHERE "tenantId" = :t ORDER BY code')
    call.rows(engine, "placements", 'SELECT "storageLocationId", "isPrimary"'
              ' FROM pharmacy_medicine_placements WHERE "tenantId" = :t ORDER BY "createdAt", id')
    call.rows(engine, "nodes", 'SELECT "fullCode", code, name, "minCelsius", "maxCelsius",'
              ' "isActive", notes, "deletedAt" IS NULL FROM pharmacy_storage_locations'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", id')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_storage_tree(ours):
    for step in ("room", "rack", "list", "assign", "rename", "delete rack", "list all"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["delete used"][0] == 409
    assert ours["nobody list"][0] == 403


def test_storage_matches_nest(app, ours):
    compare(run, app, ours)
