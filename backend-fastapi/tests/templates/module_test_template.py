"""TEMPLATE: tests for a generated CRUD module. Copy to tests/test_<module>.py and edit.

    cp tests/templates/module_test_template.py tests/test_lab_tests.py
    then change FEATURE / BASE / BODY below.

Needs a migrated, DISPOSABLE PostgreSQL:
    export TEST_DATABASE_URL="postgresql://postgres:@127.0.0.1:<port>/postgres"
    (python scripts/test_db.py <empty dir> starts one and prints the URL)
Without it the tests are skipped. Do not point this at real data.

Pattern (same as tests/test_departments.py):
  * `director_clinic(engine, FEATURE, GRANTS)` seeds a clinic whose Director holds
    tenant:<FEATURE>:<action> for each action in GRANTS.
  * `Recorder(client, BASE, clinic)` makes calls as that Director; `who="nobody"` calls with a user
    that has no permissions; `call.ids[<name>]` holds the id of a created row, keyed by its "name".
  * A second clinic proves tenant isolation (their data is 404 to us).
Optional: set NEST_URL to also compare every response with the NestJS backend (see the
`test_same_responses_as_nestjs` pattern in test_departments.py). Not needed for new modules.

This file is in tests/templates/ and named *_template.py so pytest does not collect it.
"""

import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import Recorder, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared app fixture + skip rule)

FEATURE = "lab_tests"          # module name = permission feature: tenant:lab_tests:read ...
BASE = "/api/v1/lab-tests"
GRANTS = ("read", "create", "update", "delete")
BODY = {"name": " Widget ", "description": "first"}


def run(client, engine):
    clinic = director_clinic(engine, FEATURE, GRANTS)
    other = director_clinic(engine, FEATURE, GRANTS)
    call = Recorder(client, BASE, clinic)
    call("empty list", "GET")
    call("create", "POST", json=BODY)
    call("duplicate name", "POST", json={**BODY, "name": "widget"})
    call("validation empty", "POST", json={})
    call("validation long", "POST", json={"name": "n" * 121})
    call("list", "GET", "?sortBy=name:DESC&limit=1&search=wid&filter.isActive=true")
    call("list needs permission", "GET", who="nobody")
    row = call.ids["Widget"]  # created names are trimmed
    call("get", "GET", f"/{row}")
    call("get bad id", "GET", "/abc")
    call("get foreign clinic", "GET", f"/{row}", who=scenario.headers(other, "director"))
    call("update", "PUT", f"/{row}", json={"name": "Gadget", "isActive": False})
    call("delete", "DELETE", f"/{row}")
    call("delete again", "DELETE", f"/{row}")
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_crud(results):
    assert results["create"][0] == 201
    assert results["create"][1]["data"]["name"] == "Widget"
    assert results["duplicate name"][0] == 400
    assert results["validation empty"][0] == 400 and results["validation long"][0] == 400
    assert results["list"][0] == 200 and "meta" in results["list"][1]
    assert results["update"][1]["data"]["isActive"] is False
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


def test_access_and_tenancy(results):
    assert results["list needs permission"][0] == 403
    assert results["get foreign clinic"][0] == 404
    assert results["get bad id"][0] == 400
