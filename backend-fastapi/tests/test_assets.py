"""Assets, alone and against NestJS. Setup: see test_tax_rates.py.

A stored upload lands under <cwd>/public, so success runs on FastAPI only.
"""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.platform_admin import scrub
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401

BASE = "/api/v1/assets"
PNG = {"f": ("a.png", b"\x89PNGdata", "image/png")}


def _clinic(engine):
    clinic = scenario.seed(engine, features=("administration.media",))
    grant(engine, clinic, {"asset": ("create",)})
    return clinic


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    unplanned = scenario.seed(engine, features=())
    grant(engine, unplanned, {"asset": ("create",)})
    with engine.begin() as c:
        patient = scenario._one(c, 'INSERT INTO patients ("fullName") VALUES (\'P\')')
        c.execute(text('INSERT INTO patient_tenant_links ("patientId", "tenantId")'
                       " VALUES (:p, :t)"), {"p": patient, "t": clinic["tenant"]})
    log = []

    def call(step, method, path, who=None, **kwargs):
        headers = scenario.headers(clinic) if who is None else who
        response = client.request(method, BASE + path, headers=headers, **kwargs)
        log.append((step, response.status_code, scrub(response.json(), {})))

    me = scenario.headers(clinic)
    sick = scenario.headers({"users": {"p": patient}, "tenant": None, "slug": clinic["slug"]},
                            "p", type="PATIENT")
    anonymous = {"x-tenant-subdomain": clinic["slug"]}
    call("health", "GET", "/health", who={})
    call("no token", "POST", "/upload", who=anonymous, files=PNG)
    call("forbidden", "POST", "/upload", who=scenario.headers(clinic, "reader"), files=PNG)
    call("not in plan", "POST", "/upload", who=scenario.headers(unplanned), files=PNG)
    call("not multipart", "POST", "/upload", json={})
    call("no file", "POST", "/upload", files={"f": (None, "x")})
    call("unknown address", "POST", "/upload",
         who=scenario.headers(clinic, subdomain="nowhere"), files=PNG)
    call("foreign address", "POST", "/upload",
         who=scenario.headers(clinic, subdomain=other["slug"]), files=PNG)
    for label, file in {"executable": ("a.EXE", b"x", "image/png"),
                        "extension": ("a.svg", b"x", "image/svg+xml"),
                        "mime": ("a.png", b"x", "text/html"),
                        "trailing dot": ("a.", b"x", "image/png")}.items():
        call(f"upload {label}", "POST", "/upload", files={"f": file})
    call("missing", "GET", "/uploads/none.png")
    call("missing nested", "GET", "/uploads/a/b/none.png", who=anonymous)
    call("unknown tenant", "GET", "/uploads/none.png", who={"x-tenant-subdomain": "nowhere"})
    call("dots", "GET", "/uploads/a..b.png", who=anonymous)
    call("patient foreign", "GET", f"/uploads/none.png?tenantId={other['tenant']}", who=sick)
    call("patient own", "GET", f"/uploads/none.png?tenantId={clinic['tenant']}", who=sick)
    call("patient bad id", "GET", "/uploads/none.png?tenantId=abc", who=sick)
    call("bad token is anonymous", "GET", "/uploads/none.png",
         who={**anonymous, "Authorization": "Bearer a.b.c"})
    return log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_refusals(results):
    assert results["health"][0] == 200 and results["forbidden"][0] == 403
    assert results["upload executable"][0] == 400 and results["missing"][0] == 404
    assert results["patient foreign"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_upload_and_serve(app, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.chdir(tmp_path)
    client = TestClient(app, raise_server_exceptions=False)
    clinic, other = _clinic(app.state.engine), _clinic(app.state.engine)
    me = scenario.headers(clinic)
    made = client.post(BASE + "/upload", headers=me, files=PNG)
    assert made.status_code == 201, made.text
    url = made.json()["data"]["url"]
    assert url.startswith("/public/uploads/") and url.endswith(".png")
    name = url.split("/")[-1]
    stored = tmp_path / "public" / clinic["tenant"] / "uploads" / name
    assert stored.read_bytes() == PNG["f"][1]

    for headers in (me, {"x-tenant-subdomain": clinic["slug"]}):
        got = client.get(f"{BASE}/uploads/{name}", headers=headers)
        assert got.status_code == 200 and got.content == PNG["f"][1]
        assert got.headers["content-type"] == "image/png"
        assert got.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get(f"{BASE}/uploads/{name}",
                      headers=scenario.headers(other)).status_code == 404
    big = client.post(BASE + "/upload", headers=me,
                      files={"f": ("big.png", b"0" * (10 * 1024 * 1024 + 1), "image/png")})
    kept = stored.parent / big.json()["data"]["url"].split("/")[-1]
    assert kept.stat().st_size == 10 * 1024 * 1024
    nested = stored.parent / "deep" / "x.bin"
    nested.parent.mkdir()
    nested.write_bytes(b"n")
    got = client.get(f"{BASE}/uploads/deep/x.bin", headers=me)
    assert got.content == b"n" and got.headers["content-type"] == "application/octet-stream"
    # Another clinic's file must stay out of reach whatever the path says.
    for path in (f"%2e%2e/{clinic['tenant']}/uploads/{name}",
                 f"uploads/%2e%2e%2f%2e%2e%2f{clinic['tenant']}/uploads/{name}"):
        got = client.get(f"{BASE}/{path}", headers=scenario.headers(other))
        assert got.status_code in (400, 404), (path, got.status_code)
