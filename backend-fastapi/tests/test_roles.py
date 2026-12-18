"""Clinic roles, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests import scenario
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

GRANTS = ("read", "create", "update", "delete")
PLAN = ("administration.roles",)
SLUGS = ("tenant:schedule:read", "tenant:patient.registration:search", "tenant:branches:create",
         "tenant:branches:update", "tenant:pharmacy.roles:read", "tenant:cms_page:read")


def _ensure(engine):
    with engine.begin() as c:
        for slug in SLUGS:
            if not c.execute(text("SELECT 1 FROM permissions WHERE slug = :s"), {"s": slug}).scalar():
                feature, action = slug.split(":")[1:]
                scenario._one(c, 'INSERT INTO permissions (slug, permission, "user", feature,'
                                 " description) VALUES (:s, :a, 'tenant', :f, :d)",
                              s=slug, a=action, f=feature, d="about " + feature)


def _sort_permissions(log):
    """Neither server orders a role's permissions."""
    def walk(value):
        if isinstance(value, dict):
            return {k: sorted((walk(x) for x in v), key=lambda p: p["slug"])
                    if k == "permissions" and isinstance(v, list) else walk(v)
                    for k, v in value.items()}
        return [walk(v) for v in value] if isinstance(value, list) else value

    return [(step, status, walk(body)) for step, status, body in log]


def run(client, engine):
    _ensure(engine)
    clinic = director_clinic(engine, "role", GRANTS, PLAN)
    other = director_clinic(engine, "role", GRANTS, PLAN)
    t = clinic["tenant"]
    member(engine, clinic, "desk", "Reception", clinic["branch"], ("tenant:schedule:read",))
    fixed = one(engine, 'INSERT INTO roles (name, "tenantId", "isPrimary", description) VALUES'
                        " ('Admin', :t, 1, 'seeded')", t=t)
    pharmacy = one(engine, 'INSERT INTO roles (name, "tenantId", "isPrimary", scope) VALUES'
                           " ('Pharmacy Admin', :t, 1, 'pharmacy')", t=t)
    run_sql(engine, 'UPDATE roles SET "isPrimary" = 1 WHERE "tenantId" = :t AND name = \'Director\'', t=t)
    # One live and one deleted holder of the pharmacy role.
    member(engine, clinic, "ph", "Pharmacy Admin", clinic["branch"])
    gone = member(engine, clinic, "gone", "Pharmacy Admin", clinic["branch"])
    run_sql(engine, 'UPDATE users SET "deletedAt" = now() WHERE id = :id', id=gone)
    with engine.connect() as c:
        director = str(c.execute(text("SELECT id FROM roles WHERE \"tenantId\" = :t AND name = 'Director'"),
                                 {"t": t}).scalar())
        foreign = str(c.execute(text("SELECT id FROM roles WHERE \"tenantId\" = :t AND name = 'Director'"),
                                {"t": other["tenant"]}).scalar())

    call = Rec(client, "/api/v1/roles", clinic, names={t: "<tenant>", director: "<director>",
                                                      fixed: "<admin>", pharmacy: "<pharm>"})
    branch = {**scenario.headers(clinic, "director"), "x-tenant-branch-slug": "main"}

    call("list", "GET", "?sortBy=name:ASC")
    call("list default", "GET", "?limit=3&page=2&sortBy=name:DESC")
    call("list search", "GET", "?search=adm&filter.isPrimary=1&sortBy=name:ASC")
    call("list branch", "GET", "?sortBy=name:ASC", who=branch)
    call("permissions", "GET", "/permissions")
    call("permissions branch", "GET", "/permissions", who=branch)
    call("get", "GET", f"/{director}")
    call("get pharmacy", "GET", f"/{pharmacy}")
    call("get foreign", "GET", f"/{foreign}")
    call("get bad id", "GET", "/abc")
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("no permission", "GET", who="nobody")

    base = {"name": " Helper ", "description": " d ",
            "permissionSlugs": [" tenant:schedule:read ", "tenant:schedule:read",
                                "tenant:patient.registration:search", ""]}
    for label, body in {
        "empty": {}, "types": {"name": 1, "description": 2, "permissionSlugs": "x"},
        "short": {"name": "a", "description": "d" * 501, "permissionSlugs": [1]},
        "unknown": {**base, "x": 1}, "long": {**base, "name": "n" * 81},
        "no slugs": {**base, "permissionSlugs": []}, "blank slugs": {**base, "permissionSlugs": [" "]},
        "admin only": {**base, "permissionSlugs": ["tenant:branches:create", "nope"]},
        "invalid": {**base, "permissionSlugs": ["nope", "tenant:schedule:read", "zz"]},
        "duplicate": {**base, "name": " Admin "},
    }.items():
        call(f"create {label}", "POST", json=body)
    call("create branch hidden", "POST", who=branch,
         json={**base, "permissionSlugs": ["tenant:branches:update", "tenant:cms_page:read"]})
    role = call("create", "POST", json=base)["data"]["id"]
    call("create again", "POST", json=base)
    call("create plain", "POST", json={"name": "Plain", "description": None,
                                       "permissionSlugs": ["tenant:schedule:read"]})

    for label, key, body in (
        ("locked director", director, {"description": "x"}),
        ("locked pharmacy", pharmacy, {"description": "x"}),
        ("foreign", foreign, {"description": "x"}),
        ("types", role, {"name": "a", "permissionSlugs": [2]}),
        ("empty slugs", role, {"permissionSlugs": []}),
        ("duplicate", role, {"name": "plain"}),
        ("duplicate exact", role, {"name": "Plain"}),
        ("nothing", role, {}),
        ("case only", role, {"name": "HELPER"}),
        ("nulls", role, {"name": None, "description": None, "permissionSlugs": None}),
        ("all", role, {"name": " Helper 2 ", "description": " new ",
                       "permissionSlugs": ["tenant:branches:update"]}),
        ("primary non director", fixed, {"description": " changed ",
                                         "permissionSlugs": ["tenant:schedule:read"]}),
    ):
        call(f"update {label}", "PUT", f"/{key}", json=body)
    call("update bad both", "PUT", "/abc", json={"name": 1})
    call("delete locked", "DELETE", f"/{fixed}")
    call("delete foreign", "DELETE", f"/{foreign}")
    member(engine, clinic, "holder", "Plain")
    plain = call.client.get("/api/v1/roles?search=Plain", headers=scenario.headers(clinic, "director"))
    plain = next(r["id"] for r in plain.json()["data"] if r["name"] == "Plain")
    call("delete in use", "DELETE", f"/{plain}")
    call("delete", "DELETE", f"/{role}")
    call("delete again", "DELETE", f"/{role}")

    call.rows(engine, "journal",
              'SELECT action::text, "entityType", "entityId" IS NULL, "oldData", "newData"'
              ' FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", "entityType", action', t=t)
    step, status, rows = call.log[-1]
    scrubbed = []
    for row in rows:
        for data in row[3:]:
            if data:
                data.pop("id", None)
                data["permissions"] = sorted(data.get("permissions", []), key=lambda p: p["slug"])
        scrubbed.append(row)
    call.log[-1] = (step, status, scrubbed)
    return _sort_permissions(call.log)


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_roles(results):
    for step in ("list", "permissions", "get", "update all", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create"][0] == 201
    assert results["get foreign"][0] == 404 and results["no permission"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
