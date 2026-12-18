"""IPD diet, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

TODAY = str(date.today())


def seed(s: Ipd) -> None:
    s.admit("stay", "Stay One")
    s.admit("fast", "Aman Two")
    s.admit("free", "Free Three", admittedOn=ago(hours=1))
    s.admit("gone", "Gone Four", status="Discharged", dischargedOn=ago(days=1))
    s.admit("far", "Far Five", branch="annex")
    s.sql("UPDATE patients SET allergies = '{Peanut,Milk}' WHERE id = :p",
          p=s.ids["stay_patient"])
    s.chart("ipd_orders", "free", orderType="Diet", orderedByUserId=s.director,
            orderedAt=ago(days=2), startAt=ago(days=2), instruction="  old soft food ")
    s.chart("ipd_orders", "free", orderType="Diet", orderedByUserId=s.director,
            orderedAt=ago(days=1), startAt=ago(days=1), instruction="  salt free ")


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    d = lambda key: f"/admissions/{s.ids[key]}/diet"
    nothing = str(uuid.uuid4())

    s("types", "GET", "/diet/types")
    for label, body in {
        "empty": {}, "types": {"id": "x", "code": 1, "name": "", "description": "d" * 301},
        "bad code": {"code": "1abc", "name": "x"}, "standard": {"code": "soft", "name": "x"},
        "blank name": {"code": "ab", "name": "   "},
    }.items():
        s(f"type invalid {label}", "PUT", "/diet/types", json=body)
    keto = s.data("type create", "PUT", "/diet/types",
                  json={"code": " keto diet ", "name": " Keto ", "description": "  "})
    atkins = s.data("type create 2", "PUT", "/diet/types",
                    json={"code": "atk", "name": "Atkins", "description": "low"})
    s("type duplicate", "PUT", "/diet/types", json={"code": "KETO-DIET", "name": "Other"})
    s("type update", "PUT", "/diet/types",
      json={"id": keto["id"], "code": "keto_diet", "name": "Keto 2"})
    s("type update unknown", "PUT", "/diet/types",
      json={"id": nothing, "code": "zz", "name": "z"})
    s("type foreign", "PUT", "/diet/types",
      json={"id": keto["id"], "code": "zz", "name": "z"}, who=other.headers())
    s("retire bad id", "POST", "/diet/types/abc/retire")
    s("retire unknown", "POST", f"/diet/types/{nothing}/retire")
    s("retire", "POST", f"/diet/types/{atkins['id']}/retire")
    s("retire again", "POST", f"/diet/types/{atkins['id']}/retire")
    s("types active", "GET", "/diet/types?all=false")
    s("types all", "GET", "/diet/types?all=true")
    s("types junk query", "GET", "/diet/types?zz=1")

    for label, path in (("order", ""), ("stop", "/stop"), ("meal", "/meals")):
        s(f"bad id and body {label}", "POST", f"/admissions/abc/diet{path}", json={"zz": 1})
    s("bad id", "GET", "/admissions/abc/diet")
    s("unknown", "GET", f"/admissions/{nothing}/diet")
    s("foreign", "GET", d("stay"), who=other.headers())
    s("no order", "GET", d("stay"))
    s("fresh admission", "GET", d("free"))
    for label, body in {
        "empty": {}, "types": {"route": "IV", "dietCode": 1, "consistency": "Hard",
                               "caloriesKcal": "a", "proteinG": 0, "fluidLimitMl": 1.5,
                               "restrictions": "r" * 501, "nbmUntil": "soon"},
        "no diet": {"route": "Oral"}, "nbm code": {"route": "Oral", "dietCode": "nbm"},
        "oral reason": {"route": "Oral", "dietCode": "SOFT", "nbmReason": "why"},
        "tube soft": {"route": "Tube", "dietCode": "SOFT", "consistency": "Soft"},
        "nbm no reason": {"route": "NBM"},
        "nbm diet": {"route": "NBM", "nbmReason": "surgery", "dietCode": "SOFT"},
        "nbm targets": {"route": "NBM", "nbmReason": "surgery", "proteinG": 5},
        "nbm past": {"route": "NBM", "nbmReason": "surgery", "nbmUntil": "2020-01-01"},
        "unknown diet": {"route": "Oral", "dietCode": "ATK"},
    }.items():
        s(f"order invalid {label}", "POST", d("stay"), json=body)
    s("order discharged", "POST", d("gone"), json={"route": "Oral", "dietCode": "SOFT"})
    s("stop nothing", "POST", f"{d('stay')}/stop", json={"reason": "done now"})
    s("stop short", "POST", f"{d('stay')}/stop", json={"reason": "   a   "})
    s("order", "POST", d("stay"), json={
        "route": "Oral", "dietCode": "diabetic", "caloriesKcal": "1800", "proteinG": 60,
        "fluidLimitMl": 1500, "restrictions": " no sugar ", "instructions": " "})
    s("order replace", "POST", d("stay"), json={"route": "Tube", "dietCode": "keto diet"})
    s("order nbm", "POST", d("fast"), json={"route": "NBM", "nbmReason": " surgery ",
                                            "nbmUntil": "2030-01-01T10:00:00.000Z"})
    s("order annex", "POST", d("far"), json={"route": "Oral", "dietCode": "NORMAL"})

    meal = {"mealDate": TODAY, "meal": "Lunch", "outcome": "Little"}
    for label, body in {
        "empty": {}, "types": {"mealDate": "1/1", "meal": "Brunch", "outcome": "Some", "note": 1},
        "future": {**meal, "mealDate": "2999-01-01"},
        "old": {**meal, "mealDate": str(date.today() - timedelta(days=3))},
        "withheld": {**meal, "outcome": "Withheld"}, "missed": {**meal, "outcome": "Missed"},
    }.items():
        s(f"meal invalid {label}", "POST", f"{d('stay')}/meals", json=body)
    s("meal discharged", "POST", f"{d('gone')}/meals", json=meal)
    s("meal nbm eating", "POST", f"{d('fast')}/meals", json=meal)
    s("meal nbm withheld", "POST", f"{d('fast')}/meals", json={**meal, "outcome": "Withheld"})
    s("meal", "POST", f"{d('stay')}/meals", json=meal)
    s("meal dinner", "POST", f"{d('stay')}/meals",
      json={**meal, "meal": "Dinner", "outcome": "Refused", "note": " no "})
    s("meal correct", "POST", f"{d('stay')}/meals", json={**meal, "note": " ate a bit "})
    s("meal breakfast", "POST", f"{d('free')}/meals", json={**meal, "meal": "Breakfast"})
    s("diet", "GET", d("stay"))
    s("diet nbm", "GET", d("fast"))
    s("slip", "GET", "/diet/kitchen-slip")
    s("slip meal", "GET", "/diet/kitchen-slip?meal=Lunch")
    s("slip ward", "GET", f"/diet/kitchen-slip?wardId={s.ids['annex_ward']}&meal=Lunch")
    s("slip other ward", "GET", f"/diet/kitchen-slip?wardId={nothing}")
    s("slip bad", "GET", "/diet/kitchen-slip?wardId=1&meal=x&zz=2")
    s("slip active branch", "GET", "/diet/kitchen-slip",
      who={**s.headers(), "x-active-branch-id": s.ids["annex"]})
    s("stop", "POST", f"{d('stay')}/stop", json={"reason": "  going home  "})
    s("diet stopped", "GET", d("stay"))

    s("no token", "GET", "/diet/types", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (("types", "GET", "/diet/types"), ("type", "PUT", "/diet/types"),
                                ("slip", "GET", "/diet/kitchen-slip"),
                                ("order", "POST", d("stay")),
                                ("meal", "POST", f"{d('stay')}/meals")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("orders", 'SELECT "dietCode", "dietName", route, consistency, "caloriesKcal",'
                      ' "proteinG", "fluidLimitMl", restrictions, instructions, "nbmReason",'
                      ' "nbmUntil", status, "endReason", "replacedById" IS NULL, "endedAt" FROM'
                      ' ipd_diet_orders WHERE "tenantId" = :t ORDER BY "dietCode", status')
    s.table("meals", 'SELECT "mealDate", meal, outcome, note, "dietOrderId" IS NULL FROM'
                     ' ipd_diet_meals WHERE "tenantId" = :t ORDER BY meal, outcome')
    s.table("types stored", 'SELECT code, name, description, "isActive" FROM ipd_diet_types'
                            ' WHERE "tenantId" = :t ORDER BY code')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("types", "type create", "retire", "order", "order replace", "order nbm", "meal",
                 "meal correct", "diet", "slip", "stop"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
