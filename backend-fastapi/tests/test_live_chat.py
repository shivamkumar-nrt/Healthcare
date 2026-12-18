"""Live chat, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import json
import os
import uuid
from datetime import datetime

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences, director_clinic
from tests.platform_admin import rows, scrub, seed_admin
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG live chat").decode()
NOTHING = "01890000-0000-7000-8000-000000000000"
STAFF = "/api/v1/live-chat"
ADMIN = "/api/v1/live-chat/admin"
PORTAL = "/api/v1/patient-portal/live-chat"


def patient_headers(patient):
    token = jwt.encode({"sub": patient, "type": "PATIENT", "email": "p@example.test",
                        "exp": datetime.now().timestamp() + 600}, scenario.SECRET, "HS256")
    return {"Authorization": f"Bearer {token}"}


def seed(engine):
    clinic = director_clinic(engine, "live_chat", ("read", "update"))
    other = director_clinic(engine, "live_chat", ("read", "update"))
    platform = seed_admin(engine, {"live_chat": ("read", "update"), "notification": ("read",)})
    tag = uuid.uuid4().hex[:8]
    t = clinic["tenant"]
    names = {clinic["slug"]: "<slug>", other["slug"]: "<slug2>"}
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, **p)
        role = str(c.exec_driver_sql(
            f"SELECT \"roleId\" FROM users WHERE id = '{clinic['users']['director']}'").scalar())

        def staff(key, email, first=None, last=None, active=True, tenant=t, avatar=None,
                  job=None, department=None):
            user = add('INSERT INTO users (email, password, "userType", "tenantId", "roleId",'
                       ' "isActive") VALUES (:e, \'unused\', \'TENANT\', :t, :r, :a)',
                       e=f"{email}-{tag}@example.test", t=tenant, r=role if tenant == t else None,
                       a=active)
            names[f"{email}-{tag}@example.test"] = f"<{key}@>"
            names[user] = f"<{key}>"
            if first:
                add('INSERT INTO user_profiles ("userId", "firstName", "lastName", avatar,'
                    ' "jobRole", department) VALUES (:u, :f, :l, :a, :j, :d)',
                    u=user, f=first, l=last, a=avatar, j=job, d=department)
            return user

        ids = {
            "me": clinic["users"]["director"],
            "bob": staff("bob", "bob", "Bob", "Brown", avatar="/public/uploads/bob.png",
                         job="Nurse", department="Ward"),
            "amy": staff("amy", "amy", "amy", "adams"),
            "zed": staff("zed", "zed"),
            "gone": staff("gone", "gone", "Gone", "Person", active=False),
            "far": staff("far", "far", "Far", "Away", tenant=other["tenant"]),
        }
        names[ids["me"]] = "<me>"

        def patient(key, name, tenants, email=None, number=None, avatar=None):
            number = number or f"{key[0]}-{tag}"
            found = add('INSERT INTO patients ("patientNumber", "fullName", email, avatar) VALUES'
                        " (:n, :f, :e, :a)", n=number, f=name,
                        e=email, a=avatar)
            names[found] = f"<{key}>"
            names[number] = f"<{key}-no>"
            for tenant in tenants:
                add('INSERT INTO patient_tenant_links ("tenantId", "patientId") VALUES (:t, :p)',
                    t=tenant, p=found)
            return found

        ids["pat"] = patient("pat", "Pat Ient", [t], avatar="/public/uploads/pat.png")
        ids["sam"] = patient("sam", "Sam Iam", [t])
        ids["lone"] = patient("lone", "Lone Patient", [])
        for found in (clinic, other):
            for row in c.exec_driver_sql(
                    f"SELECT t.name, u.email, u.id::text FROM users u JOIN tenants t ON t.id ="
                    f" u.\"tenantId\" WHERE u.\"tenantId\" = '{found['tenant']}'"):
                label = "2" if found is other else ""
                names.setdefault(row[0], f"<clinic{label}>")
                names.setdefault(row[1], f"<{row[1].split('-')[0]}{label}@>")
                names.setdefault(row[2], f"<{row[1].split('-')[0]}{label}>")
    for kind, user in platform["users"].items():
        names[user] = f"<admin-{kind}>"
    with engine.connect() as c:
        for user, email in c.exec_driver_sql(
                f"SELECT id::text, email FROM users WHERE \"tenantId\" = '{platform['tenant']}'"):
            names[email] = f"<admin-{email.split('-')[0]}@>"
    names.update({clinic["tenant"]: "<t>", other["tenant"]: "<t2>",
                  platform["tenant"]: "<platform>"})
    return clinic, other, platform, ids, names, tag


def run(client, engine):
    clinic, other, platform, ids, names, tag = seed(engine)
    log = []
    mine = {clinic["tenant"], other["tenant"]}
    me = scenario.headers(clinic, "director")
    admin = scenario.headers(platform, "director", type="ADMIN")
    pat = patient_headers(ids["pat"])

    def as_user(user):
        return scenario.headers({**clinic, "users": {"x": ids[user]}}, "x")

    def call(step, method, url, who=me, **kwargs):
        response = client.request(method, url, headers=who, **kwargs)
        body = response.json()
        data = body.get("data")
        kept = body
        if url.startswith(ADMIN) and url.endswith("/conversations") and isinstance(data, list):
            kept = {**body, "data": [d for d in data if d["tenantId"] in mine]}
        kept = clean(kept)
        if step != "list after":  # platform support is "online" if any admin was, ever so briefly
            unsettle(kept.get("data"))
        log.append((step, response.status_code, kept))
        return body

    def unsettle(value):
        if isinstance(value, list):
            for item in value:
                unsettle(item)
        elif isinstance(value, dict):
            if value.get("type") == "platform_support":
                value["isOnline"] = "<admin presence>"
            unsettle(value.get("conversation"))

    def clean(value):
        if isinstance(value, dict):
            if str(value.get("displayName", "")).startswith("Clinic "):
                value = {**value, "initials": "C?"}  # the second letter is the random tag
            return {k: ("<t>" if k in ("createdAt", "lastReadAt", "updatedAt", "lastMessageAt")
                        and v else clean(v)) for k, v in value.items()}
        if isinstance(value, list):
            return [clean(v) for v in value]
        if isinstance(value, str):
            for real, alias in names.items():
                value = value.replace(real, alias)
        return scrub(value, {})

    def conversation(body, alias):
        found = body["data"]["conversation"]["id"]
        names[found] = f"<{alias}>"
        return found

    listed = call("list", "GET", f"{STAFF}/conversations")["data"]
    by_type = {c["type"]: c["id"] for c in listed}
    support, internal = by_type["platform_support"], by_type["tenant_internal"]
    names.update({support: "<support>", internal: "<internal>"})
    call("list again", "GET", f"{STAFF}/conversations")
    call("staff", "GET", f"{STAFF}/staff")
    for label, query in {"short": "?q=b", "none": "", "bob": "?q=%20BOB%20", "role": "?q=nurse",
                         "twice": "?q=amy&q=zed", "nobody": "?q=qqq"}.items():
        call(f"search staff {label}", "GET", f"{STAFF}/staff/search{query}")
    for label, query in {"short": "?q=p", "pat": "?q=ient", "number": f"?q=s-{tag}",
                         "role": "?q=patient"}.items():
        found = client.get(f"{STAFF}/patients/search{query}", headers=me).json()
        found["data"].sort(key=lambda d: d["displayName"])
        log.append((f"search patients {label}", 200, clean(found)))

    call("group empty", "POST", f"{STAFF}/groups", json={})
    call("group types", "POST", f"{STAFF}/groups", json={"name": 1, "memberUserIds": "x", "y": 1})
    call("group no members", "POST", f"{STAFF}/groups", json={"name": "n", "memberUserIds": []})
    call("group bad uuid", "POST", f"{STAFF}/groups",
         json={"name": "n" * 81, "memberUserIds": ["11111111-1111-1111-1111-111111111111"]})
    call("group blank", "POST", f"{STAFF}/groups", json={"name": "  ", "memberUserIds": [ids["bob"]]})
    call("group only me", "POST", f"{STAFF}/groups",
         json={"name": "n", "memberUserIds": [ids["me"]]})
    for label, member in {"inactive": ids["gone"], "foreign": ids["far"]}.items():
        call(f"group {label}", "POST", f"{STAFF}/groups",
             json={"name": "n", "memberUserIds": [member]})
    group = conversation(call("group create", "POST", f"{STAFF}/groups", json={
        "name": "  OPD   Team ", "memberUserIds": [ids["bob"], ids["amy"], ids["bob"]]}), "group")
    call("group rename", "PATCH", f"{STAFF}/groups/{group}", json={"name": "Doctors"})
    call("group members", "PATCH", f"{STAFF}/groups/{group}",
         json={"memberUserIds": [ids["bob"]]})
    call("group nothing", "PATCH", f"{STAFF}/groups/{group}", json={})
    call("group null name", "PATCH", f"{STAFF}/groups/{group}", json={"name": None})
    call("group null members", "PATCH", f"{STAFF}/groups/{group}", json={"memberUserIds": None})
    call("group alone", "PATCH", f"{STAFF}/groups/{group}", json={"memberUserIds": []})
    call("group not creator", "PATCH", f"{STAFF}/groups/{group}", who=as_user("bob"),
         json={"name": "x"})
    call("group outsider", "PATCH", f"{STAFF}/groups/{group}", who=as_user("zed"),
         json={"name": "x"})
    call("group not a group", "PATCH", f"{STAFF}/groups/{support}", json={})
    call("bad id and body", "PATCH", f"{STAFF}/groups/abc", json={"zz": 1})
    call("bad id", "PATCH", f"{STAFF}/groups/abc", json={})

    call("group message", "POST", f"{STAFF}/conversations/{group}/messages",
         json={"body": "  hello group "})
    call("group bob list", "GET", f"{STAFF}/conversations", who=as_user("bob"))
    call("group bob get", "GET", f"{STAFF}/conversations/{group}", who=as_user("bob"))
    call("group bob typing", "PATCH", f"{STAFF}/conversations/{group}/typing", who=as_user("bob"),
         json={"isTyping": True})
    typing = client.get(f"{STAFF}/conversations/{group}/typing", headers=me).json()
    log.append(("group me sees typing", 200, clean(typing)))
    call("group bob stops", "PATCH", f"{STAFF}/conversations/{group}/typing", who=as_user("bob"),
         json={"isTyping": False})
    call("group me no typing", "GET", f"{STAFF}/conversations/{group}/typing")
    call("group bob reads", "PATCH", f"{STAFF}/conversations/{group}/read", who=as_user("bob"))
    call("group bob reads again", "PATCH", f"{STAFF}/conversations/{group}/read",
         who=as_user("bob"))
    call("group bob after read", "GET", f"{STAFF}/conversations", who=as_user("bob"))
    call("group send after read", "POST", f"{STAFF}/conversations/{group}/messages",
         json={"body": "later"})
    call("group bob unread", "GET", f"{STAFF}/conversations", who=as_user("bob"))
    call("group ticks", "GET", f"{STAFF}/conversations/{group}")
    call("group leave", "POST", f"{STAFF}/groups/{group}/leave")
    call("group gone", "GET", f"{STAFF}/conversations/{group}")
    call("group taken over", "GET", f"{STAFF}/conversations/{group}", who=as_user("bob"))
    call("group leave last", "POST", f"{STAFF}/groups/{group}/leave", who=as_user("bob"))
    call("group empty get", "GET", f"{STAFF}/conversations/{group}", who=as_user("bob"))

    call("direct self", "POST", f"{STAFF}/staff/conversations", json={"userId": ids["me"]})
    for label, target in {"foreign": ids["far"], "inactive": ids["gone"], "none": NOTHING,
                          "text": "abc"}.items():
        call(f"direct {label}", "POST", f"{STAFF}/staff/conversations", json={"userId": target})
    call("direct empty", "POST", f"{STAFF}/staff/conversations", json={})
    direct = conversation(call("direct", "POST", f"{STAFF}/staff/conversations",
                               json={"userId": ids["bob"]}), "direct")
    call("direct from bob", "POST", f"{STAFF}/staff/conversations", who=as_user("bob"),
         json={"userId": ids["me"]})
    messages = f"{STAFF}/conversations/{direct}/messages"
    call("send empty", "POST", messages, json={})
    call("send types", "POST", messages, json={"body": 5, "attachment": "x", "z": 1})
    call("send blank", "POST", messages, json={"body": "   "})
    call("send long", "POST", messages, json={"body": "x" * 4001})
    call("send nested", "POST", messages,
         json={"body": "", "attachment": {"type": "doc", "name": 1, "q": 2}})
    call("send list", "POST", messages, json={"body": "", "attachment": []})
    good = {"type": "image", "name": " scan.png ", "size": " 1 KB ", "dataUrl": PNG}
    call("send not data", "POST", messages,
         json={"body": "", "attachment": {**good, "dataUrl": "http://x"}})
    call("send bad data", "POST", messages,
         json={"body": "", "attachment": {**good, "dataUrl": "data:image/png;x"}})
    call("send image", "POST", messages, json={"body": "", "attachment": good})
    call("send null attachment", "POST", messages, json={"body": "hi", "attachment": None})
    call("direct bob list", "GET", f"{STAFF}/conversations", who=as_user("bob"))
    call("direct stranger", "GET", f"{STAFF}/conversations/{direct}", who=as_user("amy"))
    call("direct stranger send", "POST", messages, who=as_user("amy"), json={"body": "x"})
    call("internal send", "POST", f"{STAFF}/conversations/{internal}/messages",
         json={"body": "team"})
    call("support send", "POST", f"{STAFF}/conversations/{support}/messages",
         json={"body": "help"})

    call("patient start empty", "POST", f"{STAFF}/patients/conversations", json={})
    call("patient start foreign", "POST", f"{STAFF}/patients/conversations",
         json={"patientId": ids["lone"]})
    clinic_chat = conversation(call(
        "patient start", "POST", f"{STAFF}/patients/conversations",
        json={"patientId": ids["pat"]}), "clinic-chat")
    call("staff to patient", "POST", f"{STAFF}/conversations/{clinic_chat}/messages",
         json={"body": "Your report is ready"})
    call("staff to patient again", "POST", f"{STAFF}/conversations/{clinic_chat}/messages",
         json={"body": "Again"})

    call("portal list", "GET", f"{PORTAL}/conversations", who=pat)
    call("portal contacts", "GET", f"{PORTAL}/contacts", who=pat)
    call("portal contacts lone", "GET", f"{PORTAL}/contacts", who=patient_headers(ids["lone"]))
    call("portal list lone", "GET", f"{PORTAL}/conversations", who=patient_headers(ids["lone"]))
    call("portal get", "GET", f"{PORTAL}/conversations/{clinic_chat}", who=pat)
    call("portal read", "PATCH", f"{PORTAL}/conversations/{clinic_chat}/read", who=pat)
    call("portal reply", "POST", f"{PORTAL}/conversations/{clinic_chat}/messages", who=pat,
         json={"body": "Thanks"})
    call("staff sees reply", "GET", f"{STAFF}/conversations/{clinic_chat}")
    call("portal typing", "PATCH", f"{PORTAL}/conversations/{clinic_chat}/typing", who=pat,
         json={"isTyping": True})
    typing = client.get(f"{STAFF}/conversations/{clinic_chat}/typing", headers=me).json()
    log.append(("staff sees patient typing", 200, clean(typing)))
    call("portal typing get", "GET", f"{PORTAL}/conversations/{clinic_chat}/typing", who=pat)
    call("portal typing bad", "PATCH", f"{PORTAL}/conversations/{clinic_chat}/typing", who=pat,
         json={"isTyping": "yes"})
    call("portal start staff empty", "POST", f"{PORTAL}/staff/conversations", who=pat, json={})
    for label, target in {"foreign": ids["far"], "inactive": ids["gone"], "none": NOTHING}.items():
        call(f"portal start {label}", "POST", f"{PORTAL}/staff/conversations", who=pat,
             json={"userId": target})
    mine_chat = conversation(call("portal start", "POST", f"{PORTAL}/staff/conversations",
                                  who=pat, json={"userId": ids["bob"]}), "patient-staff")
    call("portal start again", "POST", f"{PORTAL}/staff/conversations", who=pat,
         json={"userId": ids["bob"]})
    call("portal direct send", "POST", f"{PORTAL}/conversations/{mine_chat}/messages", who=pat,
         json={"body": "Doctor?"})
    call("bob answers", "POST", f"{STAFF}/conversations/{mine_chat}/messages", who=as_user("bob"),
         json={"body": "Yes"})
    call("me cannot see direct", "GET", f"{STAFF}/conversations/{mine_chat}")
    call("bob sees", "GET", f"{STAFF}/conversations/{mine_chat}", who=as_user("bob"))
    call("portal after", "GET", f"{PORTAL}/conversations", who=pat)
    sam = patient_headers(ids["sam"])
    call("portal other patient", "GET", f"{PORTAL}/conversations/{clinic_chat}", who=sam)
    call("portal other send", "POST", f"{PORTAL}/conversations/{clinic_chat}/messages", who=sam,
         json={"body": "x"})
    call("portal other read", "PATCH", f"{PORTAL}/conversations/{clinic_chat}/read", who=sam)
    call("portal cannot see internal", "GET", f"{PORTAL}/conversations/{internal}", who=pat)
    call("portal bad id", "GET", f"{PORTAL}/conversations/abc", who=pat)
    call("portal bad id and body", "POST", f"{PORTAL}/conversations/abc/messages", who=pat,
         json={"zz": 1})

    call("admin list", "GET", f"{ADMIN}/conversations", who=admin)
    call("admin get", "GET", f"{ADMIN}/conversations/{support}", who=admin)
    call("admin not support", "GET", f"{ADMIN}/conversations/{internal}", who=admin)
    call("admin send", "POST", f"{ADMIN}/conversations/{support}/messages", who=admin,
         json={"body": "On it"})
    call("admin read", "PATCH", f"{ADMIN}/conversations/{support}/read", who=admin)
    call("admin typing", "PATCH", f"{ADMIN}/conversations/{support}/typing", who=admin,
         json={"isTyping": True})
    typing = client.get(f"{STAFF}/conversations/{support}/typing", headers=me).json()
    log.append(("staff sees admin typing", 200, clean(typing)))
    call("admin typing get", "GET", f"{ADMIN}/conversations/{support}/typing", who=admin)
    call("support ticks", "GET", f"{STAFF}/conversations/{support}")
    call("support read", "PATCH", f"{STAFF}/conversations/{support}/read")
    call("list after", "GET", f"{STAFF}/conversations")

    nobody = scenario.headers(clinic, "nobody")
    paths = [("GET", "/conversations"), ("GET", "/staff"), ("GET", "/staff/search?q=ab"),
             ("GET", "/patients/search?q=ab"), ("GET", f"/conversations/{support}"),
             ("GET", f"/conversations/{support}/typing"), ("POST", "/groups"),
             ("PATCH", f"/groups/{group}"), ("POST", f"/groups/{group}/leave"),
             ("POST", "/staff/conversations"), ("POST", "/patients/conversations"),
             ("POST", f"/conversations/{support}/messages"),
             ("PATCH", f"/conversations/{support}/read"),
             ("PATCH", f"/conversations/{support}/typing")]
    for method, path in paths:
        call(f"no permission {method} {clean(path)}", method, STAFF + path, who=nobody)
        call(f"patient on staff {method} {clean(path)}", method, STAFF + path, who=pat)
    for method, path in [("GET", "/conversations"), ("GET", f"/conversations/{support}"),
                         ("POST", f"/conversations/{support}/messages"),
                         ("PATCH", f"/conversations/{support}/read"),
                         ("GET", f"/conversations/{support}/typing"),
                         ("PATCH", f"/conversations/{support}/typing")]:
        call(f"staff on admin {method} {clean(path)}", method, ADMIN + path)
        call(f"staff on portal {method} {clean(path)}", method, PORTAL + path)
    call("foreign tenant get", "GET", f"{STAFF}/conversations/{support}",
         who=scenario.headers(other, "director"))
    call("foreign tenant send", "POST", f"{STAFF}/conversations/{support}/messages",
         who=scenario.headers(other, "director"), json={"body": "x"})
    call("wrong subdomain", "GET", f"{STAFF}/conversations",
         who={**me, "x-tenant-subdomain": other["slug"]})
    call("admin other subdomain", "GET", f"{ADMIN}/conversations/{support}",
         who={**admin, "x-tenant-subdomain": other["slug"]})
    call("anonymous", "GET", f"{PORTAL}/conversations", who={})

    tenants = [clinic["tenant"], platform["tenant"]]
    log.append(("notifications", 0, clean(rows(
        engine, names,
        'SELECT "userId"::text, "tenantId"::text, title, message, type::text, "entityType",'
        ' "entityId"::text, "actionLabel", "actionUrl", "readAt" IS NOT NULL FROM notifications'
        ' WHERE "tenantId" = ANY(CAST(:t AS uuid[])) AND "deletedAt" IS NULL'
        " AND \"entityType\" = 'live_chat_conversation' AND \"entityId\"::text = ANY(:c)"
        ' ORDER BY "createdAt", title, "userId"',
        t=tenants, c=[support, internal, group, direct, clinic_chat, mine_chat]))))
    log[-1][2].sort(key=json.dumps)
    log.append(("patient notifications", 0, clean(rows(
        engine, names,
        'SELECT "patientId"::text, title, message, type::text, "entityId"::text, "actionLabel",'
        ' "actionUrl", "readAt" IS NOT NULL FROM patient_notifications WHERE "tenantId" = :t'
        ' ORDER BY "createdAt"', t=clinic["tenant"]))))
    log.append(("stored", 0, clean(rows(
        engine, names,
        'SELECT type::text, status::text, subject, "lastMessagePreview", "lastMessageAt" IS NULL,'
        ' "createdByUserId"::text, "createdByPatientId"::text, "assignedUserId"::text,'
        ' "memberUserIds"::text FROM live_chat_conversations WHERE "tenantId" = :t'
        ' ORDER BY "createdAt"', t=clinic["tenant"]))))
    return log


@pytest.fixture(scope="module")
def results(app, tmp_path_factory):  # noqa: F811
    before = os.getcwd()
    os.chdir(tmp_path_factory.mktemp("chat"))  # uploads go under the working directory
    try:
        log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    finally:
        os.chdir(before)
    return {step: (status, body) for step, status, body in log}


def test_live_chat(results):
    for step in ("list", "staff", "portal list", "admin list", "admin get", "bob sees"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("group create", "direct", "patient start", "portal start", "send image"):
        assert results[step][0] == 201, (step, results[step])
    assert results["foreign tenant get"][0] == 404
    assert results["wrong subdomain"][0] == 403
    assert results["portal other patient"][0] == 404
    assert results["no permission GET /conversations"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_socket(app):  # noqa: F811
    clinic, other, _, ids, _, _ = seed(app.state.engine)
    client = TestClient(app, raise_server_exceptions=False)
    me = scenario.headers(clinic, "director")
    pat = patient_headers(ids["pat"])
    chat = client.post(f"{STAFF}/patients/conversations", headers=me,
                       json={"patientId": ids["pat"]}).json()["data"]["conversation"]["id"]
    with client.websocket_connect("/ws/live-chat", headers=me) as staff, \
            client.websocket_connect("/ws/live-chat?as=patient", headers=pat) as patient:
        assert staff.receive_json() == {"type": "connected"} == patient.receive_json()
        for socket in (staff, patient):
            socket.send_json({"type": "subscribe", "conversationId": chat})
            assert socket.receive_json() == {"type": "subscribed", "conversationId": chat}
        staff.send_json({"type": "typing", "conversationId": chat, "isTyping": True})
        event = patient.receive_json()
        assert event["type"] == "typing.updated" and event["userType"] == "TENANT"
        client.post(f"{PORTAL}/conversations/{chat}/messages", headers=pat, json={"body": "hi"})
        assert staff.receive_json()["message"]["body"] == "hi"
        assert patient.receive_json()["type"] == "message.created"
    foreign = scenario.headers(other, "director")
    with client.websocket_connect("/ws/live-chat", headers=foreign) as outsider:
        outsider.receive_json()
        outsider.send_json({"type": "subscribe", "conversationId": chat})
        outsider.send_json({"type": "typing", "conversationId": chat, "isTyping": True})
        outsider.send_json({"type": "subscribe", "conversationId": "abc"})
        own = client.get(f"{STAFF}/conversations", headers=foreign).json()["data"][0]["id"]
        outsider.send_json({"type": "subscribe", "conversationId": own})
        assert outsider.receive_json() == {"type": "subscribed", "conversationId": own}
    for headers, path in (({}, "/ws/live-chat"), (me, "/ws/live-chat?as=patient")):
        with pytest.raises(Exception):
            with client.websocket_connect(path, headers=headers) as refused:
                refused.receive_json()
