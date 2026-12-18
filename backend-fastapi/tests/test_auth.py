"""Sign-in, sessions and passwords, alone and against NestJS. Setup: see test_tax_rates.py.

Needs argon2-cffi, cryptography and mrml, plus:
  TEST_RSA_KEY   PEM file of an RSA private key (NestJS gets it as RSA_PRIVATE_KEY)
  TEST_SMTP_PORT local port for the mail sink (NestJS gets it as MAIL_PORT)
"""

import base64
import hashlib
import json
import os
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core import passwords
from app.modules.auth.service import auth_security_service as security
from tests import scenario
from tests.harness import differences
from tests.smtp_sink import Sink
from tests.test_tax_rates import app  # noqa: F401  (shared fixture)

pytestmark = pytest.mark.skipif(
    not (os.environ.get("TEST_DATABASE_URL") and os.environ.get("TEST_RSA_KEY")),
    reason="TEST_DATABASE_URL and TEST_RSA_KEY not set",
)

PASSWORD = "Passw0rd!x"
AUTH = "/api/v1/auth"
_ISO = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def encrypt(payload) -> str:
    """What the sign-in screen does: RSA PKCS#1 v1.5 with the public key."""
    import subprocess

    script = (
        "const c=require('crypto'),f=require('fs');process.stdout.write(c.publicEncrypt("
        "{key:c.createPublicKey(f.readFileSync(process.argv[1])),padding:c.constants.RSA_PKCS1_PADDING},"
        "Buffer.from(process.argv[2],'base64')).toString('base64'))"
    )
    data = base64.b64encode(json.dumps(payload).encode()).decode()
    return subprocess.run(
        ["node", "-e", script, os.environ["TEST_RSA_KEY"], data],
        capture_output=True, text=True, check=True,
    ).stdout


def totp(secret: str) -> str:
    return security.totp_at(secret, int(time.time() // 30))


def _visible(html: str) -> str:
    """Text and links only: mrml and NestJS's mjml lay out the same mail with different markup."""
    body = re.sub(r"<!--.*?-->|<style.*?</style>", " ", html, flags=re.S)
    links = re.findall(r'href="([^"]*)"', body)
    return " ".join([*re.sub(r"<[^>]+>", " ", body).split(), *links])


class Run:
    """One pass against one server, over its own clinics."""

    def __init__(self, client, engine, sink):
        self.client, self.engine, self.sink = client, engine, sink
        self.tag = uuid.uuid4().hex[:8]
        self.log = []
        self.hash = passwords.hash_password(PASSWORD)

    # seeding
    def sql(self, statement, **params):
        with self.engine.begin() as conn:
            result = conn.execute(text(statement), params)
            return [list(r) for r in result] if result.returns_rows else None

    def one(self, statement, **params):
        with self.engine.begin() as conn:
            return str(conn.execute(text(statement + " RETURNING id"), params).scalar_one())

    def clinic(self, name, status="active", **security_settings):
        slug = f"{name}-{self.tag}"
        tenant = self.one(
            "INSERT INTO tenants (name, type, slug, status) VALUES (:n, 'hospital', :s, :st)",
            n=f"Clinic {name}", s=slug, st=status)
        plan = self.one("INSERT INTO plans (name) VALUES (:n)", n=f"plan-{slug}")
        now = datetime.now()
        self.one(
            'INSERT INTO subscriptions ("subscriptionId", "tenantId", "planId", "durationMonths",'
            ' "startDate", "endDate", "nextBillingDate", status, "paymentStatus",'
            ' "entitlementSnapshot") VALUES (:sid, :t, :p, 12, :a, :b, :b, \'active\', \'paid\','
            " CAST(:snap AS jsonb))", sid=f"SUB-{slug}", t=tenant, p=plan,
            a=now - timedelta(days=30), b=now + timedelta(days=30),
            snap=json.dumps({"featureSlugs": ["administration.settings"]}))
        role = self.one('INSERT INTO roles (name, "tenantId") VALUES (\'Receptionist\', :t)', t=tenant)
        permission = self.sql("SELECT id FROM permissions LIMIT 2")
        for row in permission:
            self.sql('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)',
                     r=role, p=row[0])
        columns = "".join(f', "{k}"' for k in security_settings)
        binds = "".join(f", :{k}" for k in security_settings)
        self.sql(f'INSERT INTO security_settings ("tenantId"{columns}) VALUES (:t{binds})',
                 t=tenant, **security_settings)
        return {"id": tenant, "slug": slug, "role": role}

    def user(self, clinic, name, phone=None, profile=True, **columns):
        email = f"{name}-{self.tag}@example.test"
        values = {"email": email, "password": self.hash, "userType": "TENANT",
                  "tenantId": clinic["id"] if clinic else None,
                  "roleId": clinic["role"] if clinic else None, **columns}
        names = ", ".join(f'"{k}"' for k in values)
        binds = ", ".join(f":{k}" for k in values)
        user_id = self.one(f"INSERT INTO users ({names}) VALUES ({binds})", **values)
        if profile:
            self.sql('INSERT INTO user_profiles ("userId", "firstName", "lastName", "phoneNumber")'
                     " VALUES (:u, 'Asha', 'Rao', :p)", u=user_id, p=phone)
        return {"id": user_id, "email": email, "clinic": clinic}

    # calling
    def clean(self, value, key=""):
        if isinstance(value, dict):
            return {k: self.clean(v, k) for k, v in value.items()}
        if isinstance(value, list):
            return [self.clean(v, key) for v in value]
        if not isinstance(value, str):
            return value
        if value.startswith("eyJ"):
            claims = jwt.decode(value, scenario.SECRET, algorithms=["HS256"],
                                options={"verify_sub": False})
            claims["ttl"] = claims.pop("exp") - claims.pop("iat")
            if "jti" in claims:
                claims["jti"] = "<session>"
            return {"jwt": self.clean(claims)}
        if key == "ipAddress":
            return "<ip>"
        if key == "trustedDeviceToken":
            return f"<device {len(value)}>"
        if key == "secret":
            return f"<secret {len(value)}>"
        if key == "otpauthUri":
            value = re.sub(r"secret=[A-Z2-7]{32}", "secret=<secret>", value)
        value = _ISO.sub("<time>", value)
        return _UUID.sub("<id>", value).replace(self.tag, "<tag>")

    def call(self, step, method, path, user=None, token=None, slug=None, ip=None, headers=None,
             **kwargs):
        sent = {"x-forwarded-for": ip or str(uuid.uuid4()), "user-agent": "Mozilla/5.0 (Windows)"
                " Chrome/120.0", **(headers or {})}
        clinic = user["clinic"] if user else None
        if slug or clinic:
            sent["x-tenant-subdomain"] = slug or clinic["slug"]
        if token:
            sent["Authorization"] = f"Bearer {token}"
        response = self.client.request(method, AUTH + path, headers=sent, **kwargs)
        body = response.json()
        self.log.append((step, response.status_code, self.clean(body)))
        return body.get("data") or {}

    def login(self, step, user, password=PASSWORD, slug=None, **extra):
        payload = {"email": user["email"], "password": password, **extra.pop("fields", {})}
        return self.call(step, "POST", "/login", user=user, slug=slug,
                         json={"data": encrypt(payload)}, **extra)

    def mail(self, step, user, count=1):
        """Records the newest mail to the user and returns its six-digit code."""
        found = self.sink.wait_for(user["email"], count)
        assert len(found) == count, f"{step}: {len(found)} mails, wanted {count}"
        message = found[-1]
        html = message.get_content()
        code = re.search(r">\s*(\d{6})\s*<", html)
        code = code[1] if code else None
        shown = html.replace(code or "\0", "<code>").replace(self.tag, "<tag>")
        self.log.append((step, 0, {
            "subject": str(message["subject"]).replace(code or "\0", "<code>"),
            "from": str(message["from"]), "replyTo": str(message["reply-to"]),
            "html": _visible(shown),
        }))
        return code

    def rows(self, step, statement, **params):
        self.log.append((step, 0, self.clean(self.sql(statement, **params))))

    def journal(self, step, user_id):
        self.rows(step, 'SELECT action::text, "actorNamespace"::text, "entityType", "newData"'
                        ' FROM activity_logs WHERE "actorUserId" = :u ORDER BY action::text, "entityType", "createdAt", id',  # NestJS writes some pairs concurrently
                  u=user_id)


def basics(run: Run):
    clinic, other = run.clinic("alpha"), run.clinic("beta")
    user = run.user(clinic, "staff", phone="9876543210")
    call = run.call

    call("login no data", "POST", "/login", json={})
    call("login data not text", "POST", "/login", json={"data": 5})
    call("login data garbage", "POST", "/login", json={"data": "abcd"})
    call("login data too long", "POST", "/login", json={"data": "a" * 1025})
    call("login not an object", "POST", "/login", json={"data": encrypt([1])})
    for label, payload in {
        "empty": {}, "types": {"email": 5, "password": 6, "rememberDevice": "yes"},
        "bad email": {"email": "nope", "password": ""},
        "long": {"email": "a@b.co", "password": "x" * 129},
        "extra": {"email": "a@b.co", "password": "x", "admin": True},
    }.items():
        call(f"login {label}", "POST", "/login", json={"data": encrypt(payload)})

    run.login("unknown email", {"email": f"ghost-{run.tag}@example.test", "clinic": clinic})
    run.login("wrong password", user, "nope")
    run.login("other clinic's address", user, slug=other["slug"])
    first = run.login("login", {**user, "email": f"  STAFF-{run.tag}@Example.test "})
    token = first["access_token"]
    second = run.login("login again", user)["access_token"]

    call("me", "GET", "/me", user=user, token=token)
    call("me no token", "GET", "/me", user=user)
    call("me foreign clinic", "GET", "/me", token=token, slug=other["slug"])
    call("status foreign clinic", "GET", "/authenticator/status", token=token, slug=other["slug"])
    call("status no token", "GET", "/authenticator/status", user=user)

    sessions = call("sessions", "GET", "/sessions", user=user, token=token)
    call("sessions sorted", "GET", "/sessions?sortBy=createdAt:ASC&limit=1&page=2", user=user,
         token=token)
    mine = next(s["id"] for s in sessions if s["current"])
    theirs = next(s["id"] for s in sessions if not s["current"])
    call("revoke current", "DELETE", f"/sessions/{mine}", user=user, token=token)
    call("revoke bad id", "DELETE", "/sessions/abc", user=user, token=token)
    call("revoke unknown", "DELETE", f"/sessions/{uuid.uuid4()}", user=user, token=token)
    call("revoke no token", "DELETE", f"/sessions/{theirs}", user=user)
    call("revoke second", "DELETE", f"/sessions/{theirs}", user=user, token=token)
    call("revoked token", "GET", "/me", user=user, token=second)
    third = run.login("third", user)["access_token"]
    call("revoke others", "POST", "/sessions/revoke-others", user=user, token=token)
    call("third ended", "GET", "/me", user=user, token=third)
    call("revoke others again", "POST", "/sessions/revoke-others", user=user, token=token)

    # profile
    call("profile invalid", "POST", "/profile", user=user, token=token,
         json={"firstName": 1, "phoneNumber": "123", "avatar": 2, "email": "x@y.z"})
    call("profile phone type", "POST", "/profile", user=user, token=token,
         json={"phoneNumber": 9})
    call("profile update", "POST", "/profile", user=user, token=token,
         json={"firstName": "Meera", "bio": "Front desk", "department": None,
               "phoneNumber": "+91 98765 43210", "avatar": "/public/uploads/a.png"})
    bare = run.user(clinic, "bare", profile=False)
    bare_token = run.login("bare login", bare)["access_token"]
    call("profile created", "POST", "/profile", user=bare, token=bare_token,
         json={"lastName": "Iyer", "timezone": "Asia/Kolkata"})

    call("logout", "POST", "/logout", user=user, token=token)
    call("after logout", "GET", "/me", user=user, token=token)
    run.journal("journal basics", user["id"])
    run.rows("sessions rows", 'SELECT "revokeReason", "revokedAt" IS NOT NULL, "userAgent",'
             ' "userType" FROM user_sessions WHERE "userId" = :u ORDER BY "createdAt"', u=user["id"])
    run.rows("password policy default", "SELECT 1")
    call("password policy", "GET", "/password-policy")
    call("password policy clinic", "GET", "/password-policy", user=user)


def refusals(run: Run):
    clinic = run.clinic("gamma")
    locked = run.user(clinic, "locked")
    for attempt in range(6):
        run.login(f"lock {attempt}", locked, "wrong")
    run.login("locked even when right", locked)

    run.login("inactive", run.user(clinic, "off", isActive=False))
    joining = run.user(clinic, "joining", isActive=False)
    run.sql('UPDATE user_profiles SET "onboardingStatus" = \'submitted\' WHERE "userId" = :u',
            u=joining["id"])
    run.login("awaiting approval", joining)

    for status in ("suspended", "pending_plan_selection", "pending_payment"):
        other = run.clinic(status.replace("_", ""), status=status)
        run.login(f"clinic {status}", run.user(other, status.replace("_", "")))

    old = run.user(clinic, "expired")
    strict = run.clinic("delta", passwordExpirationDays=30)
    stale = run.user(strict, "stale", passwordChangedAt=datetime.now() - timedelta(days=40))
    run.login("password expired", stale)
    long = run.clinic("epsilon", minPasswordLength=20)
    run.login("password below policy", run.user(long, "short"))

    second = run.clinic("zeta")
    shared = run.user(clinic, "shared")
    run.user(second, "shared")
    anywhere = {"email": shared["email"], "clinic": None}
    run.login("two clinics same password", anywhere)
    run.login("two clinics wrong password", anywhere, "wrong")
    run.login("two clinics at one address", shared)
    del old

    call = run.call
    call("throttle", "POST", "/resend-otp", ip=f"ip-{run.tag}", json={})
    for attempt in range(5):
        call(f"throttle {attempt}", "POST", "/resend-otp", ip=f"ip-{run.tag}", json={})


def initial_change(run: Run):
    clinic = run.clinic("eta")
    user = run.user(clinic, "fresh", mustChangePassword=True)
    challenge = run.login("must change", user)["challengeToken"]
    call, path = run.call, "/complete-initial-password-change"
    base = {"challengeToken": challenge, "currentPassword": PASSWORD, "newPassword": "N3w!Passw0rd"}
    call("initial empty", "POST", path, user=user, json={})
    call("initial bad token", "POST", path, user=user, json={**base, "challengeToken": "x.y.z"})
    call("initial wrong current", "POST", path, user=user, json={**base, "currentPassword": "no"})
    call("initial same", "POST", path, user=user, json={**base, "newPassword": PASSWORD})
    call("initial weak", "POST", path, user=user, json={**base, "newPassword": "abcdefgh"})
    done = call("initial done", "POST", path, user=user, json=base)
    call("initial again", "POST", path, user=user,
         json={**base, "currentPassword": "N3w!Passw0rd", "newPassword": "An0ther!pass"})
    token = done["access_token"]
    call("challenge is not a session", "GET", "/me", user=user, token=challenge)
    call("start with wrong purpose", "POST", "/authenticator-enrollment/start", user=user,
         json={"challengeToken": challenge})

    change = {"currentPassword": "N3w!Passw0rd", "newPassword": "Th1rd!Passw0rd"}
    call("change empty", "POST", "/change-password", user=user, token=token, json={})
    call("change no token", "POST", "/change-password", user=user, json=change)
    call("change wrong", "POST", "/change-password", user=user, token=token,
         json={**change, "currentPassword": "bad"})
    call("change same", "POST", "/change-password", user=user, token=token,
         json={**change, "newPassword": "N3w!Passw0rd"})
    call("change reused", "POST", "/change-password", user=user, token=token,
         json={**change, "newPassword": PASSWORD})
    other = run.login("second device", user, "N3w!Passw0rd")["access_token"]
    call("change", "POST", "/change-password", user=user, token=token, json=change)
    call("other device ended", "GET", "/me", user=user, token=other)
    call("this device stays", "GET", "/authenticator/status", user=user, token=token)
    run.login("old password", user, "N3w!Passw0rd")
    run.login("new password", user, "Th1rd!Passw0rd")
    run.journal("journal initial", user["id"])
    run.rows("user row", 'SELECT "mustChangePassword", (SELECT count(*) FROM'
             ' user_password_history h WHERE h."userId" = u.id) FROM users u WHERE id = :u',
             u=user["id"])


def email_codes(run: Run):
    clinic = run.clinic("theta", require2FA=True, allow2FAEmail=True, allow2FASMS=False,
                        allow2FAApp=False)
    user = run.user(clinic, "coded")
    call = run.call
    issued = run.login("email challenge", user, fields={"rememberDevice": True})
    code = run.mail("login mail", user)
    call("otp empty", "POST", "/verify-otp", user=user, json={})
    call("otp bad", "POST", "/verify-otp", user=user, json={"userId": "x", "code": "12ab"})
    wrong = "000000" if code != "000000" else "111111"
    call("otp wrong", "POST", "/verify-otp", user=user,
         json={"userId": issued["userId"], "code": wrong})
    call("resend empty", "POST", "/resend-otp", user=user, json={})
    call("resend channel", "POST", "/resend-otp", user=user,
         json={"userId": user["id"], "channel": "fax"})
    call("resend unknown", "POST", "/resend-otp", user=user, json={"userId": str(uuid.uuid4())})
    call("resend sms not allowed", "POST", "/resend-otp", user=user,
         json={"userId": user["id"], "channel": "sms"})
    call("resend", "POST", "/resend-otp", user=user, json={"userId": user["id"]})
    mails = len(run.sink.wait_for(user["email"], 2, 2))
    code = run.mail("latest mail", user, mails)
    done = call("otp right", "POST", "/verify-otp", user=user,
                json={"userId": user["id"], "code": code})
    call("otp used", "POST", "/verify-otp", user=user, json={"userId": user["id"], "code": code})
    device = {"x-trusted-device-token": done["trustedDeviceToken"]}
    run.login("trusted device", user, headers=device)
    run.login("trusted device elsewhere", user, headers={**device, "user-agent": "curl/8"})
    run.rows("codes", 'SELECT purpose, "isUsed", length(code) FROM otps WHERE "userId" = :u'
             ' ORDER BY "createdAt"', u=user["id"])
    run.journal("journal codes", user["id"])

    guessed = run.user(clinic, "guessed")
    run.login("guess challenge", guessed)
    for attempt in range(6):
        call(f"guess {attempt}", "POST", "/verify-otp", user=guessed,
             json={"userId": guessed["id"], "code": "000000"})
    run.rows("burnt", 'SELECT "isUsed" FROM otps WHERE "userId" = :u', u=guessed["id"])

    flooded = run.user(clinic, "flooded")
    for attempt in range(6):
        run.login(f"flood {attempt}", flooded)

    # SMS: nothing is configured, so nothing leaves the machine.
    both = run.clinic("iota", require2FA=True, allow2FAEmail=True, allow2FASMS=True,
                      allow2FAApp=False)
    run.login("sms falls back, no mobile", run.user(both, "nomobile"))
    with_phone = run.user(both, "mobile", phone="9876543210")
    run.login("sms falls back, mobile", with_phone)
    only = run.clinic("kappa", require2FA=True, allow2FAEmail=False, allow2FASMS=True,
                      allow2FAApp=False)
    run.login("sms only, no mobile", run.user(only, "smsonly"))
    run.login("sms only, mobile", run.user(only, "smsphone", phone="09876543210"))
    none = run.clinic("lambda", require2FA=True, allow2FAEmail=False, allow2FASMS=False,
                      allow2FAApp=False)
    run.login("no second factor", run.user(none, "nofactor"))

    admin = run.user(None, "root", userType="ADMIN")
    admin["clinic"] = None
    challenge = run.login("admin challenge", admin)
    code = run.mail("admin mail", admin)
    done = call("admin verified", "POST", "/verify-otp",
                json={"userId": challenge["userId"], "code": code})
    call("admin me", "GET", "/me", token=done["access_token"])


def authenticator(run: Run):
    clinic = run.clinic("mu", require2FA=True, allow2FAApp=True, allow2FASMS=False)
    user = run.user(clinic, "app")
    call = run.call
    token = run.login("enroll required", user, fields={"rememberDevice": True})["challengeToken"]
    call("start empty", "POST", "/authenticator-enrollment/start", user=user, json={})
    call("verify before start", "POST", "/authenticator-enrollment/verify", user=user,
         json={"challengeToken": token, "code": "000000"})
    started = call("start", "POST", "/authenticator-enrollment/start", user=user,
                   json={"challengeToken": token})
    proof = {"challengeToken": started["challengeToken"]}
    good = totp(started["secret"])
    bad = "000000" if good != "000000" else "111111"
    call("enroll empty", "POST", "/authenticator-enrollment/verify", user=user, json={})
    call("enroll wrong", "POST", "/authenticator-enrollment/verify", user=user,
         json={**proof, "code": bad})
    done = call("enroll", "POST", "/authenticator-enrollment/verify", user=user,
                json={**proof, "code": totp(started["secret"])})
    session = done["access_token"]

    challenge = run.login("app challenge", user)["challengeToken"]
    call("app empty", "POST", "/verify-authenticator", user=user, json={})
    call("app wrong purpose", "POST", "/verify-authenticator", user=user,
         json={**proof, "code": bad})
    call("app wrong", "POST", "/verify-authenticator", user=user,
         json={"challengeToken": challenge, "code": bad})
    call("app right", "POST", "/verify-authenticator", user=user,
         json={"challengeToken": challenge, "code": totp(started["secret"])})

    call("status", "GET", "/authenticator/status", user=user, token=session)
    call("change before start", "POST", "/authenticator/change/verify", user=user, token=session,
         json={"code": "000000"})
    changed = call("change start", "POST", "/authenticator/change/start", user=user, token=session)
    call("change verify empty", "POST", "/authenticator/change/verify", user=user, token=session,
         json={})
    call("change verify", "POST", "/authenticator/change/verify", user=user, token=session,
         json={"code": totp(changed["secret"])})
    call("disable", "POST", "/authenticator/disable", user=user, token=session)
    call("status off", "GET", "/authenticator/status", user=user, token=session)
    call("app not configured", "POST", "/verify-authenticator", user=user,
         json={"challengeToken": challenge, "code": "123456"})
    run.journal("journal app", user["id"])


def resets(run: Run):
    clinic = run.clinic("nu")
    user = run.user(clinic, "forgot")
    call = run.call
    session = run.login("before reset", user)["access_token"]
    call("forgot empty", "POST", "/forgot-password", user=user, json={})
    call("forgot bad", "POST", "/forgot-password", user=user, json={"email": "x"})
    call("forgot unknown", "POST", "/forgot-password", user=user,
         json={"email": f"nobody-{run.tag}@example.test"})
    call("forgot", "POST", "/forgot-password", user=user,
         json={"email": f" {user['email'].upper()} "})
    code = run.mail("reset mail", user)
    body = {"email": user["email"], "code": code, "newPassword": "Res3t!Passw0rd"}
    call("reset empty", "POST", "/reset-password", user=user, json={})
    call("reset unknown", "POST", "/reset-password", user=user,
         json={**body, "email": f"nobody-{run.tag}@example.test"})
    call("reset wrong", "POST", "/reset-password", user=user,
         json={**body, "code": "000000" if code != "000000" else "111111"})
    call("reset weak", "POST", "/reset-password", user=user,
         json={**body, "newPassword": "abcdefgh"})
    call("reset reused", "POST", "/reset-password", user=user,
         json={**body, "newPassword": PASSWORD})
    call("reset", "POST", "/reset-password", user=user, json=body)
    call("reset again", "POST", "/reset-password", user=user, json=body)
    call("session ended by reset", "GET", "/me", user=user, token=session)
    run.login("after reset", user, "Res3t!Passw0rd")
    for attempt in range(5):
        call(f"forgot flood {attempt}", "POST", "/forgot-password", user=user,
             json={"email": user["email"]})
    time.sleep(1)
    run.log.append(("reset mails", 0, len(run.sink.wait_for(user["email"], 99, 1))))

    invited = run.user(clinic, "invited")
    link = secrets.token_urlsafe(32)
    run.sql('INSERT INTO otps (code, "userId", "expiresAt", purpose) VALUES (:c, :u, :e,'
            " 'account_setup')", c=hashlib.sha256(link.encode()).hexdigest(), u=invited["id"],
            e=datetime.now() + timedelta(hours=1))
    setup = {"token": link, "newPassword": "S3tup!Passw0rd"}
    call("setup empty", "POST", "/setup-password", user=invited, json={})
    call("setup unknown", "POST", "/setup-password", user=invited,
         json={**setup, "token": "a" * 30})
    call("setup wrong address", "POST", "/setup-password", slug="elsewhere", json=setup)
    call("setup no address", "POST", "/setup-password", json=setup)
    call("setup weak", "POST", "/setup-password", user=invited,
         json={**setup, "newPassword": "abcdefgh"})
    call("setup", "POST", "/setup-password", user=invited, json=setup)
    call("setup used", "POST", "/setup-password", user=invited, json=setup)
    run.login("after setup", invited, "S3tup!Passw0rd")
    run.journal("journal reset", user["id"])
    run.journal("journal setup", invited["id"])

    patient = {"Authorization": "Bearer " + jwt.encode(
        {"sub": str(uuid.uuid4()), "tenantId": clinic["id"], "type": "PATIENT",
         "exp": time.time() + 600}, scenario.SECRET, algorithm="HS256")}
    call("patient has no profile", "GET", "/me", headers=patient, slug=clinic["slug"])
    call("patient has no sessions", "GET", "/sessions", headers=patient, slug=clinic["slug"])


PARTS = (basics, refusals, initial_change, email_codes, authenticator, resets)


def script(client, engine, sink):
    log = []
    for part in PARTS:
        run = Run(client, engine, sink)
        part(run)
        log += run.log
    return log


@pytest.fixture(scope="module")
def sink():
    server = Sink(int(os.environ.get("TEST_SMTP_PORT", "3901")))
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture(scope="module")
def environment():
    with open(os.environ["TEST_RSA_KEY"]) as key:
        values = {
            "RSA_PRIVATE_KEY": key.read(), "MAIL_HOST": "127.0.0.1",
            "MAIL_PORT": os.environ.get("TEST_SMTP_PORT", "3901"),
            "MAIL_FROM_ADDRESS": "noreply@example.test", "MAIL_USERNAME": "",
            "MAIL_PASSWORD": "", "JWT_SECRET": scenario.SECRET,
        }
    with pytest.MonkeyPatch.context() as patch:
        for name, value in values.items():
            patch.setenv(name, value)
        for name in ("MAIL_FORCE_TO", "DEV_SHOW_OTP", "PATIENT_MOBILE_FALLBACK_OTP",
                     "ENFORCE_PRIVILEGED_ROLE_2FA", "TOTP_ENCRYPTION_KEY", "ROOT_DOMAIN"):
            patch.delenv(name, raising=False)
        yield


@pytest.fixture(scope="module")
def results(app, sink, environment):  # noqa: F811
    log = script(TestClient(app, raise_server_exceptions=False), app.state.engine, sink)
    return log, {step: (status, body) for step, status, body in log}


def test_sign_in_and_sessions(results):
    _, steps = results
    assert steps["login"][0] == 200
    assert steps["login"][1]["data"]["access_token"]["jwt"]["ttl"] == 86400
    for name in ("me", "sessions", "sessions sorted", "revoke second", "profile update",
                 "profile created", "logout", "email challenge", "otp right", "trusted device",
                 "enroll", "app right", "change", "reset", "setup", "admin me",
                 "password policy"):
        assert steps[name][0] == 200, (name, steps[name])
    assert steps["login"][1]["message"] == "Login initiated"
    assert steps["admin me"][1]["data"]["userType"] == "ADMIN"


def test_refusals(results):
    _, steps = results
    expected = {
        "wrong password": 401, "me no token": 401, "me foreign clinic": 403, "revoked token": 401,
        "after logout": 401, "locked even when right": 429, "throttle 4": 429,
        "guess 5": 429, "clinic suspended": 401, "challenge is not a session": 401,
        "setup wrong address": 400, "patient has no sessions": 403,
    }
    assert {name: steps[name][0] for name in expected} == expected


def test_matches_nestjs(results, app, sink, environment):  # noqa: F811
    url = os.environ.get("NEST_URL")
    if not url:
        pytest.skip("NEST_URL not set")
    _, ours = results
    with httpx.Client(base_url=url, timeout=60) as client:
        theirs = script(client, app.state.engine, sink)
    assert [step for step, *_ in theirs] == list(ours)
    assert not differences(theirs, ours), differences(theirs, ours)


def test_avatar_upload_stays_in_the_clinic_folder(app, sink, environment, tmp_path,  # noqa: F811
                                                  monkeypatch):
    # Not compared: NestJS would write into its own project folder.
    monkeypatch.chdir(tmp_path)
    run = Run(TestClient(app), app.state.engine, sink)
    clinic = run.clinic("xi")
    user = run.user(clinic, "photo")
    token = run.login("login", user)["access_token"]
    image = "data:image/png;base64," + base64.b64encode(b"first").decode()
    saved = run.call("upload", "POST", "/profile", user=user, token=token,
                     json={"avatar": image})["profile"]["avatar"]
    stored = tmp_path / "public" / clinic["id"] / "uploads" / saved.rsplit("/", 1)[1]
    assert stored.read_bytes() == b"first"
    outside = tmp_path / "public" / "keep.txt"
    outside.write_text("keep")
    run.sql('UPDATE user_profiles SET avatar = :a WHERE "userId" = :u',
            a="/public/uploads/../../keep.txt", u=user["id"])
    run.call("replace", "POST", "/profile", user=user, token=token, json={"avatar": image})
    assert run.log[-1][1] == 200 and outside.exists()


def test_tokens_and_secrets_work_on_both_servers(app, sink, environment):  # noqa: F811
    url = os.environ.get("NEST_URL")
    if not url:
        pytest.skip("NEST_URL not set")
    ours = TestClient(app)
    with httpx.Client(base_url=url, timeout=60) as theirs:
        for first, second in ((ours, theirs), (theirs, ours)):
            run = Run(first, app.state.engine, sink)
            there = Run(second, app.state.engine, sink)
            there.tag = run.tag
            plain = run.user(run.clinic("omicron"), "plain")
            token = run.login("login", plain)["access_token"]
            there.call("me", "GET", "/me", user=plain, token=token)
            assert there.log[-1][1] == 200

            clinic = run.clinic("pi", require2FA=True, allow2FASMS=False)
            user = run.user(clinic, "both")
            challenge = run.login("enroll", user)["challengeToken"]
            started = run.call("start", "POST", "/authenticator-enrollment/start", user=user,
                               json={"challengeToken": challenge})
            there.call("verify", "POST", "/authenticator-enrollment/verify", user=user,
                       json={"challengeToken": started["challengeToken"],
                             "code": totp(started["secret"])})
            assert there.log[-1][1] == 200, there.log[-1]
