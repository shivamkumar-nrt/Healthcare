"""The pharmacy's own roles and staff, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences, director_clinic
from tests.platform_admin import rows, scrub, seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PLAN = ("pharmacy.dispensing.issue",)
ACTIONS = ("read", "create", "update", "delete")
NOTHING = "01890000-0000-7000-8000-000000000000"
BASE = "/api/v1/pharmacy/admin"
STAFF = [f"tenant:pharmacy.staff:{a}" for a in ACTIONS]
ROLES = [f"tenant:pharmacy.roles:{a}" for a in ACTIONS]
SALES = "tenant:pharmacy.sales:read"
STOCK = "tenant:pharmacy.stock:read"
ADMIN_SLUG = "tenant:pharmacy.admin:manage"
EMR = "tenant:patient:read"


def one(engine, sql, **params):
    with engine.begin() as c:
        return scenario._one(c, sql, **params)


def run_sql(engine, sql, **params):
    with engine.begin() as c:
        c.execute(text(sql), params)


def grant(engine, role, *slugs):
    for slug in slugs:
        _, resource, action = slug.split(":")
        run_sql(engine, 'INSERT INTO permissions (slug, permission, "user", feature)'
                        " SELECT :s, :a, 'tenant', :f WHERE NOT EXISTS"
                        " (SELECT 1 FROM permissions WHERE slug = :s)",
                s=slug, a=action, f=resource)
        run_sql(engine, 'INSERT INTO role_permissions ("roleId", "permissionId")'
                        " SELECT :r, id FROM permissions WHERE slug = :s", r=role, s=slug)


def role(engine, tenant, name, slugs=(), scope="pharmacy", primary=0):
    made = one(engine, 'INSERT INTO roles (name, "tenantId", scope, "isPrimary", description)'
                       " VALUES (:n, :t, :s, :p, :d)",
               n=name, t=tenant, s=scope, p=primary, d=f"The {name} role")
    grant(engine, made, *slugs)
    return made


def member(engine, clinic, tag, name, role_id, *branches):
    user = one(engine, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                       " VALUES (:e, 'unused', 'TENANT', :t, :r)",
               e=f"{name}-{tag}@example.test", t=clinic["tenant"], r=role_id)
    run_sql(engine, 'INSERT INTO user_profiles ("userId", "firstName", "lastName", "branchId")'
                    " VALUES (:u, :n, 'Person', :b)",
            u=user, n=name.title(), b=branches[0] if branches else None)
    for index, branch in enumerate(branches):
        run_sql(engine, 'INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
                        ' "isPrimary") VALUES (:t, :u, :b, :p)',
                t=clinic["tenant"], u=user, b=branch, p=index == 0)
    clinic["users"][name] = user
    return user


def pharmacy(engine, tenant, branch, code):
    return one(engine, 'INSERT INTO pharmacy_locations ("tenantId", name, code, "branchId", "stockMode")'
                       " VALUES (:t, :n, :n, :b, 'independent')", t=tenant, n=code, b=branch)


def stable(value):
    """NestJS joins a role's permissions unordered; branch codes are this run's own."""
    if isinstance(value, dict):
        found = {k: stable(v) for k, v in value.items()}
        if isinstance(found.get("permissions"), list):
            found["permissions"] = sorted(found["permissions"], key=json.dumps)
        if "isPrimary" in found and "code" in found:
            found["code"] = "<code>"
        return found
    return [stable(v) for v in value] if isinstance(value, list) else value


def run(client, engine):
    clinic = director_clinic(engine, "pharmacy.staff", ACTIONS, PLAN)
    other = director_clinic(engine, "pharmacy.staff", ACTIONS, PLAN)
    unplanned = director_clinic(engine, "pharmacy.staff", ACTIONS)
    platform = seed_admin(engine, {"user": ("read",), "role": ("read",)})
    tag = uuid.uuid4().hex[:8]
    t = clinic["tenant"]
    with engine.connect() as c:
        director_role = str(c.execute(text('SELECT "roleId" FROM users WHERE id = :i'),
                                      {"i": clinic["users"]["director"]}).scalar_one())
    grant(engine, director_role, *ROLES, ADMIN_SLUG, SALES)
    main = clinic["branch"]
    second = one(engine, 'INSERT INTO branches ("tenantId", name, code) VALUES (:t, :n, :c)',
                 t=t, n="Second", c=f"s-{tag}")
    emr_role = role(engine, t, "Doctors", (EMR, "tenant:staff:read"), scope="emr")
    admin_role = role(engine, t, "Pharmacy Admin", (*STAFF, *ROLES, ADMIN_SLUG), primary=1)
    lead_role = role(engine, t, "Counter Lead", (*STAFF, *ROLES, SALES))
    cashier_role = role(engine, t, "Cashier", (SALES,))
    spare_role = role(engine, t, "Spare", (STOCK,))
    foreign_role = role(engine, other["tenant"], "Cashier", (SALES,))
    doctor = member(engine, clinic, tag, "doctor", emr_role, main)
    boss = member(engine, clinic, tag, "boss", admin_role, main)
    lead = member(engine, clinic, tag, "lead", lead_role, main)
    cashier = member(engine, clinic, tag, "cashier", cashier_role, main)
    loose = member(engine, clinic, tag, "loose", cashier_role)
    stranger = member(engine, other, tag, "stranger", foreign_role, other["branch"])
    first_counter = pharmacy(engine, t, main, "Ground")
    second_counter = pharmacy(engine, t, second, "Annexe")
    foreign_counter = pharmacy(engine, other["tenant"], other["branch"], "Away")
    for user in (cashier, cashier, doctor):
        run_sql(engine, 'INSERT INTO user_sessions ("userId", "tenantId", "userType", "expiresAt",'
                        ' "lastSeenAt", "ipAddress", "userAgent") VALUES (:u, :t, \'TENANT\','
                        " now() + interval '1 hour', now(), '10.0.0.1', 'curl/8')", u=user, t=t)

    names = {tag: "<tag>", clinic["slug"]: "<slug>"}
    log = []

    def call(step, method, path, who="director", headers=None, **kwargs):
        if headers is None:
            headers = scenario.headers(clinic, who)
        headers = {**headers, "x-forwarded-for": f"{tag}-{step}"}
        response = client.request(method, BASE + path, headers=headers, **kwargs)
        body = response.json()
        assert step not in [s for s, *_ in log], step
        log.append((step, response.status_code, stable(scrub(body, names))))
        return body.get("data")

    # roles
    call("permissions", "GET", "/roles/permissions")
    call("permissions lead", "GET", "/roles/permissions", who="lead")
    call("roles", "GET", "/roles")
    call("roles query", "GET", "/roles?search=ca&sortBy=name:ASC&limit=2&filter.isPrimary=$eq:0")
    call("role", "GET", f"/roles/{cashier_role}")
    for label, target in (("emr", emr_role), ("missing", NOTHING), ("foreign", foreign_role),
                          ("bad", "abc"), ("loose", "11111111-1111-1111-1111-111111111111")):
        call(f"role {label}", "GET", f"/roles/{target}")
    call("role create empty", "POST", "/roles", json={})
    call("role create types", "POST", "/roles",
         json={"name": 1, "description": 2, "permissionSlugs": [1], "scope": "emr"})
    call("role create emr perm", "POST", "/roles",
         json={"name": "Mixed", "permissionSlugs": [SALES, EMR]})
    call("role create not held", "POST", "/roles", who="lead",
         json={"name": "Stocker", "permissionSlugs": [STOCK]})
    call("role create unknown", "POST", "/roles",
         json={"name": "Ghost", "permissionSlugs": ["tenant:pharmacy.nothing:read"]})
    made = call("role create", "POST", "/roles", who="lead",
                json={"name": "Night Till", "description": "nights", "permissionSlugs": [SALES]})
    made = made["id"]
    call("role create duplicate", "POST", "/roles",
         json={"name": "night till", "permissionSlugs": [SALES]})
    call("role update bad id and body", "PUT", "/roles/abc", json={"name": 1})
    call("role update bad body", "PUT", f"/roles/{made}", json={"name": "x"})
    call("role update bad id", "PUT", "/roles/abc", json={"name": "Okay"})
    call("role update", "PUT", f"/roles/{made}",
         json={"name": "Late Till", "permissionSlugs": [SALES, ADMIN_SLUG]})
    call("role update emr", "PUT", f"/roles/{emr_role}", json={"name": "Taken Over"})
    call("role update pharmacy admin", "PUT", f"/roles/{admin_role}", json={"name": "Boss"})
    call("role delete emr", "DELETE", f"/roles/{emr_role}")
    call("role delete admin", "DELETE", f"/roles/{admin_role}")
    call("role delete in use", "DELETE", f"/roles/{cashier_role}")
    call("role delete bad", "DELETE", "/roles/abc")
    call("role delete", "DELETE", f"/roles/{spare_role}")
    call("role delete again", "DELETE", f"/roles/{spare_role}")

    # staff lookups and reads
    for who in ("director", "lead", "boss"):
        call(f"meta roles {who}", "GET", "/users/meta/roles", who=who)
    call("meta departments", "GET", "/users/meta/departments")
    call("meta branches", "GET", "/users/meta/branches", who="lead")
    call("users", "GET", "/users?sortBy=email:ASC")
    call("users lead", "GET", "/users?sortBy=email:ASC", who="lead")
    call("users query", "GET", "/users?search=cash&limit=1&filter.isActive=$eq:true")
    call("user", "GET", f"/users/{cashier}")
    for label, target in (("doctor", doctor), ("director", clinic["users"]["director"]),
                          ("foreign", stranger), ("missing", NOTHING), ("bad", "1")):
        call(f"user {label}", "GET", f"/users/{target}")

    # create
    new = {"fullName": "New Till", "email": f"new-{tag}@example.test", "password": "Passw0rd!x",
           "roleId": cashier_role, "branchIds": [main]}
    call("create empty", "POST", "/users", json={})
    call("create emr role", "POST", "/users", json={**new, "roleId": emr_role})
    call("create admin by lead", "POST", "/users", who="lead", json={**new, "roleId": admin_role})
    call("create no branch", "POST", "/users", json={**new, "branchIds": []})
    created = call("create", "POST", "/users", who="lead", json=new)["id"]
    call("create duplicate", "POST", "/users", json=new)
    call("create co-admin", "POST", "/users", who="boss",
         json={**new, "email": f"co-{tag}@example.test", "roleId": admin_role})

    # update and status
    call("update bad id and body", "PUT", "/users/abc", json={"fullName": 1})
    call("update bad body", "PUT", f"/users/{created}", json={"fullName": 1, "zz": 1})
    call("update bad id", "PUT", "/users/abc", json={"bio": "x"})
    call("update", "PUT", f"/users/{created}", who="lead",
         json={"designation": "Cashier", "fullName": "Newer Till"})
    call("update emr role", "PUT", f"/users/{created}", json={"roleId": emr_role})
    call("update role by lead", "PUT", f"/users/{created}", who="lead", json={"roleId": made})
    call("update doctor", "PUT", f"/users/{doctor}", json={"bio": "x"})
    call("update admin by lead", "PUT", f"/users/{boss}", who="lead", json={"bio": "x"})
    call("status bad id and body", "PATCH", "/users/abc/status", json={"isActive": "no"})
    call("status empty", "PATCH", f"/users/{created}/status", json={})
    call("status off", "PATCH", f"/users/{created}/status", who="lead", json={"isActive": False})
    call("status on", "PATCH", f"/users/{created}/status", json={"isActive": True})
    call("status self", "PATCH", f"/users/{lead}/status", who="lead", json={"isActive": False})
    call("status doctor", "PATCH", f"/users/{doctor}/status", json={"isActive": False})
    call("status admin by lead", "PATCH", f"/users/{boss}/status", who="lead",
         json={"isActive": False})

    # postings
    place = "/users/{}/locations".format
    call("postings none", "GET", place(cashier))
    call("postings bad id", "GET", place("1"))
    call("postings doctor", "GET", place(doctor))
    for label, body in {
        "empty": {}, "string": {"pharmacyIds": "x"}, "items": {"pharmacyIds": [1, "x"]},
        "loose": {"pharmacyIds": ["11111111-1111-1111-1111-111111111111"]},
        "many": {"pharmacyIds": [NOTHING] * 201}, "extra": {"pharmacyIds": [], "z": 1},
    }.items():
        call(f"post {label}", "PUT", place(cashier), json=body)
    call("post bad id and body", "PUT", place("1"), json={"pharmacyIds": "x"})
    call("post bad id", "PUT", place("1"), json={"pharmacyIds": []})
    call("post unknown", "PUT", place(cashier), json={"pharmacyIds": [NOTHING]})
    call("post foreign counter", "PUT", place(cashier), json={"pharmacyIds": [foreign_counter]})
    call("post twice in two cases", "PUT", place(cashier),
         json={"pharmacyIds": [first_counter, first_counter.upper()]})
    call("post outside branch", "PUT", place(cashier), json={"pharmacyIds": [second_counter]})
    call("post no branches", "PUT", place(loose), json={"pharmacyIds": [second_counter]})
    call("post", "PUT", place(cashier), who="lead",
         json={"pharmacyIds": [first_counter, first_counter]})
    call("postings", "GET", place(cashier))
    call("post replace", "PUT", place(cashier), json={"pharmacyIds": [first_counter]})
    call("post doctor", "PUT", place(doctor), json={"pharmacyIds": []})
    call("post admin by lead", "PUT", place(boss), who="lead", json={"pharmacyIds": []})
    call("post stranger", "PUT", place(stranger), json={"pharmacyIds": []})
    log.append(("postings stored", 0, rows(
        engine, names, 'SELECT "userId" = :c, "pharmacyId" = :p, "deletedAt" IS NULL FROM'
                       ' pharmacy_user_locations WHERE "tenantId" = :t',
        t=t, c=cashier, p=first_counter)))
    call("post clear", "PUT", place(cashier), json={"pharmacyIds": []})

    # sessions
    seats = f"/users/{cashier}/sessions"
    listed = call("sessions", "GET", seats)
    call("sessions paged", "GET", f"{seats}?limit=1&page=2&sortBy=createdAt:ASC")
    call("sessions bad id", "GET", "/users/1/sessions")
    call("sessions doctor", "GET", f"/users/{doctor}/sessions")
    call("sessions admin by lead", "GET", f"/users/{boss}/sessions", who="lead")
    call("session bad ids", "DELETE", "/users/1/sessions/2")
    call("session doctor", "DELETE", f"/users/{doctor}/sessions/{NOTHING}")
    call("session missing", "DELETE", f"{seats}/{NOTHING}")
    call("session end", "DELETE", f"{seats}/{listed[0]['id']}", who="lead")
    call("sessions end bad id", "DELETE", "/users/1/sessions")
    call("sessions end doctor", "DELETE", f"/users/{doctor}/sessions")
    call("sessions end", "DELETE", seats)
    call("sessions after", "GET", seats)

    # delete
    call("delete bad", "DELETE", "/users/1")
    call("delete doctor", "DELETE", f"/users/{doctor}")
    call("delete admin by lead", "DELETE", f"/users/{boss}", who="lead")
    call("delete self", "DELETE", f"/users/{lead}", who="lead")
    call("delete", "DELETE", f"/users/{created}", who="lead")
    call("delete again", "DELETE", f"/users/{created}")

    # refusals
    paths = [("GET", "/roles/permissions"), ("GET", "/roles"), ("GET", f"/roles/{NOTHING}"),
             ("POST", "/roles"), ("PUT", f"/roles/{NOTHING}"), ("DELETE", f"/roles/{NOTHING}"),
             ("GET", "/users/meta/roles"), ("GET", "/users/meta/departments"),
             ("GET", "/users/meta/branches"), ("GET", "/users"), ("GET", f"/users/{NOTHING}"),
             ("GET", place(NOTHING)), ("PUT", place(NOTHING)),
             ("GET", f"/users/{NOTHING}/sessions"), ("DELETE", f"/users/{NOTHING}/sessions"),
             ("DELETE", f"/users/{NOTHING}/sessions/{NOTHING}"), ("POST", "/users"),
             ("PUT", f"/users/{NOTHING}"), ("PATCH", f"/users/{NOTHING}/status"),
             ("DELETE", f"/users/{NOTHING}")]
    for method, path in paths:
        call(f"hospital staff {method} {path}", method, path, who="doctor")
        call(f"no plan {method} {path}", method, path,
             headers=scenario.headers(unplanned, "director"))
    call("wrong subdomain", "GET", "/users",
         headers={**scenario.headers(clinic, "director"), "x-tenant-subdomain": other["slug"]})
    call("anonymous", "GET", "/users", headers={})
    for label, path in (("users", "/users"), ("roles", "/roles")):
        call(f"platform admin {label}", "GET", path,
             headers=scenario.headers(platform, "director", type="ADMIN"))

    log.append(("journal", 0, json.loads(json.dumps(rows(
        engine, names,
        'SELECT action::text, "entityType", "actorNamespace"::text, "oldData", "newData"'
        ' FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", id', t=t)))))
    log.append(("users stored", 0, rows(
        engine, names,
        'SELECT u.email, u."isActive", u."deletedAt" IS NOT NULL, r.name, p."firstName",'
        ' p.designation FROM users u JOIN roles r ON r.id = u."roleId" JOIN user_profiles p'
        ' ON p."userId" = u.id WHERE u."tenantId" = :t ORDER BY u.email', t=t)))
    log.append(("roles stored", 0, rows(
        engine, names,
        'SELECT name, scope::text, description, "deletedAt" IS NOT NULL FROM roles'
        ' WHERE "tenantId" = :t ORDER BY name', t=t)))
    log.append(("sessions stored", 0, rows(
        engine, names,
        'SELECT "userId" = :c, "revokeReason" FROM user_sessions WHERE "tenantId" = :t'
        " ORDER BY 1, 2", t=t, c=cashier)))
    return log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_pharmacy_admin(results):
    for step in ("permissions", "roles", "role", "role update", "role delete", "meta roles lead",
                 "meta departments", "meta branches", "users", "user", "update", "status off",
                 "postings", "post", "post no branches", "sessions", "session end",
                 "sessions end", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["role create"][0] == 201 and results["create"][0] == 201
    assert results["role emr"][0] == 404 and results["user doctor"][0] == 404
    assert results["hospital staff GET /users"][0] == 403
    assert results["no plan GET /users"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
