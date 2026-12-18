"""IPD infection control, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def day(back: int) -> str:
    return str(date.today() - timedelta(days=back))


def seed(s: Ipd) -> None:
    for key, name, days in (("one", "Stay One", 10), ("two", "Stay Two", 9),
                            ("three", "Stay Three", 8)):
        s.admit(key, name, admittedOn=ago(days=days))
    s.admit("gone", "Gone Four", status="Discharged", dischargedOn=ago(days=1))
    s.admit("far", "Far Five", branch="annex")
    stay = {"tenantId": s.tenant, "branchId": s.ids["branch"], "allocatedByUserId": s.director,
            "wardId": s.ids["ward"], "ratePerDay": 1500, "startReason": "Admission"}
    for key, start, end in (("one", 10, 2), ("two", 9, 1), ("three", 8, 5)):
        s.add("ipd_bed_stays", **stay, admissionId=s.ids[key], bedId=s.ids[f"{key}_bed"],
              allocatedAt=ago(days=start), releasedAt=ago(days=end))
    medicines = [s.medicine("Ceftriaxone 1g"), s.medicine("Amoxycillin + Clavulanic acid"),
                 s.medicine("Mystery", therapeuticClass="Antibacterial"),
                 s.medicine("Paracetamol")]
    for admission in ("one", "two"):
        for index, medicine in enumerate(medicines[: 4 if admission == "one" else 1]):
            for back in (4, 3, 3):
                at = ago(days=back, minutes=index)
                s.chart("ipd_medication_administrations", admission, medicationName="Drug",
                        medicineId=medicine, route="IV", scheduledAt=at, administeredAt=at,
                        status="Administered", administeredByUserId=s.director,
                        createdByUserId=s.director)


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    one = f"/admissions/{s.ids['one']}"
    nothing = str(uuid.uuid4())

    for label, path in (("isolation", "/admissions/abc/isolation"), ("end", "/isolation/abc/end"),
                        ("case", "/admissions/abc/infection-cases"),
                        ("review", "/infection-cases/abc/review")):
        s(f"bad id and body {label}", "POST", path, json={"zz": 1})
    s("bad id", "GET", "/admissions/abc/infection")
    s("foreign", "GET", f"{one}/infection", who=other.headers())
    s("nothing yet", "GET", f"{one}/infection")
    s("list empty", "GET", "/isolation")

    for label, body in {"empty": {}, "types": {"precaution": "x", "organism": 1, "reason": 5},
                        "short": {"precaution": "Contact", "reason": " a "},
                        "long": {"precaution": "Contact", "reason": "r" * 501}}.items():
        s(f"isolation invalid {label}", "POST", f"{one}/isolation", json=body)
    s("isolation discharged", "POST", f"/admissions/{s.ids['gone']}/isolation",
      json={"precaution": "Contact", "reason": "MRSA swab"})
    contact = s.data("isolation", "POST", f"{one}/isolation",
                     json={"precaution": "Contact", "organism": " MRSA ", "reason": " swab "})
    s("isolation again", "POST", f"{one}/isolation",
      json={"precaution": "Contact", "reason": "swab"})
    droplet = s.data("isolation droplet", "POST", f"{one}/isolation",
                     json={"precaution": "Droplet", "reason": "cough"})
    s("isolation two", "POST", f"/admissions/{s.ids['two']}/isolation",
      json={"precaution": "Airborne", "reason": "TB query"})
    s("isolation annex", "POST", f"/admissions/{s.ids['far']}/isolation",
      json={"precaution": "Protective", "reason": "neutropenia"})
    s("end invalid", "POST", f"/isolation/{contact['id']}/end", json={})
    s("end short", "POST", f"/isolation/{contact['id']}/end", json={"reason": " x "})
    s("end unknown", "POST", f"/isolation/{nothing}/end", json={"reason": "screens"})
    s("end foreign", "POST", f"/isolation/{contact['id']}/end", json={"reason": "screens"},
      who=other.headers())
    s("end", "POST", f"/isolation/{droplet['id']}/end", json={"reason": " screens clear "})
    s("end again", "POST", f"/isolation/{droplet['id']}/end", json={"reason": "screens"})
    s("list", "GET", "/isolation")
    s("list branch", "GET", f"/isolation?branchId={s.ids['annex']}")
    s("list active branch", "GET", "/isolation",
      who={**s.headers(), "x-active-branch-id": s.ids["branch"]})
    s("list bad", "GET", "/isolation?branchId=1&zz=2")
    s("list foreign branch", "GET", f"/isolation?branchId={other.ids['branch']}")

    for label, body in {
        "empty": {}, "types": {"infectionType": "x", "otherType": 1, "organism": "o" * 121,
                               "onsetDate": "1/2", "notes": 2},
        "other": {"infectionType": "Other", "onsetDate": day(1)},
        "unreal": {"infectionType": "VAP", "onsetDate": "2026-02-30"},
        "future": {"infectionType": "VAP", "onsetDate": "2999-01-01"},
        "old": {"infectionType": "VAP", "onsetDate": day(45)},
    }.items():
        s(f"case invalid {label}", "POST", f"{one}/infection-cases", json=body)
    cases = {}
    for label, admission, kind, back, organism in (
            ("a", "one", "CAUTI", 6, "Klebsiella  pneumoniae"),
            ("b", "two", "VAP", 5, "klebsiella pneumoniae"),
            ("c", "three", "CAUTI", 4, "KLEBSIELLA PNEUMONIAE"),
            ("d", "one", "SSI", 10, None), ("e", "two", "Other", 0, None),
            ("f", "three", "CDI", 3, None)):
        body = {"infectionType": kind, "onsetDate": day(back), "otherType": " Cellulitis ",
                "notes": " note "}
        if organism:
            body["organism"] = organism
        cases[label] = s.data(f"case {label}", "POST",
                              f"/admissions/{s.ids[admission]}/infection-cases", json=body)

    def review(key):
        return f"/infection-cases/{cases[key]['id']}/review"

    s("review invalid", "POST", review("a"), json={"status": "Suspected", "note": 4})
    s("review unknown", "POST", f"/infection-cases/{nothing}/review", json={"status": "Confirmed"})
    s("review foreign", "POST", review("a"), json={"status": "Confirmed"}, who=other.headers())
    s("review no reason", "POST", review("f"), json={"status": "Ruled out", "note": " "})
    s("review confirm", "POST", review("a"), json={"status": "Confirmed"})
    s("review rule out", "POST", review("f"), json={"status": "Ruled out", "note": " negative "})
    s("review again", "POST", review("a"), json={"status": "Ruled out", "note": "no"})
    s("admission after", "GET", f"{one}/infection")

    s("surveillance", "GET", "/infection-control/surveillance")
    s("surveillance narrow", "GET",
      f"/infection-control/surveillance?from={day(4)}&to={day(0)}&windowDays=7&minCases=2")
    s("stewardship", "GET", "/infection-control/stewardship")
    s("stewardship annex", "GET", f"/infection-control/stewardship?branchId={s.ids['annex']}")
    for label, query in {
        "types": "from=x&to=1&branchId=2&windowDays=a&minCases=1.5&zz=1",
        "high": "windowDays=91&minCases=11", "blank": "windowDays=&minCases=",
        "reversed": "from=2026-02-02&to=2026-01-01", "unreal": "from=2026-02-30",
        "month": "to=2026-13-01", "long": "from=2020-01-01&to=2026-01-01",
    }.items():
        s(f"report invalid {label}", "GET", f"/infection-control/surveillance?{query}")
    s("stewardship invalid", "GET", "/infection-control/stewardship?from=2026-02-30")

    s("no token", "GET", "/isolation", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (
            ("read", "GET", f"{one}/infection"), ("list", "GET", "/isolation"),
            ("isolate", "POST", f"{one}/isolation"),
            ("end", "POST", f"/isolation/{contact['id']}/end"),
            ("report", "POST", f"{one}/infection-cases"), ("review", "POST", review("b")),
            ("surveillance", "GET", "/infection-control/surveillance"),
            ("stewardship", "GET", "/infection-control/stewardship")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("precautions", 'SELECT precaution, organism, reason, "endReason", "endedAt" FROM'
                           ' ipd_isolation_precautions WHERE "tenantId" = :t ORDER BY precaution')
    s.table("cases", 'SELECT "infectionType", "otherType", organism, "stayDay", acquisition,'
                     ' "wardName", "bedNumber", notes, status, "reviewNote" FROM'
                     ' ipd_infection_cases WHERE "tenantId" = :t ORDER BY "infectionType",'
                     ' "stayDay"')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("nothing yet", "isolation", "end", "list", "case a", "case f", "review confirm",
                 "review rule out", "admission after", "surveillance", "surveillance narrow",
                 "stewardship", "stewardship annex"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
