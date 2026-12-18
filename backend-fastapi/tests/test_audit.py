"""The audit trail, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import re
import uuid

import pytest

from tests import scenario
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("dashboard.access", "analytics.reports.operations")

# (action, entity, who, old, new, agent, ip, request id, minutes ago)
ENTRIES = (
    ("CREATE", "tax_rate", "director", None, {"a": 1}, "Mozilla Chrome/1 Safari", "10.0.0.1", "r1", 1),
    ("DELETE", "role", "director", {"name": "x"}, None, "Edg/1", None, None, 2),
    ("LOGIN", "user_session", "desk", None, None, "iPhone Safari", "10.0.0.2", "r2", 3),
    ("LOGIN_FAILED", "user", "stranger", None, None, "iPad Firefox", None, "r3", 4),
    ("PASSWORD_CHANGED", "user.account-setting", "desk", {}, None, "curl", None, "r4", 5),
    ("STATUS_CHANGE", "pharmacy_operator", "gone", {"s": 1}, {"s": 2}, "Android", None, "r5", 6),
    ("EXPORT", "report", "desk", None, None, None, None, "r6", 3000),
)


def run(client, engine):
    clinic = director_clinic(engine, "dashboard", ("read",), PLAN)
    t, branch = clinic["tenant"], clinic["branch"]
    member(engine, clinic, "desk", "Reception", branch, ("tenant:dashboard:read",),
           first="asha", last="Desk")
    # A second permission for the Director role: it opens the sign-in history.
    member(engine, clinic, "boss", "Director", branch, ("tenant:analytics.reports:operations",))
    member(engine, clinic, "stranger", "Reception", branch, first="Asha", last="desk")
    run_sql(engine, 'DELETE FROM user_profiles WHERE "userId" = :u', u=clinic["users"]["stranger"])
    people = dict(clinic["users"], gone=str(uuid.uuid4()))
    names = {t: "<tenant>"}
    for n, (action, entity, who, old, new, agent, ip, request_id, ago) in enumerate(ENTRIES):
        row = one(engine, 'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace",'
                          ' action, "entityType", "entityId", "oldData", "newData", "userAgent", ip,'
                          ' "requestId", "createdAt") VALUES (:t, :u, \'tenant\', :a, :e, :i,'
                          " CAST(:o AS jsonb), CAST(:n AS jsonb), :g, :ip, :r,"
                          " (now() AT TIME ZONE 'utc') - make_interval(mins => :ago))",
                  t=t, u=people[who], a=action, e=entity, i=None if n % 2 else f"e{n}",
                  o=None if old is None else json.dumps(old),
                  n=None if new is None else json.dumps(new), g=agent, ip=ip, r=request_id, ago=ago)
        names[row] = f"<log{n}>"

    call = Rec(client, "/api/v1/audit", clinic, names=names)
    for label, query in (
        ("all", ""), ("activity", "?view=activity"), ("logins", "?view=login-history"),
        ("changes", "?view=data-changes"), ("search", "?search=%20ASHA%20"),
        ("search ip", "?search=10.0.0.2"), ("bad view", "?view=x&other=1"),
        ("twice", "?search=a&search=b"),
    ):
        call(label, "GET", "/logs" + query)
    call("desk logins", "GET", "/logs?view=login-history", who="desk")
    call("desk activity", "GET", "/logs", who="desk")
    call("no permission", "GET", "/logs", who="nobody")
    call("export no permission", "GET", "/logs/export", who="nobody")
    call("export desk logins", "GET", "/logs/export?view=login-history", who="desk")
    for label, query in (("export", ""), ("export changes", "?view=data-changes"),
                         ("export bad", "?view=x")):
        response = client.get("/api/v1/audit/logs/export" + query,
                              headers=scenario.headers(clinic, "director"))
        if response.status_code == 200:
            content = response.text
            for row, name in names.items():
                content = content.replace(row, name)
            # Timestamps differ between runs.
            lines = [line.split('","') for line in content.split("\n")]
            content = [[c for i, c in enumerate(line) if i != 1] for line in lines]
            content = [[re.sub(r"-[0-9a-f]{8}@example", "-<tag>@example", c) for c in line]
                       for line in content]
            found = [response.headers["content-type"], response.headers["content-disposition"],
                     content]
        else:
            found = response.json()
        call.log.append((label, response.status_code, found))
    return [(step, status, _volatile(body)) for step, status, body in call.log]


def _volatile(value):
    """Timestamps differ between runs, as do the generated actor ids."""
    if isinstance(value, dict):
        return {k: "<id>" if k == "userId" else "<time>" if k == "timestamp" else _volatile(v)
                for k, v in value.items()}
    return [_volatile(v) for v in value] if isinstance(value, list) else value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_audit(results):
    for step in ("all", "logins", "changes", "search", "export"):
        assert results[step][0] == 200, (step, results[step])
    assert results["all"][1]["data"]["rows"]
    assert results["desk logins"][0] == 403 and results["no permission"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
