"""The insurance tab of an admission, compared with NestJS.

Raising a pre-authorisation goes through app.modules.insurance_authorizations (ported elsewhere).
"""

import os
from datetime import UTC, datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

NONE = "00000000-0000-4000-8000-000000000000"
PLAN = ("tenant:insurance.pre-authorization:create", "tenant:insurance.pre-authorization:read")
BASE = datetime(2026, 1, 10, 9, 0, tzinfo=UTC)


def at(minute: int) -> datetime:
    return BASE.replace(minute=minute)


def run(client, engine):
    from tests.ipd_l_seed import GRANTS
    s = Ipd(client, engine, grants=GRANTS + PLAN)
    t = s.tenant
    s.admit("adm", "Insured Patient", admissionNumber=f"ADM-I-{s.tenant[-8:]}")
    s.admit("self", "Self Payer")
    s.admit("far", "Annex Patient", branch="annex")
    s.admit("bare", "Bare Patient")
    common = {"tenantId": t, "branchId": s.ids["branch"]}
    kind = s.add("insurance_provider_types", code="H", name="Health", **common)
    insurer = s.name("insurer", s.add("insurance_providers", code="PLAIN", name="Plain Co",
                                      providerTypeId=kind, **common))
    tpa = s.add("insurance_tpas", code="MEDI", name="Medi Assist", **common)
    claim_type = s.add("insurance_claim_types", code="CL", name="Cashless", **common)
    policy = s.add("policies", insurerId=insurer, policyNumber="P-1", planName="Gold",
                   startDate="2026-01-01", endDate="2030-12-31", sumInsured=500000, **common)

    def link(key, patient, **columns):
        return s.name(key, s.add(
            "patient_insurance_links", patientId=s.ids[patient], policyId=policy,
            insurerId=insurer, claimTypeId=claim_type, memberId=f"MEM-{key}",
            policyNumberSnapshot="P-1", **{**common, **columns}))

    link("link", "adm_patient", tpaId=tpa)
    link("second", "adm_patient")
    link("stranger", "self_patient")
    link("elsewhere", "bare_patient", admissionId=s.ids["far"])
    link("bare_link", "bare_patient")

    def put(step, admission, body, who="director"):
        return s(step, "PUT", f"/admissions/{s.ids.get(admission, admission)}/insurance/policy",
                 who=who, json=body)

    def get(step, admission, who="director"):
        return s(step, "GET", f"/admissions/{s.ids.get(admission, admission)}/insurance",
                 who=who)

    def raise_(step, admission, body, who="director"):
        target = s.ids.get(admission, admission)
        return s(step, "POST", f"/admissions/{target}/insurance/pre-authorization",
                 who=who, json=body)

    good = {"procedure": "Appendectomy", "estimatedAmount": "185000.5"}
    get("position self", "adm")
    get("position unknown", NONE)
    get("position bad id", "x")
    get("position refused", "adm", who="nobody")
    raise_("raise no policy", "adm", good)
    put("link bad body", "adm", {"patientInsuranceLinkId": "x", "other": 1})
    put("link bad id and body", "nope", {"patientInsuranceLinkId": 4})
    put("link bad id", "nope", {})
    put("link unknown admission", NONE, {})
    put("link unknown link", "adm", {"patientInsuranceLinkId": NONE})
    put("link other patient", "adm", {"patientInsuranceLinkId": s.ids["stranger"]})
    put("link taken", "bare", {"patientInsuranceLinkId": s.ids["elsewhere"]})
    put("link refused", "adm", {"patientInsuranceLinkId": s.ids["link"]}, who="nobody")
    put("detach nothing", "adm", {})
    put("link", "adm", {"patientInsuranceLinkId": s.ids["link"]})
    put("link same", "adm", {"patientInsuranceLinkId": s.ids["link"]})
    put("link second", "adm", {"patientInsuranceLinkId": s.ids["second"]})
    put("detach", "adm", {"patientInsuranceLinkId": None})
    put("link again", "adm", {"patientInsuranceLinkId": s.ids["link"]})
    get("position linked", "adm")

    raise_("raise empty", "adm", {})
    raise_("raise bad values", "adm", {"procedure": "", "estimatedAmount": -1, "diagnosis": 5,
                                       "hbpPackageId": "x", "extra": 1})
    raise_("raise text amount", "adm", {"procedure": "p" * 501, "estimatedAmount": "abc",
                                        "diagnosis": "d" * 2001})
    raise_("raise bad id and body", "nope", {})
    raise_("raise bad id", "nope", good)
    raise_("raise unknown admission", NONE, good)
    raise_("raise refused", "adm", good, who="nobody")
    raise_("raise unknown package", "adm", {**good, "hbpPackageId": NONE})
    first = raise_("raise", "adm", {**good, "diagnosis": "   "})
    raise_("raise again", "adm", {**good, "estimatedAmount": 0, "diagnosis": " Appendicitis ",
                                  "procedure": " Repair "})
    for number, document in enumerate((first.get("data") or {}).get("documents", [])):
        s.extra[document["reference"]] = f"<reference {number}>"
    s.table("pre auths", 'SELECT diagnosis, procedure, "requestedAmount"::float, status::text,'
                         ' "admissionId", "patientInsuranceLinkId", "branchId"'
                         ' FROM pre_authorizations WHERE "tenantId" = :t ORDER BY "createdAt"')

    mine = {**common, "patientInsuranceLinkId": s.ids["link"], "admissionId": s.ids["adm"],
            "diagnosis": "Fever"}
    s.sql("DELETE FROM pre_authorizations WHERE \"tenantId\" = :t")
    pre = []
    for minute, status, requested, approved in (
            (1, "APPROVED", 1000.5, 800), (2, "PARTIALLY_APPROVED", 500, 200.25),
            (3, "EXPIRED", 100, None), (4, "QUERY", 50, None), (5, "REJECTED", 40, None),
            (6, "CANCELLED", 9999, 9999)):
        pre.append(s.add("pre_authorizations", preAuthNumber=f"PA-{minute}-{t[-8:]}",
                         procedure="p", requestedAmount=requested, approvedAmount=approved,
                         status=status, createdAt=at(minute), submittedAt=at(minute),
                         decisionAt=None if approved is None else at(minute + 10),
                         remarks=None if minute > 1 else "ok", **mine))
    get("position pre auths", "adm")
    for table, rest in (("ipd_charges", {"qty": 1, "rate": 2500, "amount": 2500, "taxAmount": 0,
                                         "chargeType": "Other", "description": "Kit",
                                         "serviceDate": "2026-01-10", "postedAt": at(0)}),
                        ("ipd_deposits", {"kind": "Deposit", "amount": 300, "method": "Cash",
                                          "receiptNumber": f"R-{t[-8:]}", "receivedAt": at(0),
                                          "receivedByUserId": s.director})):
        s.chart(table, "adm", **rest)
    s.add("cashless_claims", claimNumber=f"CL-{t[-8:]}", requestedAmount=900, approvedAmount=1200,
          settledAmount=700, status="APPROVED", createdAt=at(20), **mine)
    s.add("reimbursement_claims", claimNumber=f"RC-{t[-8:]}", treatmentDate="2026-01-10",
          billReference="B1", billAmount=100, claimedAmount=90, status="DRAFT", createdAt=at(21),
          **mine)
    get("position claims", "adm")
    s.add("discharge_authorizations", dischargeAuthNumber=f"DA-{t[-8:]}",
          preAuthorizationId=pre[0], requestedAmount=1000, status="SUBMITTED",
          createdAt=at(22), **{k: v for k, v in mine.items() if k != "diagnosis"})
    get("position full", "adm")
    s.sql("UPDATE discharge_authorizations SET status = 'APPROVED' WHERE \"tenantId\" = :t")
    s.sql("UPDATE pre_authorizations SET \"approvedAmount\" = 100000 WHERE \"tenantId\" = :t"
          " AND status = 'APPROVED'")
    get("position within cover", "adm")
    get("position far", "far")
    s.table("links", 'SELECT "memberId", "admissionId" FROM patient_insurance_links'
                     ' WHERE "tenantId" = :t ORDER BY "memberId"')
    # The journal carries the branch record, whose code is random per run.
    with engine.connect() as c:
        for code in c.exec_driver_sql("SELECT code FROM branches WHERE id = %s",
                                      (s.ids["branch"],)).scalars():
            s.extra[code] = "<branch code>"
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("position self", "link", "link same", "detach", "link again",
                 "position linked", "position pre auths", "position claims", "position full",
                 "position within cover", "position far"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("raise", "raise again"):
        assert results[step][0] == 201, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
