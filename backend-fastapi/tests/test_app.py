"""The root routes, alone and against NestJS. Setup: see test_tax_rates.py."""

import os

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

HEADERS = {
    "header": {"x-tenant-subdomain": "Clinic"},
    "subdomain": {"host": "abc.x.example.com"},
    "apex": {"host": "klinivate.com"},
    "two labels": {"host": "abc.example"},
    "address": {"host": "10.0.0.1:80"},
    "local": {"host": "abc.localhost:3000"},
}


def run(client):
    log = {}
    for name, headers in HEADERS.items():
        for path in ("/api/v1", "/api/v1/tenant-info"):
            response = client.get(path, headers=headers)
            log[f"{name} {path}"] = (response.status_code, response.json())
    return log


def test_app(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False))
    assert log["subdomain /api/v1"][1]["data"] == {"message": "Hello World!", "tenant": "abc"}
    assert all(status == 200 for status, _ in log.values())


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app):  # noqa: F811
    ours = run(TestClient(app, raise_server_exceptions=False))
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = [(step, *reply) for step, reply in run(client).items()]
    report = differences(theirs, ours)
    assert not report, report
