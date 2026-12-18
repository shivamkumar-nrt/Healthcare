"""Drug interaction master, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    iso = medicine(engine, t, "Iso", "M1", genericName="Isotretinoin 10 mg (oral)")
    doxy = medicine(engine, t, "Doxy", "M2", genericName="x",
                    composition="Doxycycline 100mg + Zinc and Vitamin A")
    sil = medicine(engine, t, "Sil", "M3", genericName="Sildenafil Citrate")
    iso_iso = medicine(engine, t, "Both", "M4", genericName="Alpha / Beta")
    call = Recorder(client, "/api/v1/pharmacy/drug-interactions", found)
    missing = str(uuid.uuid4())
    base = {"ingredientA": " beta ", "ingredientB": "sildenafil", "severity": "Minor",
            "effect": " Mild. "}

    call("empty", "GET")
    call("create empty", "POST", json={})
    call("create types", "POST", json={
        "ingredientA": 1, "ingredientB": "ab", "severity": "major", "effect": "x" * 501,
        "advice": 2, "isActive": "true", "zz": 1})
    call("create same", "POST", json={**base, "ingredientB": "Beta 10mg"})
    one = call("create", "POST", json=base)["data"]["id"]
    two = call("create second", "POST", json={
        "ingredientA": "zinc", "ingredientB": "alpha", "severity": "Major", "effect": "Bad.",
        "advice": "  ", "isActive": False})["data"]["id"]
    call("create reversed", "POST", json={**base, "ingredientA": "Sildenafil",
                                          "ingredientB": "BETA"})
    call("check few", "POST", "/check", json={"medicineIds": [iso]})
    call("check same twice", "POST", "/check", json={"medicineIds": [iso, iso]})
    call("check faults", "POST", "/check", json={"medicineIds": []})
    call("check types", "POST", "/check", json={"medicineIds": "x", "zz": 1})
    call("check bad item", "POST", "/check", json={"medicineIds": ["x", 1]})
    call("starter", "POST", "/starter-list")
    call("starter again", "POST", "/starter-list")
    call("check", "POST", "/check", json={"medicineIds": [iso, doxy, sil, iso_iso, missing]})
    call("update faults", "PATCH", "/abc", json={"severity": "x"})
    call("update bad id", "PATCH", "/abc", json=base)
    call("update same pair", "PATCH", f"/{missing}", json={**base, "ingredientB": "beta"})
    call("update missing", "PATCH", f"/{missing}", json=base)
    call("update clash", "PATCH", f"/{two}", json=base)
    call("update unchanged", "PATCH", f"/{one}", json=base)
    call("update", "PATCH", f"/{two}", json={
        "ingredientA": "zinc", "ingredientB": "alpha", "severity": "Moderate",
        "effect": "Worse.", "advice": "Stop.", "isActive": None})
    call("list", "GET")
    call("list all", "GET", "?includeInactive=true&search=Zinc 5mg")
    call("list not all", "GET", "?includeInactive=1&search=")
    call("list faults", "GET", "?zz=1&search=" + "a" * 121)
    call("delete bad", "DELETE", "/abc")
    call("delete", "DELETE", f"/{one}")
    call("delete again", "DELETE", f"/{one}")
    call("recreate", "POST", json=base)
    for step, method, path in (("list", "GET", ""), ("create", "POST", ""),
                               ("starter", "POST", "/starter-list")):
        call(f"no permission {step}", method, path, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy/drug-interactions", clinic(engine),
                        names=call.names)
    stranger("foreign update", "PATCH", f"/{two}", json=base)
    stranger("foreign delete", "DELETE", f"/{two}")
    stranger("foreign check", "POST", "/check", json={"medicineIds": [iso, doxy]})
    stranger("foreign list", "GET")
    call.raw += stranger.raw
    # updatedAt is left out: on a host east of UTC, NestJS's timestamp transformer makes a save
    # write the old value back; a UTC server moves it, as we do.
    with engine.connect() as c:
        call.note("rows", [list(r) for r in c.execute(text(
            'SELECT "ingredientA", "ingredientB", severity, effect, advice, source, "isActive",'
            ' "deletedAt" IS NULL FROM pharmacy_drug_interactions'
            ' WHERE "tenantId" = :t ORDER BY 1, 2, 8'), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_drug_interactions(results):
    for step in ("list", "list all"):
        assert results[step][0] == 200 and results[step][1]["data"], (step, results[step])
    for step in ("create", "starter", "check"):
        assert results[step][0] == 201, (step, results[step])
    assert results["check"][1]["data"]
    assert results["update"][0] == 200


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
