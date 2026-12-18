"""One request script, run against any server that speaks the tax-rates API."""

import json
import uuid
from datetime import datetime, timedelta

import jwt
from sqlalchemy import text

SECRET = "local-diff-test-secret"
BASE = "/api/v1/settings/tax-rates"


def _one(conn, sql, **params):
    return str(conn.execute(text(sql + " RETURNING id"), params).scalar_one())


def seed(engine, tenant_status="active", expired=False, features=("administration.settings",)):
    """A throwaway clinic with one user per kind of access."""
    tag = uuid.uuid4().hex[:10]
    now = datetime.now()
    with engine.begin() as c:
        tenant = _one(c, "INSERT INTO tenants (name, type, slug, status) VALUES (:n, 'hospital', :s, :st)",
                      n=f"Clinic {tag}", s=f"clinic-{tag}", st=tenant_status)
        plan = _one(c, "INSERT INTO plans (name) VALUES (:n)", n=f"plan-{tag}")
        _one(c, 'INSERT INTO subscriptions ("subscriptionId", "tenantId", "planId", "durationMonths",'
                ' "startDate", "endDate", "nextBillingDate", status, "entitlementSnapshot")'
                " VALUES (:sid, :t, :p, 12, :start, :end, :end, :status, CAST(:snap AS jsonb))",
             sid=f"SUB-{tag}", t=tenant, p=plan, start=now - timedelta(days=30),
             end=now + timedelta(days=30), status="expired" if expired else "active",
             snap=json.dumps({"featureSlugs": list(features)}))
        users = {}
        for kind, grants in (("editor", ("read", "update")), ("reader", ("read",)), ("nobody", ())):
            role = _one(c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)', n=kind, t=tenant)
            for action in grants:
                slug = f"tenant:settings.general:{action}"
                permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
                if not permission:
                    permission = _one(c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                                         " VALUES (:s, :a, 'tenant', 'settings.general')", s=slug, a=action)
                c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                          {"r": role, "p": str(permission)})
            users[kind] = _one(c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                                  " VALUES (:e, 'unused', 'TENANT', :t, :r)",
                               e=f"{kind}-{tag}@example.test", t=tenant, r=role)
    return {"tenant": tenant, "slug": f"clinic-{tag}", "users": users}


def headers(clinic, kind="editor", subdomain=None, **claims):
    payload = {"sub": clinic["users"][kind], "tenantId": clinic["tenant"], "type": "TENANT",
               "email": "x@example.test", "exp": datetime.now().timestamp() + 600, **claims}
    return {"Authorization": f"Bearer {jwt.encode(payload, SECRET, algorithm='HS256')}",
            "x-tenant-subdomain": subdomain or clinic["slug"]}


def _use_rate(engine, clinic, rate_id):
    with engine.begin() as c:
        c.execute(text('INSERT INTO consultation_services ("tenantId", code, name, "taxRateId")'
                       " VALUES (:t, 'C1', 'Consultation', :r)"), {"t": clinic["tenant"], "r": rate_id})


def _master(engine, clinic):
    with engine.connect() as c:
        row = c.execute(text('SELECT "gstPercent", "taxTreatment"::text FROM consultation_services'
                             ' WHERE "tenantId" = :t'), {"t": clinic["tenant"]}).one()
    return [str(row[0]), row[1]]


def run(client, engine):
    """Returns [(step, status, body)] with generated ids replaced, so runs compare."""
    clinic, other = seed(engine), seed(engine)
    expired = seed(engine, expired=True)
    unplanned = seed(engine, features=())
    closed = seed(engine, tenant_status="suspended")
    ids, log = {}, []

    def call(step, method, path="", who=None, **kwargs):
        response = client.request(method, BASE + path, headers=headers(clinic) if who is None else who, **kwargs)
        body = response.json()
        data = body.get("data")
        for item in data if isinstance(data, list) else [data]:
            if isinstance(item, dict) and "id" in item:
                ids.setdefault(item["name"], item["id"])
                item["id"] = "<id>"
        log.append((step, response.status_code, body))

    call("list seeds defaults", "GET")
    call("create", "POST", json={"name": "  GST 28% ", "ratePercent": "28", "description": "  luxury "})
    call("create exempt ignores rate", "POST", json={"name": "Nil", "ratePercent": 7, "isExempt": True})
    call("duplicate name", "POST", json={"name": "gst 28%", "ratePercent": 1})
    for label, body in {
        "empty": {}, "types": {"name": 5, "ratePercent": "abc", "isExempt": "yes", "description": 1},
        "range": {"name": "x" * 81, "ratePercent": 101}, "negative": {"name": "n", "ratePercent": -1},
        "decimals": {"name": "d", "ratePercent": 1.234}, "unknown": {"name": "u", "ratePercent": 1, "tenantId": "z"},
        "null rate": {"name": "nr", "ratePercent": None}, "blank name": {"name": "", "ratePercent": 1},
        "long description": {"name": "ld", "ratePercent": 1, "description": "d" * 256},
    }.items():
        call(f"validation {label}", "POST", json=body)

    rate = ids["GST 18%"]
    _use_rate(engine, clinic, rate)
    call("rate change", "PATCH", f"/{rate}", json={"ratePercent": 17.5})
    log.append(("master follows", 0, _master(engine, clinic)))
    call("make exempt", "PATCH", f"/{rate}", json={"isExempt": True})
    log.append(("master exempt", 0, _master(engine, clinic)))
    call("rename to taken", "PATCH", f"/{rate}", json={"name": "GST 5%"})
    call("empty patch", "PATCH", f"/{rate}", json={})
    call("patch bad range", "PATCH", f"/{rate}", json={"ratePercent": 200})
    call("null rate patch", "PATCH", f"/{ids['GST 5%']}", json={"ratePercent": None})
    call("null name patch", "PATCH", f"/{ids['GST 5%']}", json={"name": None})
    call("delete in use", "DELETE", f"/{rate}")
    call("delete", "DELETE", f"/{ids['GST 12%']}")
    call("delete again", "DELETE", f"/{ids['GST 12%']}")
    call("bad uuid", "DELETE", "/123")
    call("other clinic cannot touch", "PATCH", f"/{rate}", who=headers(other), json={"name": "stolen"})
    call("list after", "GET")

    call("no token", "GET", who={"x-tenant-subdomain": clinic["slug"]})
    call("bad signature", "GET", who={"Authorization": "Bearer a.b.c"})
    call("expired token", "GET", who=headers(clinic, exp=1))
    call("challenge token", "GET", who=headers(clinic, purpose="2fa"))
    call("unknown type", "GET", who=headers(clinic, type="ROOT"))
    call("dead session", "GET", who=headers(clinic, jti=str(uuid.uuid4())))
    call("wrong subdomain", "GET", who=headers(clinic, subdomain=other["slug"]))
    call("closed clinic", "GET", who=headers(closed))
    call("no permission", "GET", who=headers(clinic, "nobody"))
    call("reader cannot write", "POST", who=headers(clinic, "reader"), json={"name": "r", "ratePercent": 1})
    call("feature not in plan", "GET", who=headers(unplanned))
    call("expired plan reads", "GET", who=headers(expired))
    call("expired plan cannot write", "POST", who=headers(expired), json={"name": "e", "ratePercent": 1})
    with engine.connect() as c:
        audit = c.execute(text('SELECT action::text, "entityType", "newData" FROM activity_logs'
                               ' WHERE "tenantId" = :t'), {"t": expired["tenant"]}).all()
    log.append(("audit row", 0, [list(row) for row in audit]))
    return log
