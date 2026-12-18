"""Needs a migrated, disposable PostgreSQL in TEST_DATABASE_URL.

With NEST_URL also set (NestJS running on the same database, JWT_SECRET equal to
scenario.SECRET) every response is compared between the two servers.
"""

import os

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario

pytestmark = pytest.mark.skipif(
    not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set"
)


@pytest.fixture(scope="module")
def app():
    return create_app(
        Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft", frozenset({"klinivate.com"}))
    )


@pytest.fixture(scope="module")
def results(app):
    log = scenario.run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_defaults_and_create(results):
    assert [r["name"] for r in results["list seeds defaults"][1]["data"]] == [
        "Exempt", "GST 5%", "GST 12%", "GST 18%"
    ]
    status, body = results["create"]
    assert status == 201 and body["statusCode"] == 200
    assert body["data"]["name"] == "GST 28%" and body["data"]["ratePercent"] == 28


def test_masters_follow_the_rate(results):
    assert results["master follows"][1] == ["17.50", "taxable"]
    assert results["master exempt"][1] == ["0.00", "exempt"]


def test_access_is_refused(results):
    expected = {
        "no token": 401, "bad signature": 401, "expired token": 401, "challenge token": 401,
        "unknown type": 401, "dead session": 401, "wrong subdomain": 403, "closed clinic": 401,
        "no permission": 403, "reader cannot write": 403, "feature not in plan": 403,
        "expired plan cannot write": 403, "other clinic cannot touch": 404,
    }
    assert {step: results[step][0] for step in expected} == expected
    assert results["expired plan reads"][0] == 200
    assert len(results["audit row"][1]) == 1


def test_rate_limit(app):
    client = TestClient(app)
    own = {"x-tenant-subdomain": "rate-limit-test"}
    codes = [client.get(scenario.BASE, headers=own).status_code for _ in range(101)]
    assert codes[99] == 401 and codes[100] == 429


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = scenario.run(client, app.state.engine)
    differences = [
        f"{step}\n  nest:    {status} {body}\n  fastapi: {results[step][0]} {results[step][1]}"
        for step, status, body in theirs
        if (status, body) != results[step]
    ]
    assert not differences, "\n".join(differences)
