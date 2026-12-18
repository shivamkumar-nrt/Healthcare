"""Patient insurance links, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.insurance_support import Masked, World, clinic_with, journal
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = {"insurance.patient-link": ("read", "create", "update", "delete")} | {
    f"insurance.{f}": ("create",) for f in
    ("claim-type", "provider-type", "provider", "tpa", "policy", "hospital-mapping")}
def run(client, engine):
    clinic, other = clinic_with(engine, GRANTS), clinic_with(engine, GRANTS)
    branch, north, t = clinic["branch"], clinic["north"], clinic["tenant"]
    w = World(engine, clinic)
    nothing = str(uuid.uuid4())
    call = Masked(client, "/api/v1/insurance", clinic, names={
        branch: "<main>", north: "<north>", t: "<tenant>", other["branch"]: "<otherbranch>",
        nothing: "<nothing>", clinic["users"]["director"]: "<director>",
        clinic["slug"].split("-")[1][-6:]: "<tag>", clinic["slug"].split("-")[1][:8]: "<tag8>"})
    call.names[w.value("SELECT code FROM branches WHERE id = :i", i=branch)] = "<code>"
    other_headers = scenario.headers(other, "director")

    def alias(value, name):
        call.names[value] = f"<{name}>"
        return value

    def person(name, **kwargs):
        found = alias(w.patient(name, **kwargs), f"patient {name}")
        alias(w.value('SELECT "patientNumber" FROM patients WHERE id = :i', i=found), f"no {name}")
        return found

    def make(path, **body):
        out = call(f"make {path} {len(call.log)}",
                   "POST", f"/{path}", json={"branchId": branch, **body})
        assert out.get("data"), (path, out)
        return out["data"]["id"]

    health = make("provider-types", code="HEALTH", name="Health")

    def insurer(code, name, **more):
        return make("providers", providerTypeId=health, code=code, name=name, **more)

    def policy(owner, number, start="2026-01-01", end="2028-12-31", **more):
        return make("policies", insurerId=owner, policyNumber=number, planName=f"Plan {number}",
                    policyType="FAMILY", startDate=start, endDate=end, sumInsured=100000, **more)

    plain_ins = insurer("PLAIN", "Plain Co")
    mock_ins = insurer("MOCKI", "Mock Co", integrationStatus="MOCK_INTEGRATION")
    pmjay_ins = insurer("AYUSHMAN", "Ayushman")
    plain_policy = policy(plain_ins, "P-1")
    mock_policy = policy(mock_ins, "M-1")
    pmjay_policy = policy(pmjay_ins, "A-1")
    future = policy(plain_ins, "P-2", start="2030-01-01", end="2031-01-01")
    past = policy(plain_ins, "P-3", start="2020-01-01", end="2021-01-01", isActive=False)
    today = datetime.now().date()
    starts_today = policy(plain_ins, "P-4", start=today.isoformat())
    ends_today = policy(plain_ins, "P-5", end=today.isoformat())
    claim_type = make("claim-types", code="CL", name="Cashless")
    tpa = make("tpas", code="MEDI", name="Medi")
    vidal = make("tpas", code="VIDAL", name="Vidal Health")

    asha, ravi = person("Asha Kumar"), person("Ravi Singh", gender="Male")
    mira = person("Mira Nair", gender=None, born=None)
    foreign_patient = alias(w.patient("Else", tenant=other["tenant"]), "foreign patient")
    appointment = alias(w.appointment(asha), "appointment")
    admission, number, parts = w.admission(asha)
    alias(admission, "admission")
    alias(number, "admission number")
    for index, part in enumerate(parts):
        alias(part, f"part{index}")
    north_admission, north_number, parts = w.admission(asha, branch=north)
    alias(north_admission, "north admission")
    alias(north_number, "north number")
    for index, part in enumerate(parts):
        alias(part, f"npart{index}")

    body = {"branchId": branch, "patientId": asha, "policyId": plain_policy,
            "claimTypeId": claim_type, "memberId": " MEM-1 "}

    def post(step, **patch):
        return call(step, "POST", "/patient-links", json={**body, **patch})

    def made(step, **patch):
        return (post(step, **patch).get("data") or {}).get("id", nothing)

    call("empty list", "GET", "/patient-links")
    call("bad branch query", "GET", "/patient-links?branchId=1")
    call("bad id and body", "PUT", "/patient-links/abc", json={"zz": 1})
    call("bad id", "GET", "/patient-links/abc")
    call("missing", "GET", f"/patient-links/{nothing}")
    call("v empty", "POST", "/patient-links", json={})
    post("v nulls", **{k: None for k in body})
    post("v types", branchId="x", patientId=5, appointmentId="y", policyId=1, tpaId="z",
         claimTypeId=[], memberId=7, cardReference=3, verificationStatus="NO", isActive="yes",
         admissionId="a", matchOverrideReason=4, zz=1)
    post("v long", memberId="x" * 61, cardReference="x" * 101, matchOverrideReason="x" * 501)
    post("v nested", pmjayBeneficiary={})
    post("v nested types", pmjayBeneficiary={
        "pmjayId": 1, "familyId": "x" * 41, "beneficiaryName": "", "gender": "X", "age": "4",
        "cardStatus": "?", "state": 1, "district": "x" * 101, "category": "?",
        "validTill": "31/12/2030", "extra": 1})
    post("v nested string", pmjayBeneficiary="abc")
    post("foreign branch", branchId=other["branch"])
    post("foreign patient", patientId=foreign_patient)
    post("wrong appointment", patientId=ravi, appointmentId=appointment)
    post("no policy", policyId=nothing)
    post("no tpa", tpaId=nothing)
    post("no claim type", claimTypeId=nothing)
    post("no admission", admissionId=nothing)
    post("other patient admission", patientId=ravi, admissionId=admission)
    post("other branch admission", admissionId=north_admission)
    post("beneficiary on plain", pmjayBeneficiary={
        "pmjayId": "a", "familyId": "b", "beneficiaryName": "c", "gender": "F", "age": 1,
        "cardStatus": "ISSUED", "state": "s", "district": "d", "category": "RURAL",
        "validTill": "2031-01-01"})

    first = made("create", appointmentId=appointment, admissionId=admission, tpaId=tpa,
                 cardReference=" ref ")
    post("duplicate appointment", appointmentId=appointment)
    post("duplicate admission", admissionId=admission)
    second = made("create mock", policyId=mock_policy, patientId=ravi, memberId="MEM-2",
                  verificationStatus="VERIFIED")
    vings = made("create vidal", patientId=mira, memberId="MEM-3", tpaId=vidal)
    vings_bad = made("create vidal suspended", patientId=mira, memberId="SUSPENDED-1", tpaId=vidal)

    call("get", "GET", f"/patient-links/{first}")
    call("list", "GET", "/patient-links?sortBy=memberId:ASC&limit=3&page=1")
    call("list search", "GET", "/patient-links?search=asha")
    call("list filtered", "GET",
         f"/patient-links?filter.patientId={ravi}&filter.isActive=true&branchId={branch}")
    call("list north", "GET", "/patient-links",
         who={**scenario.headers(clinic, "director"), "x-active-branch-id": north})
    for method, suffix, payload in (
            ("GET", "", None), ("PUT", "", body), ("DELETE", "", None),
            ("POST", "/verify-eligibility", None), ("POST", "/auto-verify-eligibility", None),
            ("POST", "/pmjay/ekyc/send-otp", None),
            ("POST", "/pmjay/ekyc/verify-otp", {"otp": "000000"}),
            ("POST", "/pmjay/consent", {"mode": "OTP", "accepted": True})):
        call(f"foreign {method}{suffix}", method, f"/patient-links/{first}{suffix}",
             who=other_headers, json=payload)
        call(f"nobody {method}{suffix}", method, f"/patient-links/{first}{suffix}",
             who="nobody", json=payload)
    call("foreign list", "GET", "/patient-links", who=other_headers)
    call("nobody list", "GET", "/patient-links", who="nobody")
    call("nobody post", "POST", "/patient-links", who="nobody", json=body)

    # The relations already loaded keep their keys; plain columns change.
    same = {**body, "appointmentId": appointment, "admissionId": admission, "tpaId": tpa,
            "cardReference": "ref"}
    call("update same", "PUT", f"/patient-links/{first}", json=same)
    call("update plain", "PUT", f"/patient-links/{first}",
         json={**same, "verificationStatus": "REJECTED", "isActive": False, "cardReference": " "})
    call("update identity", "PUT", f"/patient-links/{first}",
         json={**same, "memberId": "MEM-9", "tpaId": vidal, "policyId": mock_policy})
    call("update dropped", "PUT", f"/patient-links/{first}", json=body)
    call("update gains tpa", "PUT", f"/patient-links/{second}",
         json={**body, "patientId": ravi, "policyId": mock_policy, "memberId": "MEM-2",
               "tpaId": tpa, "admissionId": None})
    call("update appointment clash", "PUT", f"/patient-links/{second}",
         json={**body, "appointmentId": appointment})
    call("after updates", "GET", f"/patient-links/{first}")

    def check(step, link, how="verify-eligibility"):
        call(step, "POST", f"/patient-links/{link}/{how}")

    check("verify unempanelled", first)
    make("hospital-mappings", insurerId=plain_ins, networkType="NETWORK",
         authorizationChannel="PORTAL", effectiveFrom="2026-01-01")
    make("hospital-mappings", insurerId=mock_ins, tpaId=tpa, networkType="NETWORK",
         authorizationChannel="PORTAL", effectiveFrom="2026-01-01")
    check("verify ok", first)
    check("verify tpa mapping", second)
    for label, chosen in (("future", future), ("past", past), ("starts today", starts_today),
                          ("ends today", ends_today)):
        link = made(f"create {label}", policyId=chosen, memberId=label)
        check(f"verify {label}", link)
    check("auto no integration", first, "auto-verify-eligibility")
    check("auto mock", second, "auto-verify-eligibility")
    check("auto vings", vings, "auto-verify-eligibility")
    check("auto vings suspended", vings_bad, "auto-verify-eligibility")

    for label, path in (("send", "ekyc/send-otp"), ("verify", "ekyc/verify-otp"),
                        ("consent", "consent")):
        payload = {"send": None, "verify": {"otp": "123456"},
                   "consent": {"mode": "OTP", "accepted": True}}[label]
        call(f"plain {label}", "POST", f"/patient-links/{first}/pmjay/{path}", json=payload)

    # --- BIS search and patient match ---
    search = "/patient-links/pmjay/search-beneficiary"
    call("search v empty", "POST", search, json={})
    call("search v bad", "POST", search, json={"searchType": "X", "searchValue": "x" * 61,
                                              "state": 4, "branchId": "q"})
    call("search no branch", "POST", search, json={"searchType": "FAMILY_ID", "searchValue": "a"})
    call("search foreign branch", "POST", search, json={
        "searchType": "FAMILY_ID", "searchValue": "a", "branchId": other["branch"]})
    call("search nobody", "POST", search, who="nobody", json={})
    for label, kind, value in (("family", "FAMILY_ID", "1234"), ("aadhaar", "AADHAAR", "9999"),
                               ("id", "PMJAY_ID", "KA-09-482109"), ("miss", "FAMILY_ID", "m7")):
        call(f"search {label}", "POST", search,
             json={"searchType": kind, "searchValue": value, "branchId": branch})

    match = "/patient-links/pmjay/match-patient"
    who = {"pmjayId": "KA-09-482109", "familyId": " F-1 ", "beneficiaryName": "Asha Kumari",
           "gender": "F", "age": 36, "cardStatus": "PENDING_EKYC", "state": " Karnataka ",
           "district": "Mysuru", "category": "RURAL", "validTill": "2031-01-01"}
    call("match v empty", "POST", match, json={})
    call("match v null", "POST", match, json={"patientId": asha, "beneficiary": None})
    call("match v string", "POST", match, json={"patientId": asha, "beneficiary": "x"})
    call("match absent", "POST", match, json={"patientId": asha})
    call("match foreign", "POST", match, json={"patientId": foreign_patient, "beneficiary": who})
    call("match ok", "POST", match, json={"patientId": asha, "beneficiary": who})
    call("match initial", "POST", match,
         json={"patientId": asha, "beneficiary": {**who, "beneficiaryName": "K. Asha", "gender": "O"}})
    call("match wrong", "POST", match, json={"patientId": ravi, "beneficiary": who})
    call("match unknown dob", "POST", match, json={"patientId": mira, "beneficiary": who})

    # --- a PM-JAY link ---
    base = {**body, "policyId": pmjay_policy, "memberId": "KA-09-482109"}

    def pm(step, **patch):
        return call(step, "POST", "/patient-links", json={**base, **patch})

    pm("pm no beneficiary")
    pm("pm wrong id", pmjayBeneficiary={**who, "pmjayId": "other"})
    pm("pm expired", pmjayBeneficiary={**who, "validTill": "2020-01-01"})
    pm("pm mismatch", patientId=ravi, pmjayBeneficiary=who)
    pm("pm short reason", patientId=ravi, pmjayBeneficiary=who, matchOverrideReason=" no ")
    overridden = pm("pm override", patientId=ravi, pmjayBeneficiary=who,
                    matchOverrideReason="Checked Aadhaar card", verificationStatus="VERIFIED")
    link = pm("pm create", pmjayBeneficiary=who, verificationStatus="VERIFIED")["data"]["id"]
    one = f"/patient-links/{link}"
    keep = {**base, "cardReference": "kept"}
    call("pm update keeps", "PUT", one, json={**keep, "verificationStatus": "VERIFIED"})
    call("pm update other member", "PUT", one, json={**keep, "memberId": "X-1"})
    check("pm verify nothing", link)
    call("pm send without consent", "POST", f"{one}/pmjay/ekyc/send-otp")
    call("consent v", "POST", f"{one}/pmjay/consent", json={"mode": "X", "accepted": "y"})
    call("consent v bad id", "POST", "/patient-links/abc/pmjay/consent", json={})
    call("consent refused", "POST", f"{one}/pmjay/consent",
         json={"mode": "VERBAL", "accepted": False})
    call("consent", "POST", f"{one}/pmjay/consent", json={"mode": "WRITTEN", "accepted": True})
    call("verify without otp", "POST", f"{one}/pmjay/ekyc/verify-otp", json={"otp": "123456"})
    call("otp v", "POST", f"{one}/pmjay/ekyc/verify-otp", json={"otp": "1"})

    def send(step):
        return call(step, "POST", f"{one}/pmjay/ekyc/send-otp")["data"]["simulatedOtp"]

    def attempt(step, otp):
        call(step, "POST", f"{one}/pmjay/ekyc/verify-otp", json={"otp": otp})

    otp = send("send")
    wrong = "000000" if otp != "000000" else "111111"
    for index in range(5):
        attempt(f"wrong {index}", wrong)
    attempt("after lockout", otp)
    send("send again")
    with engine.begin() as c:
        c.execute(text('UPDATE patient_insurance_links SET "kycOtpExpiresAt" = :at WHERE id = :i'),
                  {"at": datetime.now(UTC) - timedelta(minutes=1), "i": link})
    attempt("expired", otp)
    otp = send("send third")
    attempt("right", otp)
    call("send after verified", "POST", f"{one}/pmjay/ekyc/send-otp")
    check("pm verify unempanelled", link)
    make("hospital-mappings", insurerId=pmjay_ins, networkType="NETWORK",
         authorizationChannel="PORTAL", effectiveFrom="2026-01-01")
    check("pm verify", link)
    check("pm auto", link, "auto-verify-eligibility")
    pm_other = overridden["data"]["id"]
    check("pm verify no consent", pm_other)

    call("delete", "DELETE", f"/patient-links/{first}")
    call("delete again", "DELETE", f"/patient-links/{first}")
    call("list after delete", "GET", "/patient-links?sortBy=createdAt:ASC&limit=100")
    entries = [e for e in journal(engine, t, lambda v: v) if e[1] == "patient_insurance_link"]
    # Times and the OTP are never journaled; ids are aliased like the responses.
    call.log.append(("journal", 0, call._clean(json.loads(json.dumps(entries)))))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_patient_links(results):
    for step in ("create", "create mock", "create vidal", "verify ok", "auto mock", "auto vings",
                 "match ok", "search id", "pm create", "consent", "send", "right", "pm verify"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("get", "list", "list search", "list filtered", "update same", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["pm verify"][1]["data"]["verificationStatus"] == "VERIFIED"
    assert results["foreign GET"][0] == 404 and results["nobody GET"][0] == 403
    assert "SECRET-1" not in json.dumps(results["journal"])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report[:12000]
