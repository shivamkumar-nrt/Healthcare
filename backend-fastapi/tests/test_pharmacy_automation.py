"""Job run history, alone and against NestJS. Setup: see test_tax_rates.py."""

import pytest

from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    call = Recorder(client, "/api/v1/pharmacy/jobs", found)
    call("never run", "GET", "/runs")
    insert(engine, "pharmacy_job_runs", tenantId=t, job="stock-watch", lastRunOn="2026-03-01",
           lastRunSucceeded=True, lastRunNote="3 items", lastRunAffected=3)
    insert(engine, "pharmacy_job_runs", tenantId=t, job="dues-watch", lastRunOn="2026-03-02",
           lastRunSucceeded=False)
    call("runs", "GET", "/runs")
    call("runs clerk", "GET", "/runs", who="clerk")
    call("no permission", "GET", "/runs", who="nobody")
    other = Recorder(client, "/api/v1/pharmacy/jobs", clinic(engine), names=call.names)
    other("foreign", "GET", "/runs")
    call.raw += other.raw
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_automation(results):
    assert results["runs"][0] == 200
    jobs = {j["job"]: j for j in results["runs"][1]["data"]}
    assert jobs["stock-watch"]["lastRunAffected"] == 3 and len(jobs) == 9


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
