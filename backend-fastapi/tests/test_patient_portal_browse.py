"""The signed-in booking lists, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, bearer, link, patient, run_sql
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"
LISTS = ("/booking/doctors", "/booking/procedures/catalog", "/booking/procedures/packages")


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    mine, second, foreign, closed = (portal_clinic.build(engine) for _ in range(4))
    for name, value in (("mine", mine), ("second", second), ("foreign", foreign),
                        ("closed", closed)):
        portal_clinic.names(call, value, name)
    run_sql(engine, "UPDATE tenants SET status = 'suspended' WHERE id = :t", t=closed["tenant"])
    me = call.person(patient(engine, mine), "me")
    link(engine, me["id"], second)
    loose = call.person(patient(engine), "loose")
    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    who = bearer(me, mine)
    day = (date.today() + timedelta(days=3)).isoformat()

    def get(step, path, headers=None, **kwargs):
        return call(step, "GET", path, who if headers is None else headers, **kwargs)

    for path in ("/clinic-doctors", "/booking/tenants", "/booking/availability", *LISTS):
        get(f"anonymous {path}", path, {})
        get(f"staff {path}", path, scenario.headers(mine))
        get(f"ghost {path}", path, bearer(ghost),
            params={"tenantId": mine["tenant"]} if path in LISTS else None)
    get("clinic doctors", "/clinic-doctors")
    get("clinic doctors unlinked", "/clinic-doctors", bearer(loose))

    body = call("tenants", "GET", "/booking/tenants", who, keep=False)
    ours = {c["tenant"] for c in (mine, second, foreign, closed)}
    body["data"] = sorted((t for t in body["data"] if t["id"] in ours),
                          key=lambda t: call.names[t["id"]])
    call.note("tenants", body)

    for path in LISTS:
        get(f"mine {path}", path, params={"tenantId": mine["tenant"]})
        # Booking is open at any active clinic, not only the patient's own.
        get(f"other clinic {path}", path, params={"tenantId": foreign["tenant"]})
        get(f"closed {path}", path, params={"tenantId": closed["tenant"]})
        get(f"unknown {path}", path, params={"tenantId": str(uuid.UUID(int=0))})
        get(f"no tenant {path}", path)
        get(f"bad tenant {path}", path, params={"tenantId": "x", "zz": "1"})
    query = {"tenantId": mine["tenant"], "doctorId": mine["doctor"], "branchId": mine["branch"],
             "appointmentDate": day}
    get("availability", "/booking/availability", params=query)
    get("availability procedure", "/booking/availability",
        params={**query, "doctorId": mine["second"], "visitType": "Procedure"})
    get("availability empty", "/booking/availability", params={})
    get("availability faults", "/booking/availability",
        params={**query, "visitType": "x", "appointmentDate": "2026-13-45"})
    get("availability foreign doctor", "/booking/availability",
        params={**query, "doctorId": foreign["doctor"]})
    get("availability foreign branch", "/booking/availability",
        params={**query, "branchId": foreign["branch"]})
    get("availability closed", "/booking/availability",
        params={**query, "tenantId": closed["tenant"]})
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_lists(results):
    assert results["clinic doctors"][0] == 200 and len(results["clinic doctors"][1]["data"]) == 6
    assert results["clinic doctors unlinked"][1]["data"] == []
    assert len(results["tenants"][1]["data"]) == 3
    assert results["availability"][1]["data"]["slots"]
    for path in LISTS:
        assert results[f"mine {path}"][0] == 200 and results[f"mine {path}"][1]["data"]
        assert results[f"closed {path}"][0] == 400


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
