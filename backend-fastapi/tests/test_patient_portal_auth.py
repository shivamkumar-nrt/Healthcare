"""Patient sign-in, alone and against NestJS. Setup: see test_tax_rates.py.

NestJS needs MAIL_HOST=127.0.0.1 and MAIL_PORT=TEST_SMTP_PORT (2517), DEV_SHOW_OTP=false
and an empty PATIENT_MOBILE_FALLBACK_OTP.
"""

import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.modules.auth.service import auth_security_service as security
from tests import scenario
from tests.harness import differences
from tests.portal_support import (
    PASSWORD, Calls, as_results, bearer, link, mail_environment, mobile_number, one, patient,
    run_sql, sink,
)
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-auth"
NEW = "Changed@98765"


def run(client, engine, mail):
    call = Calls(client, BASE)
    clinic, other, broken = (scenario.seed(engine) for _ in range(3))
    for name, value in (("clinic", clinic), ("other", other), ("broken", broken)):
        call.clinic(value, name)
    host = {"x-tenant-subdomain": clinic["slug"]}
    one(engine, 'INSERT INTO notification_settings ("tenantId", email, "emailPassword") VALUES'
                " (:t, CAST(:e AS jsonb), 'x')", t=broken["tenant"],
        e='{"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "x"}')

    def inbox(who, count):
        messages = mail.wait_for(who["email"], count)
        assert len(messages) >= count, f"no mail for step {len(call.log)}"
        return messages[-1].get_content()

    def code(who, count):
        page = re.sub(r"<style.*?</style>|<[^>]+>", " ", inbox(who, count), flags=re.DOTALL)
        return re.search(r"(?<![#0-9A-Za-z])[0-9]{6}(?![0-9A-Za-z])", page)[0]

    def post(step, path, body, headers=None, **extra):
        return call(step, "POST", path, headers or host, json=body, **extra)

    def wrong(real):
        return "111111" if real != "111111" else "222222"

    # -- validation ----------------------------------------------------------
    for path in ("/register", "/register/verify-otp", "/login", "/setup-password/request",
                 "/setup-password/resend", "/setup-password/complete", "/forgot-password",
                 "/reset-password", "/phone/verify-otp", "/verify-otp"):
        post(f"empty {path}", path, {})
        post(f"unknown {path}", path, {"zz": 1})
        post(f"types {path}", path, {
            "email": 5, "fullName": 5, "patientId": "x", "code": 12, "password": 1,
            "identifier": 7, "newPassword": "a", "verificationToken": 5, "phone": 1,
            "purpose": "login"})
    post("long values", "/login", {"identifier": "x" * 255, "password": "y" * 73})
    post("bad email", "/register", {"email": "nope", "fullName": "a"})

    # -- registration --------------------------------------------------------
    new = {"email": f"new.person-{uuid.uuid4().hex[:8]}@example.test"}
    call.alias(new["email"], "new.email")
    made = post("register", "/register", {"email": new["email"].upper(), "fullName": "  Asha R "})
    new["id"] = made["data"]["patientId"]
    call.alias(new["id"], "new.id")
    first = code(new, 1)
    post("register wrong code", "/register/verify-otp",
         {"patientId": new["id"], "code": wrong(first)})
    post("register unknown patient", "/register/verify-otp",
         {"patientId": str(uuid.uuid4()), "code": first})
    post("register verified", "/register/verify-otp", {"patientId": new["id"], "code": first})
    post("register code reused", "/register/verify-otp", {"patientId": new["id"], "code": first})
    call.note("registered row", [list(row) for row in run_sql(
        engine, 'SELECT "fullName", "normalizedEmail" = email, status::text FROM patients'
                " WHERE id = :p", p=new["id"])])
    call.note("registered links", [str(row[0]) for row in run_sql(
        engine, 'SELECT "tenantId" FROM patient_tenant_links WHERE "patientId" = :p', p=new["id"])])

    local = f"jane_q.doe-{uuid.uuid4().hex[:6]}"
    unnamed = post("register unnamed", "/register", {"email": f"{local}@example.test"})
    call.alias(local.split("-")[1], "suffix")
    call.alias(local.split("-")[1].capitalize(), "Suffix")
    call.note("default name", run_sql(
        engine, 'SELECT "fullName" FROM patients WHERE id = :p',
        p=unnamed["data"]["patientId"])[0][0])

    for n in range(6):  # five codes in a quarter of an hour, then no more
        post(f"challenge limit {n}", "/register", {"email": new["email"]})

    # -- login by email ------------------------------------------------------
    known = call.person(patient(engine, clinic, gender="Female", dateOfBirth="1990-02-03",
                                avatar="/public/uploads/a.png"), "known")
    bare = call.person(patient(engine, clinic, password=False), "bare")
    off = call.person(patient(engine, clinic, status="INACTIVE"), "off")
    post("login", "/login", {"email": known["email"].upper(), "password": PASSWORD})
    post("login identifier wins", "/login",
         {"email": "nobody@example.test", "identifier": f" {known['email']} ",
          "password": PASSWORD})
    post("login wrong password", "/login", {"email": known["email"], "password": NEW})
    post("login unknown", "/login", {"email": "nobody@example.test", "password": PASSWORD})
    post("login needs setup", "/login", {"email": bare["email"], "password": PASSWORD})
    post("login inactive", "/login", {"email": off["email"], "password": PASSWORD})
    post("login nothing", "/login", {"password": PASSWORD})

    # -- login by mobile -----------------------------------------------------
    number, silent, none = mobile_number(), mobile_number(), mobile_number()
    call.alias(number, "mobile")
    call.alias(number[-4:], "mobile4")
    call.alias(silent, "silent")
    call.alias(silent[-4:], "silent4")
    call.alias(none[-4:], "none4")
    head = call.person(patient(engine, clinic, email=False, phone=None, password=False,
                               familyRelation="Self"), "head")
    run_sql(engine, 'UPDATE patients SET "normalizedPhone" = :n, phone = :n WHERE id = :p',
            n=number, p=head["id"])
    kid = call.person(patient(engine, clinic, familyRelation="Child"), "kid")
    old = call.person(patient(engine, clinic, familyRelation="Spouse", status="INACTIVE",
                              password=False), "old")
    run_sql(engine, 'UPDATE patients SET "normalizedPhone" = :n WHERE id IN (:a, :b)',
            n=f"91{number}", a=kid["id"], b=old["id"])
    post("mobile login", "/login", {"identifier": f"+91 {number}", "password": PASSWORD})
    post("mobile login wrong", "/login", {"identifier": number, "password": NEW})
    post("mobile login unknown", "/login", {"identifier": none, "password": PASSWORD})
    post("mobile login not a number", "/login", {"identifier": "12345", "password": PASSWORD})
    quiet = call.person(patient(engine, clinic, email=False, password=False), "quiet")
    run_sql(engine, 'UPDATE patients SET "normalizedPhone" = :n WHERE id = :p',
            n=silent, p=quiet["id"])
    post("mobile login needs setup", "/login", {"identifier": silent, "password": PASSWORD})
    run_sql(engine, "UPDATE patients SET status = 'INACTIVE' WHERE id = :p", p=kid["id"])
    post("mobile login inactive", "/login", {"identifier": number, "password": PASSWORD})
    run_sql(engine, "UPDATE patients SET status = 'ACTIVE' WHERE id = :p", p=kid["id"])

    # -- set up and forgot, by email -----------------------------------------
    post("setup unregistered", "/setup-password/request", {"email": "nobody@example.test"})
    post("setup already set", "/setup-password/request", {"identifier": known["email"]})
    post("setup request", "/setup-password/request", {"email": bare["email"]})
    post("setup resend", "/setup-password/resend", {"patientId": bare["id"]})
    post("setup resend unknown", "/setup-password/resend", {"patientId": str(uuid.uuid4())})
    post("setup resend already set", "/setup-password/resend", {"patientId": known["id"]})
    setup_code = code(bare, 2)
    finish = {"email": bare["email"], "newPassword": NEW}
    post("setup complete no code", "/setup-password/complete", finish)
    post("setup complete unknown", "/setup-password/complete",
         {**finish, "email": "nobody@example.test", "code": setup_code})
    post("setup complete wrong", "/setup-password/complete",
         {**finish, "code": wrong(setup_code)})
    post("setup complete", "/setup-password/complete", {**finish, "code": setup_code})
    post("new password works", "/login", {"email": bare["email"], "password": NEW})
    run_sql(engine, 'INSERT INTO patient_otps (code, "patientId", "expiresAt", purpose) VALUES'
                    " (:c, :p, now() + interval '1 day', 'password_setup')",
            c=security.hash_code(scenario.SECRET, known["id"], "123123"), p=known["id"])
    post("setup complete already set", "/setup-password/complete",
         {"email": known["email"], "newPassword": NEW, "code": "123123"})

    post("forgot unknown", "/forgot-password", {"email": "nobody@example.test"})
    post("forgot", "/forgot-password", {"email": known["email"]})
    reset_code = code(known, 1)
    run_sql(engine, 'UPDATE patient_otps SET "expiresAt" = now() - interval \'1 day\''
                    ' WHERE "patientId" = :p AND purpose = \'password_reset\'', p=known["id"])
    reset = {"email": known["email"], "newPassword": NEW}
    post("reset expired", "/reset-password", {**reset, "code": reset_code})
    post("forgot again", "/forgot-password", {"identifier": known["email"]})
    post("reset", "/reset-password", {**reset, "code": code(known, 2)})
    post("reset no code", "/reset-password", reset)

    # -- login codes (nothing issues them over HTTP) -------------------------
    run_sql(engine, 'INSERT INTO patient_otps (code, "patientId", "expiresAt", purpose) VALUES'
                    " (:c, :p, now() + interval '1 day', 'login')",
            c=security.hash_code(scenario.SECRET, known["id"], "454545"), p=known["id"])
    post("verify otp", "/verify-otp", {"patientId": known["id"], "code": "454545"},
         {"x-tenant-subdomain": other["slug"]})
    for n in range(6):
        post(f"verify backoff {n}", "/verify-otp", {"patientId": known["id"], "code": "000000"})

    # -- mobile codes --------------------------------------------------------
    post("phone setup invalid", "/setup-password/request", {"identifier": "123"})
    post("phone setup unknown", "/setup-password/request", {"identifier": none})
    post("phone forgot unknown", "/forgot-password", {"identifier": none})
    post("phone setup no channel", "/setup-password/request", {"identifier": silent})
    # The code is emailed to the only family member with an address: the child.
    post("phone setup", "/setup-password/request", {"identifier": number})
    mobile_code = code(kid, 1)
    check = {"phone": number, "purpose": "password_setup"}
    post("phone verify invalid", "/phone/verify-otp", {**check, "phone": "12", "code": "111111"})
    post("phone verify unknown", "/phone/verify-otp", {**check, "phone": none, "code": "111111"})
    post("phone verify wrong", "/phone/verify-otp", {**check, "code": wrong(mobile_code)})
    verified = post("phone verify", "/phone/verify-otp", {**check, "code": mobile_code})
    token = verified["data"]["verificationToken"]
    post("phone verify reused", "/phone/verify-otp", {**check, "code": mobile_code})
    by_phone = {"verificationToken": token, "newPassword": NEW}
    post("token no profile", "/setup-password/complete", by_phone)
    post("token foreign profile", "/setup-password/complete",
         {**by_phone, "patientId": known["id"]})
    post("token has password", "/setup-password/complete", {**by_phone, "patientId": kid["id"]})
    post("token wrong purpose", "/reset-password", {**by_phone, "patientId": head["id"]})
    post("token forged", "/reset-password",
         {**by_phone, "verificationToken": "a.b.c", "patientId": head["id"]})
    post("token setup", "/setup-password/complete", {**by_phone, "patientId": head["id"]})
    call("token is not an access token", "GET", "/me", {"Authorization": f"Bearer {token}"})
    post("phone forgot", "/forgot-password", {"identifier": number})
    again = post("phone forgot verify", "/phone/verify-otp",
                 {"phone": number, "purpose": "password_reset", "code": code(kid, 2)})
    post("phone reset", "/reset-password",
         {"verificationToken": again["data"]["verificationToken"], "patientId": kid["id"],
          "newPassword": NEW})

    # -- a clinic whose mail relay is down -----------------------------------
    unlucky = call.person(patient(engine, broken), "unlucky")
    post("mail down", "/forgot-password", {"email": unlucky["email"]},
         {"x-tenant-subdomain": broken["slug"]})

    # -- signed in -----------------------------------------------------------
    mine = bearer(known, clinic)
    staff = scenario.headers(clinic)
    for method, path in (("POST", "/logout"), ("GET", "/me"), ("PATCH", "/profile")):
        call(f"anonymous {path}", method, path)
        call(f"staff {path}", method, path, staff)
        call(f"inactive {path}", method, path, bearer(off, clinic))
    call("me", "GET", "/me", mine)
    call("logout", "POST", "/logout", mine)
    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    call("ghost me", "GET", "/me", bearer(ghost))
    call("ghost logout", "POST", "/logout", bearer(ghost))
    call("ghost profile", "PATCH", "/profile", bearer(ghost), json={})

    for label, body in {
        "types": {"gender": 5, "bloodGroup": "Z", "relationship": "a1", "policyNumber": "-1",
                  "avatar": 4, "fullName": "a", "phone": "12"},
        "long": {"gender": "x" * 21, "relationship": "a" * 81, "policyNumber": "a" * 121},
        "unknown": {"id": "x"}, "arrays": {"allergies": "x"},
    }.items():
        call(f"profile {label}", "PATCH", "/profile", mine, json=body)
    call("profile", "PATCH", "/profile", mine, json={
        "fullName": " Known Person ", "gender": "female", "bloodGroup": "ab+",
        "relationship": "Sœur d'une amie", "policyNumber": "AB-1/2.3", "city": " Pune ",
        "allergies": ["dust", "dust"], "avatar": " https://cdn.example.test/a.png "})
    call("profile blanks", "PATCH", "/profile", mine,
         json={"fullName": "Known", "gender": "", "bloodGroup": "", "avatar": "", "city": ""})
    call("profile other clinic", "PATCH", "/profile", bearer(known, other), json={"fullName": "Known"})
    call("profile null avatar", "PATCH", "/profile", mine, json={"fullName": "Known", "avatar": None})
    loose = call.person(patient(engine), "loose")
    call("profile unlinked", "PATCH", "/profile", bearer(loose), json={"fullName": "Loose", "city": "x"})
    call("me unlinked", "GET", "/me", bearer(loose))
    call.note("profile row", [list(row) for row in run_sql(
        engine, 'SELECT "fullName", gender, "bloodGroup", city, avatar, relationship,'
                ' "policyNumber", allergies FROM patients WHERE id = :p', p=known["id"])])

    post("duplicate register throttle warmup", "/register", {}, keep=False)
    for n in range(11):
        post(f"throttle {n}", "/register", {}, {**host, "x-real-ip": f"192.0.2.{os.getpid() % 250}"
                                                  if client.__class__ is TestClient
                                                  else "198.51.100.7"})

    people = {"new": new, "known": known, "bare": bare, "head": head, "kid": kid}
    for label, who in people.items():
        rows = run_sql(
            engine, 'SELECT action::text, "actorNamespace"::text, "tenantId", "entityType",'
                    ' "newData" FROM activity_logs WHERE "actorUserId" = :p ORDER BY "createdAt"',
            p=who["id"])
        call.note(f"journal {label}", [[str(v) if i == 2 and v else v for i, v in enumerate(row)]
                                       for row in rows])
        call.note(f"codes {label}", [list(row) for row in run_sql(
            engine, 'SELECT purpose, "isUsed", count(*) FROM patient_otps WHERE "patientId" = :p'
                    " GROUP BY 1, 2 ORDER BY 1, 2", p=who["id"])])
    return call.log


@pytest.fixture(scope="module")
def mail():
    server = sink()
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture(scope="module")
def results(app, mail):
    with pytest.MonkeyPatch.context() as patch:
        mail_environment(patch)
        log = run(TestClient(app, raise_server_exceptions=False), app.state.engine, mail)
    return as_results(log)


def test_sign_in_flows(results):
    for step in ("profile blanks", "profile other clinic", "register verified", "login", "mobile login", "setup complete", "reset",
                 "verify otp", "token setup", "phone reset", "me", "profile", "logout"):
        assert results[step][0] == 200, (step, results[step])
    assert results["login"][1]["data"]["challengeType"] == "LOGIN_SUCCESS"
    assert results["phone setup"][1]["data"]["deliveredVia"] == "email"
    assert results["challenge limit 5"][0] == 400


def test_refusals(results):
    assert results["staff /me"][0] == 403
    assert results["anonymous /me"][0] == 401
    assert results["mail down"][0] == 503
    assert results["throttle 10"][0] == 429
    assert results["token foreign profile"][0] == 400


def test_portal_avatar_upload(app):
    """FastAPI only: NestJS would write the file into the source tree."""
    engine = app.state.engine
    clinic = scenario.seed(engine)
    who = patient(engine, clinic)
    client = TestClient(app, raise_server_exceptions=False)
    body = client.patch(f"{BASE}/profile", headers=bearer(who, clinic),
                        json={"fullName": "A B", "avatar": "data:image/png;base64,aGVsbG8="}).json()
    url = body["data"]["patient"]["avatarUrl"]
    assert url.startswith("/public/uploads/") and url.endswith(f"?tenantId={clinic['tenant']}")
    gone = client.patch(f"{BASE}/profile", headers=bearer(who, clinic), json={"fullName": "A B", "avatar": ""})
    assert gone.json()["data"]["patient"]["avatarUrl"] is None
    bad = client.patch(f"{BASE}/profile", headers=bearer(who, clinic),
                       json={"fullName": "A B", "avatar": "data:image/png;nope"})
    assert bad.status_code == 400


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results, mail):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine, mail)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
