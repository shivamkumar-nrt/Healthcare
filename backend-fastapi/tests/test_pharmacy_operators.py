"""Pharmacy operators and the pharmacy setting, alone and against NestJS.
Setup: see test_tax_rates.py.

argon2-cffi is not installed here, so the hash is stubbed on our side; the hash of a
new operator's password is therefore not covered."""

import uuid

import pytest

from app.modules.pharmacy_operators.service import pharmacy_operators_service as service
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("pharmacy.dispensing.issue",)
MANAGE = "tenant:pharmacy.operators:manage"


def run(client, engine):
    clinic = director_clinic(engine, "branches", ("read",), PLAN)
    t, branch = clinic["tenant"], clinic["branch"]
    second = one(engine, 'INSERT INTO branches ("tenantId", name, code, "isActive", city, zip,'
                         " street, state) VALUES (:t, 'Annex', :c, true, 'Pune', '411001',"
                         " '1 Road', 'MH')", t=t, c=uuid.uuid4().hex[:8])
    member(engine, clinic, "boss", "Director", branch, (MANAGE,))
    manager = member(engine, clinic, "manager", "Branch Admin", second, (MANAGE,))
    run_sql(engine, 'INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
                    ' "isPrimary") VALUES (:t, :u, :b, true)', t=t, u=manager, b=second)
    run_sql(engine, 'INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName",'
                    ' category, manufacturer, mrp, "purchasePrice", "sellingPrice", "stockQty")'
                    " VALUES (:t, 'MED-1', 'Para', 'P', 'Tab', 'Acme', 10, 5, 9, 40)", t=t)
    email = f"op-{uuid.uuid4().hex[:8]}@example.com"

    call = Rec(client, "/api/v1/pharmacy-operators", clinic,
               names={t: "<tenant>", second: "<annex>", email: "<email>"})
    setting = Rec(client, "/api/v1/pharmacy-management", clinic, names=call.names)
    setting.log = call.log
    base = {"name": " Med Partners ", "hostBranchId": second, "adminName": " Ravi Kumar Das ",
            "adminEmail": email.upper(), "adminPassword": "s3cret-pass",
            "adminPhone": "98765 43210", "gstin": "27ABCDE1234F1Z5", "drugLicense20": " DL1 "}
    call("empty list", "GET", who="boss")
    setting("setting start", "GET", who="boss")
    for label, body in {
        "empty": {},
        "types": {"name": "a", "hostBranchId": "x", "gstin": "27abc", "drugLicense20": 1,
                  "drugLicense21": "d" * 121, "adminName": 5, "adminEmail": "no",
                  "adminPhone": "12", "adminPassword": "short", "copyMedicineCatalogue": "yes",
                  "extra": 1},
        "foreign branch": {**base, "hostBranchId": str(uuid.uuid4())},
    }.items():
        call(f"create {label}", "POST", json=body, who="boss")
    call("create other branch", "POST", json={**base, "hostBranchId": branch}, who="manager")
    operator = call("create", "POST", json={**base, "copyMedicineCatalogue": True},
                    who="boss")["data"]["id"]
    call("create duplicate", "POST", json=base, who="boss")
    call("list", "GET", who="boss")
    call("get", "GET", f"/{operator}", who="boss")
    call("get by branch admin", "GET", f"/{operator}", who="manager")
    call("list by branch admin", "GET", who="manager")
    call("get bad id", "GET", "/abc", who="boss")
    call("get missing", "GET", f"/{uuid.uuid4()}", who="boss")

    everywhere = {"global": {"mode": "off"}, "branches": []}
    for label, body in {
        "empty": {}, "null global": {"global": None, "branches": []},
        "types": {"global": {"mode": "x", "operatorId": "y", "z": 1},
                  "branches": [{"branchId": "a", "mode": "b", "operatorId": 1}], "extra": 1},
        "not a list": {"global": "off", "branches": "x"},
        "unknown branch": {**everywhere, "branches": [{"branchId": str(uuid.uuid4())}]},
        "no operator": {"global": {"mode": "external"}, "branches": []},
        "bad operator": {"global": {"mode": "off"}, "branches": [
            {"branchId": second, "mode": "external", "operatorId": str(uuid.uuid4())}]},
        "shared stock": {"global": {"mode": "off"}, "branches": [
            {"branchId": second, "mode": "internal"}, {"branchId": branch, "mode": "internal"}]},
    }.items():
        setting(f"setting {label}", "PUT", json=body, who="boss")
    setting("setting other branch", "PUT", who="manager",
            json={**everywhere, "branches": [{"branchId": branch}]})
    setting("setting save", "PUT", who="boss", json={
        "global": {"mode": "internal"}, "branches": [
            {"branchId": second, "mode": "external", "operatorId": operator},
            {"branchId": branch, "mode": None}]})
    setting("setting by branch admin", "PUT", who="manager", json={
        "global": {"mode": "off"}, "branches": [{"branchId": second, "mode": "off"}]})
    setting("setting read by branch admin", "GET", who="manager")

    run_sql(engine, 'INSERT INTO user_sessions (id, "userId", "tenantId", "userType",'
                    ' "expiresAt") SELECT gen_random_uuid(), id, "tenantId", \'TENANT\','
                    " now() + interval '1 day' FROM users WHERE \"tenantId\" = :o", o=operator)
    call("suspend by branch admin", "POST", f"/{operator}/suspend", who="manager")
    call("reactivate by branch admin", "POST", f"/{operator}/reactivate", who="manager")
    call("reactivate active", "POST", f"/{operator}/reactivate", who="boss")
    call("suspend missing", "POST", f"/{uuid.uuid4()}/suspend", who="boss")
    call("suspend bad id", "POST", "/abc/suspend", who="boss")
    suspended = call("suspend", "POST", f"/{operator}/suspend", who="boss")["data"]
    call("suspend again", "POST", f"/{operator}/suspend", who="boss")
    call("reactivate", "POST", f"/{operator}/reactivate", who="boss")

    for label, method, path in (
        ("list", "GET", ""), ("get", "GET", f"/{operator}"), ("create", "POST", ""),
        ("suspend", "POST", f"/{operator}/suspend"),
        ("reactivate", "POST", f"/{operator}/reactivate"),
    ):
        call(f"no permission {label}", method, path, json={}, who="nobody")
    setting("no permission setting", "GET", who="nobody")
    setting("no permission save", "PUT", json=everywhere, who="nobody")

    other = director_clinic(engine, "branches", ("read",), PLAN)
    member(engine, other, "boss", "Director", other["branch"], (MANAGE,))
    stranger = Rec(client, "/api/v1/pharmacy-operators", other, names=call.names)
    stranger("foreign get", "GET", f"/{operator}", who="boss")
    stranger("foreign suspend", "POST", f"/{operator}/suspend", who="boss")
    stranger("foreign branch", "POST", json={**base, "adminEmail": "x@example.com"}, who="boss")
    call.log += stranger.log

    for step, sql in {
        "operator": 'SELECT b.name, b.phone, b."isPrimary", g."stateCode", g."drugLicense20",'
                    ' s."razorpayEnabled", p.industry, p.country FROM tenants t'
                    ' JOIN branches b ON b."tenantId" = t.id JOIN pharmacy_gst_profiles g'
                    ' ON g."tenantId" = t.id JOIN payment_gateway_settings s'
                    ' ON s."tenantId" = t.id JOIN tenant_profiles p ON p."tenantId" = t.id'
                    " WHERE t.id = :o",
        "admin": 'SELECT u."mustChangePassword", p."firstName", p."lastName", p."jobRole",'
                 ' r.name, r.scope, r."isPrimary", (SELECT count(*) FROM role_permissions'
                 ' WHERE "roleId" = r.id), (SELECT count(*) FROM user_branch_assignments'
                 ' WHERE "userId" = u.id) FROM users u JOIN user_profiles p ON p."userId" = u.id'
                 ' JOIN roles r ON r.id = u."roleId" WHERE u."tenantId" = :o',
        "medicines": 'SELECT code, name, mrp, "stockQty" FROM pharmacy_medicines'
                     ' WHERE "tenantId" = :o',
        "sessions": 'SELECT "revokeReason" FROM user_sessions WHERE "tenantId" = :o',
    }.items():
        call.rows(engine, step, sql, o=operator)
    call.rows(engine, "journal",
              'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", "entityType", action', t=t)
    assert suspended["exportClosesAt"] > suspended["suspendedAt"]
    return [(step, status, _volatile(body)) for step, status, body in call.log]


def _volatile(value):
    """Suspension times differ between runs; the operator's slug is not returned."""
    if isinstance(value, dict):
        return {k: "<at>" if k in ("suspendedAt", "exportClosesAt") and v else _volatile(v)
                for k, v in value.items()}
    return [_volatile(v) for v in value] if isinstance(value, list) else value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    patch = pytest.MonkeyPatch()
    patch.setattr(service, "hash_password", lambda password: "stubbed")
    yield both(app, run)
    patch.undo()


def test_pharmacy_operators(results):
    for step in ("list", "get", "setting start", "setting by branch admin"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("create", "suspend", "reactivate"):
        assert results[step][0] == 201, (step, results[step])
    assert results["setting save"][0] == 200, results["setting save"]
    assert results["no permission list"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
