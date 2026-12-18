"""Insurance masters, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.insurance_support import clinic_with, journal
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

FEATURES = ("claim-type", "hbp-package", "provider-type", "provider", "tpa", "tpa-mapping",
            "hospital-mapping", "policy", "policy-coverage", "policy-exclusion", "sla-rule")
GRANTS = {f"insurance.{f}": ("read", "create", "update", "delete") for f in FEATURES}


def run(client, engine):
    clinic, other = clinic_with(engine, GRANTS), clinic_with(engine, GRANTS)
    branch, north, t = clinic["branch"], clinic["north"], clinic["tenant"]
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1/insurance", clinic, names={
        branch: "<main>", north: "<north>", t: "<tenant>", other["branch"]: "<otherbranch>",
        nothing: "<nothing>", clinic["slug"].split("-")[1][-6:]: "<tag>",
        clinic["slug"].split("-")[1][:8]: "<tag8>"})
    other_headers = scenario.headers(other, "director")
    with engine.connect() as c:
        code = c.execute(text("SELECT code FROM branches WHERE id = :id"), {"id": branch}).scalar_one()
    call.names[code] = "<code>"

    def master(path, body, change, extra_bad=None, query="", dup=None):
        """The life of one row; returns its id."""
        call(f"{path} bad id and body", "PUT", f"/{path}/abc", json={"zz": 1})
        call(f"{path} bad id", "GET", f"/{path}/abc")
        call(f"{path} missing", "GET", f"/{path}/{nothing}")
        call(f"{path} empty", "GET", f"/{path}")
        call(f"{path} bad branch query", "GET", f"/{path}?branchId=1")
        call(f"{path} foreign branch query", "GET", f"/{path}?branchId={other['branch']}")
        call(f"{path} v empty", "POST", f"/{path}", json={})
        call(f"{path} v nulls", "POST", f"/{path}", json={k: None for k in body})
        call(f"{path} v types", "POST", f"/{path}", json={k: 5 if not isinstance(v, (int, float))
                                                          else "abc" for k, v in body.items()})
        call(f"{path} v long", "POST", f"/{path}",
             json={k: "x" * 2100 if isinstance(v, str) else v for k, v in body.items()})
        call(f"{path} v unknown", "POST", f"/{path}", json={**body, "tenantId": "z"})
        for label, patch in (extra_bad or {}).items():
            call(f"{path} v {label}", "POST", f"/{path}", json={**body, **patch})
        call(f"{path} foreign branch", "POST", f"/{path}", json={**body, "branchId": other["branch"]})
        created = call(f"{path} create", "POST", f"/{path}", json=body)
        row = (created.get("data") or {}).get("id", nothing)
        call(f"{path} duplicate", "POST", f"/{path}", json={**body, **(dup or {})})
        call(f"{path} get", "GET", f"/{path}/{row}")
        call(f"{path} list", "GET", f"/{path}{query}")
        call(f"{path} list filtered", "GET", f"/{path}?filter.isActive=true&limit=1&page=1&branchId={branch}")
        call(f"{path} list north", "GET", f"/{path}",
             who={**scenario.headers(clinic, "director"), "x-active-branch-id": north})
        call(f"{path} foreign get", "GET", f"/{path}/{row}", who=other_headers)
        call(f"{path} foreign put", "PUT", f"/{path}/{row}", who=other_headers, json=body)
        call(f"{path} foreign delete", "DELETE", f"/{path}/{row}", who=other_headers)
        call(f"{path} foreign list", "GET", f"/{path}", who=other_headers)
        call(f"{path} nobody", "GET", f"/{path}", who="nobody")
        call(f"{path} nobody post", "POST", f"/{path}", who="nobody", json=body)
        call(f"{path} update same", "PUT", f"/{path}/{row}", json=body)
        call(f"{path} update", "PUT", f"/{path}/{row}", json={**body, **change})
        call(f"{path} update branch", "PUT", f"/{path}/{row}", json={**body, "branchId": north})
        call(f"{path} after", "GET", f"/{path}/{row}")
        return row

    def make(path, body):
        return call(f"make {path} {body.get('code') or body.get('policyNumber')}", "POST",
                    f"/{path}", json=body)["data"]["id"]

    claim = {"branchId": branch, "code": " cl ", "name": " Cashless ", "description": " d "}
    claim_id = master("claim-types", claim, {"name": "Cash", "description": "  ", "isActive": False},
                      query="?search=cash&sortBy=code:DESC", dup={"code": "CL", "name": "other"})
    hbp = {"branchId": branch, "packageCode": " sg1 ", "packageName": "Cataract", "rate": "10000.25",
           "specialty": "Eye", "procedureCategory": "Surgical", "expectedStayDays": 1,
           "requiresPreAuth": False, "description": "x"}
    hbp_id = master("hbp-packages", hbp, {"rate": 12000.5, "expectedStayDays": None, "specialty": ""},
                    {"range": {"rate": -1, "expectedStayDays": 1.5},
                     "big": {"rate": 1.234, "expectedStayDays": 400}},
                    query="?search=cat&filter.specialty=Eye&sortBy=rate:ASC", dup={"packageName": "o"})
    ptype = {"branchId": branch, "code": "health", "name": "Health", "description": "d"}
    ptype_id = master("provider-types", ptype, {"name": "Health Insurance"},
                      query="?search=heal&searchBy=name", dup={"name": "n"})
    type2 = make("provider-types", {**ptype, "code": "GOV", "name": "Government"})
    north_type = make("provider-types", {**ptype, "branchId": north, "code": "N1", "name": "N type"})
    insurer = {"branchId": branch, "providerTypeId": type2, "code": "star", "name": "Star",
               "contactPerson": " R ", "email": "claims@example.test", "phone": "1", "address": "a",
               "integrationStatus": "MOCK_INTEGRATION"}
    insurer_id = master("providers", insurer, {"providerTypeId": ptype_id, "email": None, "name": "Star H"},
                        {"email": {"email": "no"}, "status": {"integrationStatus": "X"},
                         "type": {"providerTypeId": north_type}},
                        query=f"?search=star&filter.providerTypeId={type2}", dup={"code": "s2"})
    insurer2 = make("providers", {**insurer, "code": "NIA", "name": "New India"})
    north_insurer = make("providers", {**insurer, "branchId": north, "providerTypeId": north_type,
                                       "code": "NN", "name": "North Ins"})
    tpa = {"branchId": branch, "code": "medi", "name": "Medi", "city": "Pune", "email": "a@example.test"}
    tpa_id = master("tpas", tpa, {"city": None, "name": "Medi Assist"}, {"email": {"email": "no"}},
                    query="?search=pune&sortBy=city:ASC", dup={"code": "o"})
    tpa2 = make("tpas", {**tpa, "code": "VID", "name": "Vidal"})
    mapping = {"branchId": branch, "insurerId": insurer_id, "tpaId": tpa_id,
               "effectiveFrom": "2026-04-01", "effectiveTo": "2027-03-31", "cashlessSupport": False}
    mapping_id = master("tpa-mappings", mapping, {"tpaId": tpa2, "insurerId": insurer2,
                                                  "effectiveTo": None, "cashlessSupport": True},
                        {"date": {"effectiveFrom": "01/04/2026"}, "insurer": {"insurerId": north_insurer},
                         "tpa": {"tpaId": nothing}},
                        query="?search=star&sortBy=effectiveFrom:ASC")
    hospital = {"branchId": branch, "insurerId": insurer_id, "networkType": "NETWORK",
                "authorizationChannel": "PORTAL", "effectiveFrom": "2026-04-01"}
    hospital_id = master("hospital-mappings", hospital, {"tpaId": tpa_id, "networkType": "PREFERRED"},
                         {"enum": {"networkType": "A", "authorizationChannel": "B"},
                          "tpa": {"tpaId": nothing}},
                         query="?search=x&filter.networkType=NETWORK")
    call("hospital tpa set", "PUT", f"/hospital-mappings/{hospital_id}", json={**hospital, "tpaId": tpa_id})
    call("hospital tpa change", "PUT", f"/hospital-mappings/{hospital_id}", json={**hospital, "tpaId": tpa2})
    call("hospital tpa clear", "PUT", f"/hospital-mappings/{hospital_id}", json=hospital)
    policy = {"branchId": branch, "insurerId": insurer_id, "policyNumber": " PN-1 ", "planName": "Gold",
              "policyType": "FAMILY", "startDate": "2026-04-01", "endDate": "2027-03-31",
              "sumInsured": 500000, "deductible": "100.125", "coPay": 10}
    policy_id = master("policies", policy, {"insurerId": insurer2, "deductible": None, "coPay": "20"},
                       {"order": {"endDate": "2026-04-01"}, "range": {"coPay": 101, "sumInsured": -1},
                        "enum": {"policyType": "X"}, "insurer": {"insurerId": north_insurer}},
                       query="?search=gold&sortBy=startDate:ASC&filter.policyType=FAMILY",
                       dup={"policyNumber": "PN-1"})
    call("policy duplicate as typed", "POST", "/policies", json=policy)
    policy2 = make("policies", {**policy, "policyNumber": "PN-2", "planName": "Silver"})
    coverage = {"branchId": branch, "policyId": policy_id, "coverageCategory": "ICU",
                "limitAmount": 5000, "conditions": " c "}
    coverage_id = master("policy-coverages", coverage,
                         {"policyId": policy2, "limitAmount": None, "coverageCategory": "OPD"},
                         {"enum": {"coverageCategory": "X"}, "policy": {"policyId": nothing},
                          "range": {"limitAmount": -1}},
                         query="?search=zz&sortBy=limitAmount:ASC")
    exclusion = {"branchId": branch, "policyId": policy_id, "exclusionCode": "COS", "name": "Cosmetic",
                 "description": "d", "effectiveFrom": "2026-04-01", "effectiveTo": "2027-01-01"}
    exclusion_id = master("policy-exclusions", exclusion, {"policyId": policy2, "name": "Cosmetics"},
                          {"policy": {"policyId": nothing}}, query="?search=cos")
    sla = {"branchId": branch, "transactionType": "QUERY", "turnaroundHours": 24,
           "effectiveFrom": "2026-04-01"}
    sla_id = master("sla-rules", sla, {"insurerId": insurer_id, "tpaId": tpa_id, "turnaroundHours": "48"},
                    {"range": {"turnaroundHours": 0}, "enum": {"transactionType": "X"},
                     "insurer": {"insurerId": north_insurer}},
                    query="?search=x&sortBy=turnaroundHours:ASC")
    call("sla insurer change", "PUT", f"/sla-rules/{sla_id}", json={**sla, "insurerId": insurer2})
    call("sla clear", "PUT", f"/sla-rules/{sla_id}", json=sla)

    for path, row in (("providers", insurer_id), ("provider-types", type2), ("tpas", tpa_id),
                      ("policies", policy_id)):
        call(f"{path} with counts", "GET", f"/{path}/{row}")
        call(f"{path} list counts", "GET", f"/{path}")
    for path, row in (("sla-rules", sla_id), ("policy-exclusions", exclusion_id),
                      ("policy-coverages", coverage_id), ("policies", policy_id),
                      ("hospital-mappings", hospital_id), ("tpa-mappings", mapping_id),
                      ("tpas", tpa_id), ("providers", insurer_id), ("provider-types", ptype_id),
                      ("hbp-packages", hbp_id), ("claim-types", claim_id)):
        call(f"{path} delete", "DELETE", f"/{path}/{row}")
        call(f"{path} delete again", "DELETE", f"/{path}/{row}")
    call("deleted insurer hidden", "GET", f"/tpa-mappings")
    call("policy of deleted insurer", "GET", "/policies")
    call.log.append(("journal", 0, journal(engine, t, call._clean)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_insurance_masters(results):
    for path in FEATURES:
        plural = {"policy": "policies"}.get(path, path + "s")
        if path == "hospital-mapping":
            plural = "hospital-mappings"
        assert results[f"{plural} create"][0] == 201, plural
        assert results[f"{plural} get"][0] == 200, plural
        assert results[f"{plural} list"][0] == 200, plural
        assert results[f"{plural} foreign get"][0] == 404, plural
        assert results[f"{plural} nobody"][0] == 403, plural
        assert results[f"{plural} delete"][0] == 200, plural


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report[:15000]
