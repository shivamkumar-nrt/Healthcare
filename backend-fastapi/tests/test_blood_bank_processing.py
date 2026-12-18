"""Collections, units, testing and components, compared with NestJS."""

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
    tenant = clinic["tenant"]
    call = bb.Recorder(client, clinic)
    foreign = scenario.headers(other, "director")

    bank = call("bank", "POST", "/banks", json={"name": "Main"})["data"]["id"]
    second = call("bank two", "POST", "/banks", json={"name": "Annex"})["data"]["id"]
    closed = call("bank closed", "POST", "/banks", json={"name": "Old"})["data"]["id"]
    call("bank close", "PATCH", f"/banks/{closed}/status", json={"status": "INACTIVE"})
    shelf = call("area", "POST", "/storage-locations",
                 json={"bloodBankId": bank, "level": "AREA", "name": "Cold"})["data"]["id"]
    far = call("area two", "POST", "/storage-locations",
               json={"bloodBankId": second, "level": "AREA", "name": "Far"})["data"]["id"]
    for step, kind, name, config in (
            ("hiv", "TEST_TYPE", "HIV", None), ("hbs", "TEST_TYPE", "HBSAG", None),
            ("abo", "TEST_TYPE", "ABO", None),
            ("prbc", "COMPONENT", "PRBC", {"shelfLifeHours": 1008}),
            ("ffp", "COMPONENT", "FFP", {"shelfLifeHours": 8760.25}),
            ("plt", "COMPONENT", "PLT", None), ("ctype", "COLLECTION_TYPE", "VOL", None),
            ("dtype", "DONATION_TYPE", "WB", None)):
        body = {"type": kind, "name": name, **({"config": config} if config else {})}
        call(f"master {step}", "POST", "/masters", json=body)
    call("settings", "PUT", "/settings", json={
        "requiredUnitTestTypes": ["HIV", "HBSAG"], "unitNumberPrefix": "PN",
        "assessmentValidityHours": 100000})
    bb.one(engine, 'INSERT INTO blood_bank_donation_rules ("tenantId", name, "intervalValue",'
                   ' "intervalUnit", "effectiveFrom") VALUES (:t, \'R\', 90, \'DAYS\','
                   " '2020-01-01')", t=tenant)

    def donor(number, name, group="O+", status="ACTIVE", screened=True):
        donor_id = bb.one(
            engine, 'INSERT INTO blood_bank_donors ("tenantId", "donorNumber", "fullName",'
                    ' "dateOfBirth", gender, "bloodGroup", status) VALUES (:t, :n, :name,'
                    " '1990-01-01', 'MALE', :g, :s)", t=tenant, n=number, name=name, g=group,
            s=status)
        call.alias(donor_id, f"donor {number}")
        if screened:
            bb.one(engine, 'INSERT INTO blood_bank_donor_screenings ("tenantId",'
                           ' "screeningNumber", "donorNumberRef", "donorId", "bloodBankId",'
                           ' "testType", "resultStatus", "verifiedAt") VALUES (:t, :s, :n, :d,'
                           " :b, 'HIV', 'ACCEPTABLE', now())", t=tenant, s=f"S-{number}",
                   n=number, d=donor_id, b=bank)
        return donor_id

    def assessment(donor_id, status="ELIGIBLE"):
        found = bb.one(
            engine, 'INSERT INTO blood_bank_donor_assessments ("tenantId", "donorId",'
                    ' "bloodBankId", "assessedByUserId", status) VALUES (:t, :d, :b, :u, :s)',
            t=tenant, d=donor_id, b=bank, u=clinic["users"]["director"], s=status)
        call.alias(found, f"assessment {len(call.ids)}")
        return found

    def body(donor_id, assessment_id, **extra):
        return {"donorId": donor_id, "bloodBankId": bank, "assessmentId": assessment_id,
                "volumeMl": 450, **extra}

    donors = [donor(f"DNR-{i}", f"Donor {i}", group) for i, group in
              enumerate(("O+", "A-", "B+", "AB+", "O-"), start=1)]
    assessments = [assessment(d) for d in donors]
    one, a1 = donors[0], assessments[0]

    # --- collections
    for step, payload in {
        "empty": {},
        "types": {"donorId": "x", "bloodBankId": 1, "assessmentId": None, "volumeMl": "abc",
                  "collectedAt": "soon", "collectorUserId": "me", "notes": 5},
        "range": {**body(one, a1), "volumeMl": 5001, "collectionType": "c" * 61,
                  "equipmentReference": "e" * 121},
        "fraction": {**body(one, a1), "volumeMl": 1.5},
        "zero": {**body(one, a1), "volumeMl": 0},
        "unknown": {**body(one, a1), "nope": 1},
        "future": body(one, a1, collectedAt="2099-01-01T00:00:00Z"),
        "no bank": {**body(one, a1), "bloodBankId": MISSING},
        "closed bank": {**body(one, a1), "bloodBankId": closed},
        "bad collection type": body(one, a1, collectionType="NOPE"),
        "bad donation type": body(one, a1, donationType="NOPE"),
        "no donor": body(MISSING, a1),
        "no assessment": body(one, MISSING),
        "foreign assessment": body(one, assessments[1]),
    }.items():
        call(f"collect {step}", "POST", "/collections", json=payload)
    tired = donor("DNR-6", "Tired", status="INACTIVE", screened=False)
    call("collect ineligible", "POST", "/collections",
         json=body(tired, assessment(tired, "PERMANENTLY_DEFERRED")))

    first = call("collect", "POST", "/collections", json=body(
        one, a1, collectionType=" VOL ", donationType="WB", volumeMl="450",
        collectedAt="2026-09-10T08:30:00Z", equipmentReference=" bag 1 ", notes=" ok ",
        collectorUserId=clinic["users"]["checker"]))["data"]["id"]
    call.alias(first, "collection 1")
    call("collect reuse", "POST", "/collections", json=body(one, a1))
    others = []
    for index in (1, 2, 3):
        made = call(f"collect {index + 1}", "POST", "/collections", json=body(
            donors[index], assessments[index],
            collectedAt=f"2026-09-1{index}T09:00:00Z"))["data"]["id"]
        others.append(made)

    call("collection get", "GET", f"/collections/{first}")
    call("collection get missing", "GET", f"/collections/{MISSING}")
    call("collection get bad id", "GET", "/collections/nope")
    call("collection other clinic", "GET", f"/collections/{first}", who=foreign)
    call("complete other clinic", "POST", f"/collections/{first}/complete", who=foreign)
    call("complete missing", "POST", f"/collections/{MISSING}/complete")
    call("complete bad id", "POST", "/collections/nope/complete")

    units = []
    for index, collection in enumerate([first, *others[:2]]):
        done = call(f"complete {index}", "POST", f"/collections/{collection}/complete")["data"]
        units.append(done["unitId"])
        call.alias(done["unitId"], f"unit {index}")
    call("complete again", "POST", f"/collections/{first}/complete")
    call("abort completed", "POST", f"/collections/{first}/abort", json={"reason": "late"})
    for step, payload in {"empty": {}, "short": {"reason": "  ab  "}, "long": {"reason": "x" * 1001},
                          "type": {"reason": 5}}.items():
        call(f"abort {step}", "POST", f"/collections/{others[2]}/abort", json=payload)
    call("abort bad id", "POST", "/collections/nope/abort", json={})
    call("abort", "POST", f"/collections/{others[2]}/abort", json={"reason": "  Fainted  "})
    call("abort again", "POST", f"/collections/{others[2]}/abort", json={"reason": "again"})
    call("complete aborted", "POST", f"/collections/{others[2]}/complete")
    call("collect after abort", "POST", "/collections",
         json=body(donors[3], assessments[3], collectedAt="2026-09-14T09:00:00Z"))
    call("collect too soon", "POST", "/collections",
         json=body(one, assessment(one), collectedAt="2026-09-20T09:00:00Z"))

    call("collections", "GET", "/collections", params={"bloodBankId": bank})
    for step, params in {
        "bank": {"bloodBankId": bank, "limit": 2, "page": 2},
        "bank two": {"bloodBankId": second},
        "donor": {"donorId": one}, "status": {"status": "ABORTED"},
        "group": {"bloodGroup": "A-"}, "collector": {"collector": clinic["users"]["checker"]},
        "range": {"from": "2026-09-11", "to": "2026-09-12"},
        "exact to": {"to": "2026-09-11T09:00:00Z"},
        "search number": {"search": " col-2026-000001"}, "search unit": {"search": "PN-"},
        "search none": {"search": "%"}, "sort": {"sortBy": "collectionNumber:ASC"},
        "sort unknown": {"sortBy": "donorId:ASC"},
    }.items():
        call(f"collections {step}", "GET", "/collections",
             params={"bloodBankId": bank, **params})
    for step, params in {
        "types": {"page": 0, "limit": 101, "bloodBankId": "x", "status": "NO", "bloodGroup": "Z",
                  "collector": "x", "from": "x", "to": "y", "search": "s" * 61},
        "unknown": {"filter.tenantId": MISSING},
    }.items():
        call(f"collections bad {step}", "GET", "/collections", params=params)

    # --- units
    call("units", "GET", "/units", params={"bloodBankId": bank})
    for step, params in {
        "filtered": {"bloodBankId": bank, "bloodGroup": "O+", "status": "COLLECTED",
                     "donorId": one},
        "range": {"from": "2026-09-11", "to": "2026-09-11"},
        "search": {"search": "000002"}, "sort": {"sortBy": "unitNumber:DESC", "limit": 1},
        "bad": {"status": "NO", "bloodGroup": "Z", "donorId": "x", "bloodBankId": "y",
                "extra": "1"},
    }.items():
        call(f"units {step}", "GET", "/units", params={"bloodBankId": bank, **params})
    call("unit get", "GET", f"/units/{units[0]}")
    call("unit get missing", "GET", f"/units/{MISSING}")
    call("unit get bad id", "GET", "/units/nope")
    call("unit other clinic", "GET", f"/units/{units[0]}", who=foreign)

    # --- testing
    pending = call("tests", "GET", "/testing", params={"unitId": units[0],
                                                       "sortBy": "testType:ASC"})["data"]

    def result(unit_id, test_type, status="ACCEPTABLE", **extra):
        return {"unitId": unit_id, "testType": test_type, "result": "neg",
                "resultStatus": status, **extra}

    for step, payload in {
        "empty": {}, "types": {"unitId": "x", "testType": 1, "result": 2, "resultStatus": "PENDING",
                               "remarks": 3, "labReference": "l" * 81},
        "blank": {"unitId": units[0], "testType": "  ", "result": " ", "resultStatus": "REACTIVE"},
        "no unit": result(MISSING, "HIV"), "unknown type": result(units[0], "NOPE"),
    }.items():
        call(f"record {step}", "POST", "/testing", json=payload)
    call("release untested", "POST", f"/testing/units/{units[0]}/release")
    hiv = call("record hiv", "POST", "/testing", json=result(
        units[0], " HIV ", result="  non reactive ", remarks=" r ", labReference=" LAB-9 "))["data"]
    hiv_id = hiv["id"]
    call("verify own", "POST", f"/testing/{hiv_id}/verify")
    call("verify", "POST", f"/testing/{hiv_id}/verify", who="checker")
    call("verify again", "POST", f"/testing/{hiv_id}/verify", who="checker")
    call("cancel verified", "POST", f"/testing/{hiv_id}/cancel", json={"reason": "mistake"})
    hbs = next(t["id"] for t in pending if t["testType"] == "HBSAG")
    call("verify pending", "POST", f"/testing/{hbs}/verify", who="checker")
    call("record hbs", "POST", "/testing", json=result(units[0], "HBSAG"))
    call("release unverified", "POST", f"/testing/units/{units[0]}/release")
    call("cancel empty", "POST", f"/testing/{hbs}/cancel", json={})
    call("cancel bad id", "POST", "/testing/nope/cancel", json={})
    call("cancel missing", "POST", f"/testing/{MISSING}/cancel", json={"reason": "why not"})
    call("cancel", "POST", f"/testing/{hbs}/cancel", json={"reason": " wrong tube "})
    call("cancel again", "POST", f"/testing/{hbs}/cancel", json={"reason": "again"})
    call("verify cancelled", "POST", f"/testing/{hbs}/verify", who="checker")
    again = call("record hbs again", "POST", "/testing",
                 json=result(units[0], "HBSAG"), who="checker")["data"]["id"]
    call("verify own checker", "POST", f"/testing/{again}/verify", who="checker")
    call("verify second", "POST", f"/testing/{again}/verify")
    call("verify missing", "POST", f"/testing/{MISSING}/verify")
    call("verify other clinic", "POST", f"/testing/{again}/verify", who=foreign)
    call("record extra", "POST", "/testing", json=result(units[0], "ABO"))
    call("release", "POST", f"/testing/units/{units[0]}/release", who="checker")
    call("release again", "POST", f"/testing/units/{units[0]}/release")
    call("release missing", "POST", f"/testing/units/{MISSING}/release")
    call("release bad id", "POST", "/testing/units/nope/release")
    call("record released", "POST", "/testing", json=result(units[0], "HIV"))
    call("reject released", "POST", f"/testing/units/{units[0]}/reject",
         json={"reason": "too late"})

    call("record reactive", "POST", "/testing", json=result(units[1], "HIV", "REACTIVE"))
    call("unit rejected", "GET", f"/units/{units[1]}")
    call("release rejected", "POST", f"/testing/units/{units[1]}/release")
    call("record rejected", "POST", "/testing", json=result(units[1], "HBSAG"))
    call("reject rejected", "POST", f"/testing/units/{units[1]}/reject",
         json={"reason": "again"})

    call("reject empty", "POST", f"/testing/units/{units[2]}/reject", json={})
    bag = bb.one(engine, 'INSERT INTO blood_bank_components ("tenantId", "componentNumber",'
                         ' "qrToken", "unitId", "componentCode", "bloodBankId", "bloodGroup",'
                         ' "collectedAt", "processedAt", "expiresAt", status, version)'
                         " VALUES (:t, 'X-C01', :q, :u, 'PRBC', :b, 'O+', '2026-09-01',"
                         " '2026-09-01', '2027-09-01', 'RESERVED', 1)", t=tenant,
                 q=f"q-{tenant}", u=units[2], b=bank)
    call.alias(bag, "bag")
    call("reject blocked", "POST", f"/testing/units/{units[2]}/reject", json={"reason": "leak"})
    stock = "UPDATE blood_bank_components SET status = {} WHERE id = :i"
    bb.one(engine, stock.format("'AVAILABLE'"), i=bag)
    # The state machine has no AVAILABLE -> REJECTED move, so this is refused too.
    call("reject available stock", "POST", f"/testing/units/{units[2]}/reject",
         json={"reason": "leak"})
    bb.one(engine, stock.format("'QUARANTINE'"), i=bag)
    call("reject", "POST", f"/testing/units/{units[2]}/reject", json={"reason": " leaking "})
    call("component rejected", "GET", f"/components/{bag}")

    call("tests all", "GET", "/testing", params={"limit": 100, "sortBy": "testType:ASC",
                                                 "unitId": units[0]})
    for step, params in {
        "type": {"testType": "ABO"}, "status": {"resultStatus": "CANCELLED"},
        "performer": {"performer": clinic["users"]["checker"]},
        "search unit": {"search": "000001", "sortBy": "testType:ASC"},
        "search lab": {"search": "lab-9"}, "future": {"from": "2099-01-01"},
        "past": {"to": "2000-01-01"},
        "bad": {"unitId": "x", "testType": "t" * 61, "resultStatus": "NO", "performer": "1"},
    }.items():
        call(f"tests {step}", "GET", "/testing", params={"unitId": units[0], **params})

    # --- components
    def process(unit_id, *items):
        return {"unitId": unit_id, "components": list(items)}

    prbc = {"componentCode": " PRBC ", "volumeMl": "200", "storageLocationId": shelf}
    for step, payload in {
        "empty": {}, "no items": process(units[0]), "not list": {"unitId": units[0],
                                                                  "components": "x"},
        "too many": process(units[0], *[{"componentCode": "PRBC"}] * 11),
        "item types": process("x", {"componentCode": 5, "volumeMl": 0, "storageLocationId": "y",
                                    "extra": 1}),
        "item null": process(units[0], None),
        "duplicate": process(units[0], {"componentCode": "PRBC"}, {"componentCode": "PRBC "}),
        "no unit": process(MISSING, {"componentCode": "PRBC"}),
        "rejected unit": process(units[1], {"componentCode": "PRBC"}),
        "no shelf life": process(units[0], {"componentCode": "PRBC"}, {"componentCode": "PLT"}),
        "unknown code": process(units[0], {"componentCode": "NOPE"}),
        "far location": process(units[0], {"componentCode": "PRBC", "storageLocationId": far}),
    }.items():
        call(f"process {step}", "POST", "/components/process", json=payload)
    call("components before", "GET", "/components", params={"unitId": units[0]})
    made = call("process", "POST", "/components/process",
                json=process(units[0], prbc, {"componentCode": "FFP"}))["data"]["components"]
    call("process again", "POST", "/components/process", json=process(units[0], prbc))
    call("release processed", "POST", f"/testing/units/{units[0]}/release")

    call("component get", "GET", f"/components/{made[0]['id']}")
    call("component missing", "GET", f"/components/{MISSING}")
    call("component bad id", "GET", "/components/nope")
    call("component other clinic", "GET", f"/components/{made[0]['id']}", who=foreign)
    call("components", "GET", "/components", params={"bloodBankId": bank,
                                                      "sortBy": "componentNumber:ASC"})
    for step, params in {
        "filtered": {"bloodBankId": bank, "unitId": units[0], "componentCode": "FFP",
                     "bloodGroup": "O+", "status": "AVAILABLE"},
        "search": {"search": "c02"}, "expiry": {"sortBy": "expiresAt:DESC", "limit": 1},
        "bad": {"bloodBankId": "x", "unitId": "y", "componentCode": "c" * 61, "bloodGroup": "Z",
                "status": "NO", "from": "2026-01-01"},
    }.items():
        call(f"components {step}", "GET", "/components",
             params={"bloodBankId": bank, **params})

    # --- access
    for step, method, path in (
            ("collections", "GET", "/collections"), ("units", "GET", "/units"),
            ("testing", "GET", "/testing"), ("components", "GET", "/components"),
            ("create", "POST", "/collections"), ("record", "POST", "/testing"),
            ("verify", "POST", f"/testing/{MISSING}/verify"),
            ("process", "POST", "/components/process")):
        call(f"no permission {step}", method, path, who="nobody")

    call.log.append(("donors", 0, call.clean(bb.rows(
        engine, 'SELECT "donorNumber", "lastDonationDate"::text, "nextEligibleDate"::text,'
                ' "totalDonations", "eligibilityStatus" FROM blood_bank_donors'
                ' WHERE "tenantId" = :t ORDER BY "donorNumber"', t=tenant))))
    call.log.append(("events", 0, call.clean(bb.rows(
        engine, 'SELECT "eventType", "fromStatus", "toStatus", "unitId"::text,'
                ' "componentId"::text, "actorUserId"::text, "refType", "refId"::text, data'
                ' FROM blood_bank_unit_events WHERE "tenantId" = :t ORDER BY "createdAt",'
                ' "eventType", "toStatus", "fromStatus", data->>\'componentCode\'', t=tenant))))
    call.log.append(("unit rows", 0, call.clean(bb.rows(
        engine, 'SELECT "unitNumber", status, version, "releasedByUserId"::text,'
                ' "rejectionReason" FROM blood_bank_units WHERE "tenantId" = :t'
                ' ORDER BY "unitNumber"', t=tenant))))
    call.log.append(("component rows", 0, call.clean(bb.rows(
        engine, 'SELECT "componentNumber", status, version, "volumeMl" FROM'
                ' blood_bank_components WHERE "tenantId" = :t ORDER BY "componentNumber"',
        t=tenant))))
    call.log.append(("audit", 0, call.clean(bb.rows(
        engine, 'SELECT action::text, "entityType", "actorNamespace", "oldData", "newData"'
                ' FROM activity_logs WHERE "tenantId" = :t AND "entityType" IN'
                " ('blood_bank_collection', 'blood_bank_unit', 'blood_bank_test',"
                " 'blood_bank_component', 'blood_bank_donor')"
                ' ORDER BY "createdAt", "entityType", action, "newData"->>\'status\','
                ' "newData"->>\'componentNumber\'', t=tenant))))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_workflow(results):
    assert results["collect"][0] == 201
    assert results["collect reuse"][0] == 409
    assert results["complete 0"][1]["data"]["unitNumber"].startswith("PN-")
    assert results["verify own"][0] == 403
    assert results["verify own checker"][0] == 403
    assert results["verify"][0] == 201
    assert results["release"][1]["data"]["status"] == "RELEASED"
    assert results["unit rejected"][1]["data"]["status"] == "REJECTED"
    assert results["reject blocked"][0] == 409
    assert results["component rejected"][1]["data"]["status"] == "REJECTED"
    assert results["process"][1]["data"]["unitStatus"] == "PROCESSED"
    assert results["no permission verify"][0] == 403


def test_lists_are_tenant_scoped(app, results):  # noqa: F811
    client = TestClient(app, raise_server_exceptions=False)
    call = bb.Recorder(client, bb.seed(app.state.engine))
    for path in ("/collections", "/units", "/testing", "/components"):
        assert call(path, "GET", path)["meta"]["totalItems"] == 0, path


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
