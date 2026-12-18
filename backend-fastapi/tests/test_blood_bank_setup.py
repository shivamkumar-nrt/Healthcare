"""Banks, storage, masters, settings and lookups, compared with NestJS."""

import os

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import blood_bank_support as bb
from tests import scenario
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

MISSING = "00000000-0000-7000-8000-000000000000"


def run(client, engine):
    clinic, other = bb.seed(engine), bb.seed(engine)
    call = bb.Recorder(client, clinic)
    foreign = {"name": "Foreign"}

    # --- banks
    first = call("bank create", "POST", "/banks", json={
        "name": "  Central Bank ", "branchId": clinic["branch"], "licenseNumber": " L-1 ",
        "address": "1 Road", "city": "Pune", "state": "MH", "country": "IN",
        "contactNumber": "999", "email": "bank@example.test", "operatingHours": "24x7",
        "responsibleOfficer": "Dr A", "configuration": {"beds": 2}})["data"]
    bank = first["id"]
    call.alias(bank, "bank")
    second = call("bank create minimal", "POST", "/banks", json={"name": "Annex"})["data"]["id"]
    for step, body in {
        "empty": {}, "types": {"name": 5, "email": "x", "branchId": "no", "configuration": []},
        "long": {"name": "x" * 161, "city": "c" * 101}, "blank": {"name": "   "},
        "unknown": {"name": "n", "code": "Z"}, "foreign branch": {"name": "n", "branchId": MISSING},
        "null name": {"name": None},
    }.items():
        call(f"bank validation {step}", "POST", "/banks", json=body)
    call("bank list", "GET", "/banks")
    call("bank list filtered", "GET", "/banks",
         params={"search": "cen", "filter.status": "$in:ACTIVE,INACTIVE", "sortBy": "code:DESC",
                 "limit": 1})
    call("bank get", "GET", f"/banks/{bank}")
    call("bank get missing", "GET", f"/banks/{MISSING}")
    call("bank get bad id", "GET", "/banks/nope")
    call("bank update", "PATCH", f"/banks/{bank}", json={"name": "Central", "city": None,
                                                          "address": "2 Road"})
    call("bank update empty", "PATCH", f"/banks/{bank}", json={})
    call("bank update blank", "PATCH", f"/banks/{bank}", json={"name": ""})
    call("bank status bad", "PATCH", f"/banks/{bank}/status", json={"status": "GONE"})
    call("bank status off", "PATCH", f"/banks/{second}/status", json={"status": "INACTIVE"})
    foreign_headers = scenario.headers(other, "director")
    call("bank other clinic", "GET", f"/banks/{bank}", who=foreign_headers)
    call("bank other clinic update", "PATCH", f"/banks/{bank}", who=foreign_headers, json=foreign)

    # --- storage
    call("area on inactive bank", "POST", "/storage-locations",
         json={"bloodBankId": second, "level": "AREA", "name": "A"})
    area = call("area", "POST", "/storage-locations",
                json={"bloodBankId": bank, "level": "AREA", "name": " Cold room "})["data"]["id"]
    unit = call("unit", "POST", "/storage-locations", json={
        "bloodBankId": bank, "level": "UNIT", "parentId": area, "name": "Fridge",
        "configuration": {"t": 4}})["data"]["id"]
    for step, body in {
        "empty": {}, "area with parent": {"bloodBankId": bank, "level": "AREA", "name": "x",
                                          "parentId": area},
        "shelf no parent": {"bloodBankId": bank, "level": "SHELF", "name": "x"},
        "shelf under area": {"bloodBankId": bank, "level": "SHELF", "name": "x",
                             "parentId": area},
        "unknown parent": {"bloodBankId": bank, "level": "SHELF", "name": "x",
                           "parentId": MISSING},
        "unknown bank": {"bloodBankId": MISSING, "level": "AREA", "name": "x"},
    }.items():
        call(f"storage validation {step}", "POST", "/storage-locations", json=body)
    call("storage list", "GET", "/storage-locations")
    call("storage roots", "GET", "/storage-locations",
         params={"filter.parentId": "$null", "filter.bloodBankId": bank})
    call("storage get", "GET", f"/storage-locations/{unit}")
    call("storage update", "PATCH", f"/storage-locations/{unit}", json={"name": "Freezer"})
    call("storage update fixed field", "PATCH", f"/storage-locations/{unit}",
         json={"level": "AREA"})
    call("deactivate parent first", "PATCH", f"/storage-locations/{area}/status",
         json={"status": "INACTIVE"})
    call("deactivate child", "PATCH", f"/storage-locations/{unit}/status",
         json={"status": "INACTIVE"})
    call("deactivate parent", "PATCH", f"/storage-locations/{area}/status",
         json={"status": "INACTIVE"})
    call("reactivate child first", "PATCH", f"/storage-locations/{unit}/status",
         json={"status": "ACTIVE"})
    call("reactivate parent", "PATCH", f"/storage-locations/{area}/status",
         json={"status": "ACTIVE"})

    # --- masters
    component = call("master component", "POST", "/masters", json={
        "type": "COMPONENT", "name": " Packed Red Cells ", "description": " d ",
        "sortOrder": "2", "config": {"shelfLifeHours": 1008}})["data"]["id"]
    call("master test type", "POST", "/masters",
         json={"type": "TEST_TYPE", "name": "HIV", "config": {"mandatory": True}})
    call("master symbols", "POST", "/masters", json={"type": "DISPOSAL_REASON", "name": "***"})
    call("master clash slug", "POST", "/masters",
         json={"type": "COMPONENT", "name": "Packed-Red-Cells", "isActive": False})
    for step, body in {
        "duplicate": {"type": "COMPONENT", "name": "packed red cells"},
        "empty": {}, "types": {"type": "NOPE", "name": 1, "sortOrder": "x", "isActive": "y",
                               "config": "z"},
        "range": {"type": "COMPONENT", "name": "r", "sortOrder": -1},
        "shelf": {"type": "COMPONENT", "name": "s", "config": {"shelfLifeHours": 0}},
        "mandatory": {"type": "TEST_TYPE", "name": "m", "config": {"mandatory": "yes"}},
        "large": {"type": "COMPONENT", "name": "l", "config": {"k": "v" * 4001}},
    }.items():
        call(f"master validation {step}", "POST", "/masters", json=body)
    call("master list", "GET", "/masters")
    call("master list filtered", "GET", "/masters",
         params={"filter.type": "COMPONENT", "filter.isActive": "true", "search": "pack"})
    call("master get", "GET", f"/masters/{component}")
    call("master update", "PATCH", f"/masters/{component}",
         json={"name": "PRBC", "sortOrder": 1, "config": {"shelfLifeHours": 840}})
    call("master update type", "PATCH", f"/masters/{component}", json={"type": "TEST_TYPE"})

    # --- settings
    call("settings default", "GET", "/settings")
    call("settings update", "PUT", "/settings", json={
        "nearExpiryHours": "72", "criticalStockThreshold": 3, "reservationExpiryHours": 1.5,
        "requiredUnitTestTypes": ["HIV", "HIV"], "unitNumberPrefix": "PN",
        "compatibilityMatrix": {"A+": ["A+", "O+", "O+"]},
        "disposalRequireDistinctDisposer": True})
    call("settings clear", "PUT", "/settings",
         json={"compatibilityMatrix": None, "nearExpiryHours": None})
    for step, body in {
        "negative": {"nearExpiryHours": -1, "criticalStockThreshold": 1.5},
        "types": {"requiredUnitTestTypes": "HIV", "unitNumberPrefix": "abc",
                  "disposalRequireDistinctApprover": "no", "compatibilityMatrix": []},
        "null flag": {"disposalRequireDistinctApprover": None},
        "null list": {"requiredUnitTestTypes": None},
        "null prefix": {"unitNumberPrefix": None},
        "unknown test": {"requiredScreeningTestTypes": ["NOPE"]},
        "matrix key": {"compatibilityMatrix": {"Z": []}},
        "matrix value": {"compatibilityMatrix": {"A+": "O+"}},
        "matrix group": {"compatibilityMatrix": {"A+": ["X"]}},
        "unknown": {"nope": 1},
    }.items():
        call(f"settings {step}", "PUT", "/settings", json=body)
    call("settings after", "GET", "/settings")

    # --- lookups
    bb.one(engine, 'INSERT INTO blood_bank_donors ("tenantId", "donorNumber", "fullName",'
                   ' "dateOfBirth", gender, "bloodGroup") VALUES (:t, \'DNR-1\', \'Zed_1\','
                   " '1990-01-01', 'MALE', 'O+')", t=clinic["tenant"])
    call("lookup banks", "GET", "/lookups/banks")
    call("lookup masters", "GET", "/lookups/masters", params={"type": "COMPONENT"})
    call("lookup masters none", "GET", "/lookups/masters")
    call("lookup masters extra", "GET", "/lookups/masters", params={"type": "COMPONENT",
                                                                    "x": "1"})
    call("lookup donors", "GET", "/lookups/donors", params={"search": " zed_ "})
    call("lookup donors long", "GET", "/lookups/donors", params={"search": "x" * 81})
    call("lookup storage", "GET", "/lookups/storage-locations", params={"bloodBankId": bank})
    call("lookup storage none", "GET", "/lookups/storage-locations")
    call("lookup staff", "GET", "/lookups/staff")
    call("lookup staff search", "GET", "/lookups/staff", params={"search": "check"})
    call("lookup workflow", "GET", "/lookups/workflow-settings")

    # --- access
    call("no permission", "GET", "/banks", who="nobody")
    call("no permission lookup", "GET", "/lookups/banks", who="nobody")
    call("no token", "GET", "/banks", who={"x-tenant-subdomain": clinic["slug"]})

    # --- deletes
    call("master delete", "DELETE", f"/masters/{component}")
    call("master delete again", "DELETE", f"/masters/{component}")
    bb.one(engine, 'INSERT INTO blood_bank_requests ("tenantId", "requestNumber", "bloodBankId",'
                   ' "patientId", "componentCode", "bloodGroup", quantity, priority,'
                   ' "requiredAt", "requestedByUserId") VALUES (:t, \'R-1\', :b, :p, \'X\','
                   " 'O+', 1, 'ROUTINE', now(), :u)", t=clinic["tenant"], b=second,
           p=bb.patient(engine, clinic), u=clinic["users"]["director"])
    call("bank delete in use", "DELETE", f"/banks/{second}")
    call("bank delete", "DELETE", f"/banks/{bank}")
    call("bank delete again", "DELETE", f"/banks/{bank}")
    call("bank list after", "GET", "/banks")

    audit = bb.rows(engine, 'SELECT action::text, "entityType", "actorNamespace", "oldData",'
                            ' "newData" FROM activity_logs WHERE "tenantId" = :t'
                            ' ORDER BY "createdAt", id', t=clinic["tenant"])
    call.log.append(("audit", 0, call.clean(audit)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_setup(results):
    assert results["bank create"][0] == 201
    assert results["bank create"][1]["data"]["code"] == "BNK-001"
    assert results["unit"][1]["data"]["code"] == "UN-001"
    assert results["master component"][1]["data"]["code"] == "PACKED_RED_CELLS"
    assert results["master clash slug"][1]["data"]["code"] == "PACKED_RED_CELLS_2"
    assert results["settings after"][1]["data"]["unitNumberPrefix"] == "PN"
    assert results["no permission"][0] == 403
    assert results["bank delete in use"][0] == 409


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
