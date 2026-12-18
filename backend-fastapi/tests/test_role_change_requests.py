"""Role change requests, alone and against NestJS. Setup: see test_tax_rates.py."""

import datetime as dt
import uuid

import pytest
from sqlalchemy import text

from tests import scenario
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

GRANTS = ("read",)
PLAN = ("administration.roles",)
BASE = "/api/v1/role-change-requests"


def run(client, engine):
    clinic = director_clinic(engine, "role", GRANTS, PLAN)
    other = director_clinic(engine, "role", GRANTS, PLAN)
    t, branch = clinic["tenant"], clinic["branch"]
    desk = member(engine, clinic, "desk", "Reception", branch, first="Dee", last="Desk",
                  gender="female", dateOfBirth="1990-02-03", consultationFee=250)
    member(engine, clinic, "second", "Director", branch, first="Sec", last="Ond")
    member(engine, clinic, "owner", "Reception", branch)
    run_sql(engine, 'UPDATE users SET "isTenantOwner" = true WHERE id = :id',
            id=clinic["users"]["owner"])
    nurse = one(engine, 'INSERT INTO roles (name, "tenantId") VALUES (\'Nurse\', :t)', t=t)
    one(engine, 'INSERT INTO roles (name, "tenantId", "isPrimary", scope) VALUES'
                " ('Pharmacy Admin', :t, 1, 'pharmacy')", t=t)
    run_sql(engine, 'INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
                    ' "isPrimary") VALUES (:t, :u, :b, true)', t=t, u=desk, b=branch)
    run_sql(engine, 'INSERT INTO user_sessions (id, "userId", "tenantId", "userType", "expiresAt")'
                    " VALUES (gen_random_uuid(), :u, :t, 'TENANT', now() + interval '1 day')",
            u=desk, t=t)
    with engine.connect() as c:
        reception = str(c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                                  {"u": desk}).scalar())
        foreign = str(c.execute(text('SELECT id FROM roles WHERE "tenantId" = :t'),
                                {"t": other["tenant"]}).scalar())

    call = Rec(client, BASE, clinic, names={t: "<tenant>", nurse: "<nurse>"})
    call("mine empty", "GET", "/mine", who="desk")
    call("mine owner", "GET", "/mine", who="owner")
    call("roles", "GET", "/roles", who="desk")
    call("list empty", "GET", who="director")
    call("list not director", "GET", who="desk")
    call("list bad status", "GET", "?status=Nope&x=1", who="director")

    good = {"requestedRoleId": nurse, "reason": "  I work as a nurse now  "}
    for label, body, who in (
        ("empty", {}, "desk"),
        ("types", {"requestedRoleId": "x", "reason": "  a  ", "extra": 1}, "desk"),
        ("long", {"requestedRoleId": nurse, "reason": "r" * 1001}, "desk"),
        ("owner", good, "owner"),
        ("foreign role", {**good, "requestedRoleId": foreign}, "desk"),
        ("same role", {**good, "requestedRoleId": reception}, "desk"),
        ("create", good, "desk"),
        ("pending", good, "desk"),
    ):
        call(f"create {label}", "POST", json=body, who=who)
    request_id = next(r["id"] for r in client.get(
        BASE, headers=scenario.headers(clinic, "director")).json()["data"])
    call("mine", "GET", "/mine", who="desk")
    call("list", "GET", who="director")
    call("list pending", "GET", "?status=Pending", who="director")
    call("approve bad id", "POST", "/abc/approve", json={})
    call("approve bad body", "POST", f"/{request_id}/approve", json={"note": 5, "x": 1})
    call("approve bad both", "POST", "/abc/approve", json={"note": 5})
    call("approve missing", "POST", f"/{uuid.uuid4()}/approve", json={})
    call("approve not director", "POST", f"/{request_id}/approve", json={}, who="desk")
    call("reject no note", "POST", f"/{request_id}/reject", json={"note": "  a "})
    call("approve", "POST", f"/{request_id}/approve", json={"note": "  welcome "})
    call("approve again", "POST", f"/{request_id}/approve", json={})
    call("reject answered", "POST", f"/{request_id}/reject", json={"note": "too late"})
    call("list approved", "GET", "?status=Approved", who="director")

    # The second round is refused; a Director cannot answer their own request.
    call("create own", "POST", json={**good, "reason": "moving on"}, who="second")
    own = client.get(BASE + "/mine", headers=scenario.headers(clinic, "second")).json()
    own = own["data"]["latest"]["id"]
    call("approve own", "POST", f"/{own}/approve", json={}, who="second")
    call("reject", "POST", f"/{own}/reject", json={"note": " not now "})
    call("mine rejected", "GET", "/mine", who="second")

    # Ten an hour per member, refused requests included.
    for n in range(4):
        call(f"create throttle {n}", "POST", json={}, who="desk")

    call.rows(engine, "member",
              'SELECT u."roleId", p."branchId", a."branchId", a."isPrimary" FROM users u'
              ' JOIN user_profiles p ON p."userId" = u.id LEFT JOIN user_branch_assignments a'
              ' ON a."userId" = u.id WHERE u.id = :u', u=desk)
    call.rows(engine, "sessions",
              'SELECT "revokedAt" IS NOT NULL, "revokeReason", "revokedByUserId" FROM user_sessions'
              ' WHERE "userId" = :u', u=desk)
    call.rows(engine, "notices",
              'SELECT title, message, "entityType", "actionLabel", "actionUrl", type::text'
              ' FROM notifications WHERE "tenantId" = :t ORDER BY title, message', t=t)
    call.rows(engine, "journal",
              'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", "entityType", action', t=t)
    step, status, rows = call.log[-1]
    for row in rows:
        for data in row[2:]:
            if data:
                # Varies by run: the branch's tag and the generated e-mail.
                for key in ("branches", "email", "branchName"):
                    data.pop(key, None)
    return [(step, status, _when(body)) for step, status, body in call.log]


def _when(value):
    """The review time differs between runs; that it is close to now does not."""
    if isinstance(value, dict):
        return {k: _near_now(v) if k == "reviewedAt" else _when(v) for k, v in value.items()}
    return [_when(v) for v in value] if isinstance(value, list) else value


def _near_now(value):
    if not value:
        return value
    age = dt.datetime.now(dt.UTC) - dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    return "<now>" if abs(age.total_seconds()) < 300 else value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_role_change_requests(results):
    for step in ("mine", "roles", "list", "approve", "reject"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create create"][0] == 201, results["create create"]
    assert results["approve not director"][0] == 403
    assert results["create throttle 3"][0] == 429, results["create throttle 3"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
