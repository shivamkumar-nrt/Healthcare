"""Biomedical categories, vendors and settings, against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.biomedical_seed import clinic, refusals
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine):
    s = clinic(client, engine)
    other = clinic(client, engine)
    nothing = str(uuid.uuid4())

    s("categories first", "GET", "/categories")
    s("settings first", "GET", "/settings")
    for label, body in {
        "empty": {}, "types": {"name": 1, "description": 2, "pmIntervalDays": "x"},
        "short": {"name": "a"}, "long": {"name": "n" * 121, "description": "d" * 501},
        "range": {"name": "Ok", "pmIntervalDays": 0, "calibrationIntervalDays": 1826},
        "decimal": {"name": "Ok", "pmIntervalDays": 1.5}, "extra": {"name": "Ok", "zz": 1},
    }.items():
        s(f"category invalid {label}", "POST", "/categories", json=body)
    mri = s.data("category add", "POST", "/categories",
                 json={"name": "  Imaging ", "description": "  ", "pmIntervalDays": 90,
                       "calibrationIntervalDays": 365})
    lab = s.data("category add 2", "POST", "/categories", json={"name": "Lab"})
    s("category duplicate", "POST", "/categories", json={"name": " IMAGING"})
    s("category bad id and body", "PUT", "/categories/abc", json={"name": 1})
    s("category bad id", "PUT", "/categories/abc", json={"name": "Fine"})
    s("category unknown", "PUT", f"/categories/{nothing}", json={"name": "Fine"})
    s("category foreign", "PUT", f"/categories/{mri['id']}", json={"name": "Fine"},
      who=other.headers())
    s("category rename clash", "PUT", f"/categories/{lab['id']}", json={"name": "imaging"})
    s("category save", "PUT", f"/categories/{lab['id']}",
      json={"name": "Laboratory", "description": " bench ", "pmIntervalDays": 30})
    s("category save same", "PUT", f"/categories/{lab['id']}",
      json={"name": "Laboratory", "description": "bench", "pmIntervalDays": 30})
    s("active bad id and body", "PATCH", "/categories/abc/active", json={"isActive": "x"})
    s("active bad id", "PATCH", "/categories/abc/active", json={"isActive": True})
    s("active unknown", "PATCH", f"/categories/{nothing}/active", json={"isActive": True})
    s("active empty", "PATCH", f"/categories/{lab['id']}/active", json={})
    s("category off", "PATCH", f"/categories/{lab['id']}/active", json={"isActive": False})
    s("category off again", "PATCH", f"/categories/{lab['id']}/active", json={"isActive": False})
    s("categories", "GET", "/categories")
    s("categories all", "GET", "/categories?all=true")
    s("categories all false", "GET", "/categories?all=false")
    s("categories bad flag", "GET", "/categories?all=maybe")
    s("category on", "PATCH", f"/categories/{lab['id']}/active", json={"isActive": True})

    for label, body in {
        "empty": {}, "types": {"name": 1, "phone": 1, "email": 2, "gstin": 3},
        "phone": {"name": "Vend", "phone": "abc"}, "email": {"name": "Vend", "email": "nope"},
        "gstin": {"name": "Vend", "gstin": "123"}, "gstin lower": {"name": "Vend",
                                                                   "gstin": "27abcde1234f1z5"},
        "long": {"name": "Vend", "notes": "n" * 1001, "address": "a" * 501,
                 "contactPerson": "c" * 121},
    }.items():
        s(f"vendor invalid {label}", "POST", "/vendors", json=body)
    v1 = s.data("vendor add", "POST", "/vendors", json={
        "name": " Philips Service ", "contactPerson": " Ravi ", "phone": "+91 98765 43210",
        "email": "svc@example.test", "address": " Pune ", "gstin": "27ABCDE1234F1Z5",
        "notes": " n "})
    v2 = s.data("vendor add 2", "POST", "/vendors", json={"name": "Siemens", "gstin": ""})
    s("vendor duplicate", "POST", "/vendors", json={"name": "philips service"})
    s("vendor bad id and body", "PUT", "/vendors/abc", json={"name": 1})
    s("vendor unknown", "PUT", f"/vendors/{nothing}", json={"name": "Fine"})
    s("vendor foreign", "PUT", f"/vendors/{v1['id']}", json={"name": "Fine"}, who=other.headers())
    s("vendor clash", "PUT", f"/vendors/{v2['id']}", json={"name": "PHILIPS SERVICE"})
    s("vendor save", "PUT", f"/vendors/{v2['id']}",
      json={"name": "Siemens India", "gstin": "29abcde1234f1z5", "phone": ""})
    s("vendor active bad id", "PATCH", "/vendors/abc/active", json={"isActive": False})
    s("vendor active bad body", "PATCH", f"/vendors/{v2['id']}/active", json={"isActive": 1})
    s("vendor off", "PATCH", f"/vendors/{v2['id']}/active", json={"isActive": False})
    s("vendors", "GET", "/vendors")
    s("vendors all", "GET", "/vendors?all=true")

    s("settings", "GET", "/settings")
    for label, body in {"empty": {}, "types": {"expiryAlertDays": "a", "pmDueSoonDays": 1.5},
                        "range": {"expiryAlertDays": 0, "pmDueSoonDays": 91},
                        "high": {"expiryAlertDays": 366, "pmDueSoonDays": 1}}.items():
        s(f"settings invalid {label}", "PUT", "/settings", json=body)
    s("settings save", "PUT", "/settings", json={"expiryAlertDays": 45, "pmDueSoonDays": 10})
    s("settings read", "GET", "/settings")
    s("settings other clinic", "GET", "/settings", who=other.headers())

    refusals(s, (("categories", "GET", "/categories"), ("category add", "POST", "/categories"),
                 ("vendors", "GET", "/vendors"), ("vendor add", "POST", "/vendors"),
                 ("settings", "GET", "/settings"), ("settings save", "PUT", "/settings")))
    only = clinic(client, engine, ("tenant:biomedical.ticket:create",))
    only("create-only categories", "GET", "/categories")
    only("create-only vendors", "GET", "/vendors")
    only("create-only add", "POST", "/categories", json={"name": "Zed"})
    s.log.extend(only.log)

    s.table("categories stored", 'SELECT name, description, "pmIntervalDays", "calibrationIntervalDays",'
                          ' "isActive" FROM bme_categories WHERE "tenantId" = :t ORDER BY name')
    s.table("vendors stored", 'SELECT name, "contactPerson", phone, email, address, gstin, notes,'
                       ' "isActive" FROM bme_vendors WHERE "tenantId" = :t ORDER BY name')
    s.table("settings stored", 'SELECT "expiryAlertDays", "pmDueSoonDays" FROM bme_settings'
                               ' WHERE "tenantId" = :t')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("categories first", "settings first", "category add", "category save",
                 "category off", "categories", "vendor add", "vendor save", "vendor off",
                 "vendors", "settings", "settings save", "create-only categories"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
