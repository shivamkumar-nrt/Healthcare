"""Clinic signup and payment, alone and against NestJS. Setup: see test_auth.py.

No step reaches Razorpay: an order for a priced plan is only asked for while the
clinic has no gateway keys (checked first), and reconcile only without an order
or without keys. Verify and webhook signatures are computed locally.
"""

import hashlib
import hmac
import json
import os
import re
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient

from app.modules.onboarding.service import onboarding_payments_service as payments
from tests import scenario
from tests.harness import differences
from tests.test_auth import Run, environment, sink  # noqa: F401  (shared fixtures)
from tests.test_tax_rates import app  # noqa: F401

pytestmark = pytest.mark.skipif(
    not (os.environ.get("TEST_DATABASE_URL") and os.environ.get("TEST_RSA_KEY")),
    reason="TEST_DATABASE_URL and TEST_RSA_KEY not set",
)

BASE = "/api/v1/onboarding"
PASSWORD = "Passw0rd!x"
KEY_ID, KEY_SECRET, HOOK_SECRET = "rzp_test_local", "local-secret", "local-hook"
_NUMBERS = re.compile(r"(SUB|INV)-\d{4}-\d{6}")


class Signup(Run):
    def clean(self, value, key=""):
        if key in ("resendAvailableAt", "expiresAt") and value:
            return "<time>"
        cleaned = super().clean(value, key)
        if isinstance(cleaned, str):
            cleaned = _NUMBERS.sub(r"\1-<n>", cleaned)
            cleaned = re.sub(r"wait \d+ seconds", "wait <n> seconds", cleaned)
        return cleaned

    def post(self, step, path, body=None, method="POST", headers=None, **kwargs):
        sent = {"x-forwarded-for": f"{self.tag}-{step}", **(headers or {})}
        if body is not None:
            kwargs["json"] = body
        response = self.client.request(method, BASE + path, headers=sent, **kwargs)
        answer = response.json()
        self.log.append((step, response.status_code, self.clean(answer)))
        return answer.get("data") or {}

    def plan(self, name, price, options=(), active=True, features=("administration.settings",)):
        plan = self.one(
            'INSERT INTO plans (name, "basePrice", "isActive", "durationOptions", description,'
            ' "usersLimit") VALUES (:n, :p, :a, CAST(:o AS jsonb), :d, 7)',
            n=f"{name}-{self.tag}", p=price, a=active, o=json.dumps(list(options)),
            d=f"About {name}")
        for slug in features:
            found = self.sql("SELECT id FROM features WHERE slug = :s", s=slug)
            feature = found[0][0] if found else self.one(
                'INSERT INTO features ("featureId", slug, title, category) VALUES (:s, :s, :s, \'Admin\')',
                s=slug)
            self.sql('INSERT INTO plan_features ("planId", "featureId") VALUES (:p, :f)',
                     p=plan, f=feature)
        return plan

    def form(self, name, **changes):
        return {
            "facilityName": f"  {name} Clinic {self.tag} ", "slug": f"{name}-{self.tag}",
            "firstName": "Meera", "lastName": "Iyer",
            "email": f"{name}.owner-{self.tag}@Example.test", "phone": "9876543210",
            "password": PASSWORD, **changes,
        }

    def signup(self, name):
        """A verified clinic: its token, tenant id and verification token."""
        form = self.form(name)
        started = self.post(f"{name} initiate", "/register/initiate", form)
        email = form["email"].lower()
        code = self.mail(f"{name} code", {"email": email})
        done = self.post(f"{name} verify", "/register/verify-email",
                         {"verificationToken": started["verificationToken"], "code": code})
        tenant = str(self.sql("SELECT id FROM tenants WHERE slug = :s", s=form["slug"])[0][0])
        return {"token": done["onboardingToken"], "tenant": tenant, "email": email,
                "verification": started["verificationToken"], "slug": form["slug"],
                "code": code}

    def keys(self, tenant):
        return self.sql('SELECT "razorpayPublishableKey", "razorpaySecretKey" FROM'
                        ' payment_gateway_settings WHERE "tenantId" = :t', t=tenant)

    def set_keys(self, tenant, order=None):
        self.sql('UPDATE payment_gateway_settings SET "razorpayPublishableKey" = :k,'
                 ' "razorpaySecretKey" = :s, "razorpayWebhookSecret" = :h WHERE "tenantId" = :t',
                 k=KEY_ID, s=KEY_SECRET, h=HOOK_SECRET, t=tenant)
        if order:
            self.sql("UPDATE onboarding_registrations SET \"paymentProviderOrderId\" = :o,"
                     ' "paymentAmountPaise" = 283200 WHERE "tenantId" = :t', o=order, t=tenant)

    def state(self, step, tenant):
        self.rows(f"{step} tenant", 'SELECT status, "planId" IS NOT NULL, name, type FROM tenants'
                                    " WHERE id = :t", t=tenant)
        self.rows(
            f"{step} registration",
            'SELECT "paymentStatus", "paymentRecoveryStatus", "paymentFailureReason",'
            ' "paymentProviderPaymentId", "selectedDurationMonths",'
            ' "selectedPricePerMonth"::text, "selectedSubtotalAmount"::text,'
            ' "selectedTaxAmount"::text, "selectedTotalAmount"::text, "selectedCurrency",'
            ' "paymentVerifiedAt" IS NOT NULL FROM onboarding_registrations'
            ' WHERE "tenantId" = :t', t=tenant)
        self.rows(
            f"{step} subscription",
            'SELECT status, "paymentStatus", "durationMonths", "billingCycle",'
            ' "totalAmount"::text, currency, "paymentProvider", "paymentMethod",'
            ' "gatewaySignature" IS NULL, "endDate" > "startDate" + interval \'27 days\','
            " \"entitlementSnapshot\"->'featureSlugs', \"entitlementSnapshot\"->'usersLimit'"
            ' FROM subscriptions WHERE "tenantId" = :t', t=tenant)
        self.rows(f"{step} invoice", 'SELECT split_part(description, \'-\', 1), amount::text,'
                                     ' status FROM subscription_invoices WHERE "tenantId" = :t',
                  t=tenant)
        self.rows(
            f"{step} notices",
            'SELECT n.title, n.message, n."entityType", n.type, n."actionUrl", count(*)'
            ' FROM notifications n WHERE n."tenantId" = :t OR n."entityId" = :t'
            ' OR n."entityId" IN (SELECT id::text FROM subscriptions WHERE "tenantId" = :tid)'
            " GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 5", t=tenant, tid=tenant)

    def clinic_rows(self, tenant):
        self.rows("clinic branch", 'SELECT name, type, country, email, phone, "managerName",'
                                   ' "managerEmail", "isPrimary", "isActive", code FROM branches'
                                   ' WHERE "tenantId" = :t', t=tenant)
        self.rows("clinic profile", 'SELECT industry, country, "billingEmail", notes FROM'
                                    ' tenant_profiles WHERE "tenantId" = :t', t=tenant)
        self.rows("clinic gateway", 'SELECT "razorpayEnabled", "razorpayTestMode",'
                                    ' "razorpayPublishableKey", "defaultCurrency" FROM'
                                    ' payment_gateway_settings WHERE "tenantId" = :t', t=tenant)
        self.rows(
            "clinic roles",
            'SELECT r.name, r.description, r.scope, r."isPrimary", count(p.id),'
            " md5(coalesce(string_agg(p.slug, ',' ORDER BY p.slug), '')) FROM roles r"
            ' LEFT JOIN role_permissions rp ON rp."roleId" = r.id LEFT JOIN permissions p'
            ' ON p.id = rp."permissionId" WHERE r."tenantId" = :t GROUP BY r.id ORDER BY r.name',
            t=tenant)
        self.rows(
            "clinic owner",
            'SELECT u.email, u."userType"::text, u."isActive", u."mustChangePassword",'
            ' u."isTenantOwner", r.name, p."firstName", p."lastName", p."phoneNumber",'
            " left(u.password, 30) FROM users u JOIN roles r ON r.id = u.\"roleId\""
            ' JOIN user_profiles p ON p."userId" = u.id WHERE u."tenantId" = :t', t=tenant)
        for table in ("system_diagnosis_master", "system_chief_complaint_master",
                      "system_symptom_master", "system_allergy_master",
                      "system_pre_op_checklist_master", "system_post_op_instruction_master"):
            self.rows(f"masters {table}", f'SELECT count(*) > 0, bool_and("isActive") FROM {table}')

    def director(self, clinic, **claims):
        user = str(self.sql('SELECT id FROM users WHERE "tenantId" = :t', t=clinic["tenant"])[0][0])
        payload = {"sub": user, "tenantId": clinic["tenant"], "type": "TENANT",
                   "email": clinic["email"], "exp": datetime.now().timestamp() + 600, **claims}
        return {"Authorization": f"Bearer {jwt.encode(payload, scenario.SECRET, 'HS256')}",
                "x-tenant-subdomain": clinic["slug"]}

    def hook(self, step, body, secret=HOOK_SECRET, slug=None, signature=None):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        signature = signature or hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
        headers = {"content-type": "application/json", "x-razorpay-signature": signature}
        if slug:
            headers["x-tenant-subdomain"] = slug
        self.post(step, "/payment/webhook/razorpay", headers=headers, content=raw)


def signature_for(order, payment):
    return hmac.new(KEY_SECRET.encode(), f"{order}|{payment}".encode(), hashlib.sha256).hexdigest()


def registering(run: Signup):
    post = run.post
    for path in ("/register/initiate", "/register/resend-code", "/register/session",
                 "/register/verify-email", "/resume", "/select-plan", "/payment/complete",
                 "/payment/create-order", "/payment/status", "/payment/checkout-state",
                 "/payment/verify"):
        post(f"empty {path}", path, {})
        post(f"unknown field {path}", path, {"nope": 1})
    post("types initiate", "/register/initiate",
         {"facilityName": 1, "slug": 2, "firstName": 3, "lastName": 4, "email": 5, "phone": 6,
          "password": 7})
    post("short values", "/register/initiate",
         run.form("s", facilityName="a", slug="A_", firstName="", phone="123", password="x"))
    post("long values", "/register/initiate",
         run.form("s", facilityName="a" * 121, slug="a" * 61, password="x" * 129))
    post("reserved", "/register/initiate", run.form("r", slug="admin"))
    post("weak password", "/register/initiate", run.form("r", password="alllowercase1"))
    post("plan types", "/select-plan",
         {"onboardingToken": "x", "planId": "1", "durationMonths": 0.5})
    post("order types", "/payment/create-order",
         {"onboardingToken": "x", "planId": 1, "durationMonths": "2"})
    post("state types", "/payment/checkout-state",
         {"onboardingToken": "x", "status": "paid", "reason": "a" * 256})
    post("verify types", "/payment/verify",
         {"onboardingToken": "x", "razorpayOrderId": "a", "razorpayPaymentId": 1,
          "razorpaySignature": "short", "paymentMethod": "a"})

    post("bad token", "/resume", {"onboardingToken": "nonsense"})
    foreign = jwt.encode({"sub": "x", "exp": datetime.now().timestamp() + 60}, scenario.SECRET)
    post("wrong purpose", "/payment/status", {"onboardingToken": foreign})
    for path in ("/register/session", "/register/resend-code"):
        post(f"no session {path}", path, {"verificationToken": "none"})
    post("no session verify", "/register/verify-email",
         {"verificationToken": "none", "code": "123456"})
    post("bad code shape", "/register/verify-email", {"verificationToken": "n", "code": "12"})

    form = run.form("main")
    email = form["email"].lower()
    started = post("initiate", "/register/initiate", form)
    token = started["verificationToken"]
    run.mail("code 1", {"email": email})
    post("resend too soon", "/register/resend-code", {"verificationToken": token})
    post("session pending", "/register/session", {"verificationToken": token})
    post("same slug other email", "/register/initiate",
         run.form("main", email=f"else-{run.tag}@example.test"))
    run.mail("code 2", {"email": f"else-{run.tag}@example.test"})
    post("back again", "/register/initiate", form)
    code = run.mail("code 3", {"email": email}, 2)
    session = post("session again", "/register/session", {"verificationToken": token})
    assert not session
    token = run.sql("SELECT \"verificationToken\" FROM onboarding_registrations WHERE email = :e",
                    e=email)[0][0]

    wrong = {"verificationToken": token, "code": "000000"}
    post("wrong code", "/register/verify-email", wrong)
    run.sql('UPDATE onboarding_registrations SET "verificationCodeExpiresAt" = :x'
            ' WHERE email = :e', x=datetime.now() - timedelta(seconds=1), e=email)
    post("expired", "/register/verify-email", {**wrong, "code": code})
    run.sql('UPDATE onboarding_registrations SET "verificationCodeExpiresAt" = :x'
            ' WHERE email = :e', x=datetime.now() + timedelta(minutes=9), e=email)
    post("resend", "/register/resend-code", {"verificationToken": token})
    code = run.mail("code 4", {"email": email}, 3)
    for attempt in range(1, 7):
        post(f"guess {attempt}", "/register/verify-email", wrong)
    post("right but retired", "/register/verify-email", {**wrong, "code": code})
    run.sql('UPDATE onboarding_registrations SET "verificationCode" = \'123456\','
            ' "verificationCodeExpiresAt" = :x WHERE email = :e',
            x=datetime.now() + timedelta(minutes=9), e=email)
    post("unhashed code", "/register/verify-email", wrong)
    post("resend after retire", "/register/resend-code", {"verificationToken": token})
    code = run.mail("code 5", {"email": email}, 4)

    done = post("verify", "/register/verify-email", {"verificationToken": token, "code": code})
    onboarding = done["onboardingToken"]
    tenant = str(run.sql("SELECT id FROM tenants WHERE slug = :s", s=form["slug"])[0][0])
    run.clinic_rows(tenant)
    run.state("verified", tenant)
    post("verify twice", "/register/verify-email", {"verificationToken": token, "code": code})
    post("resend verified", "/register/resend-code", {"verificationToken": token})
    post("session verified", "/register/session", {"verificationToken": token})
    post("initiate again", "/register/initiate", run.form("main", email=f"new-{run.tag}@example.test"))
    post("initiate same email", "/register/initiate", run.form("x", email=email))
    other = run.form("third")
    other_started = post("same email is fine for staff", "/register/initiate",
                         {**other, "email": f"third-{run.tag}@example.test"})
    assert other_started
    run.mail("code third", {"email": f"third-{run.tag}@example.test"})
    run.sql('UPDATE tenants SET "deletedAt" = now() WHERE id = :t', t=tenant)
    post("deleted clinic", "/register/initiate", form)
    post("deleted slug", "/register/initiate",
         run.form("main", email=f"d-{run.tag}@example.test"))
    run.sql('UPDATE tenants SET "deletedAt" = NULL WHERE id = :t', t=tenant)
    return {"token": onboarding, "tenant": tenant, "email": email, "slug": form["slug"]}


def paying(run: Signup, clinic: dict):
    post = run.post
    token = {"onboardingToken": clinic["token"]}
    paid = run.plan("paid", 1500, [{"durationMonths": 2, "pricePerMonth": 1200},
                                   {"durationMonths": 12, "pricePerMonth": 999.99}])
    free = run.plan("free", 0)
    off = run.plan("off", 10, active=False)

    post("resume at plan", "/resume", token)
    post("status at plan", "/payment/status", token)
    post("complete without plan", "/payment/complete", {**token, "paymentMethod": "card"})
    post("order without plan", "/payment/create-order", token)
    post("verify without plan", "/payment/verify",
         {**token, "razorpayOrderId": "order_1", "razorpayPaymentId": "pay_01",
          "razorpaySignature": "0" * 64})
    post("inactive plan", "/select-plan", {**token, "planId": off, "durationMonths": 1})
    post("huge months is not a plan", "/select-plan",
         {**token, "planId": clinic["tenant"], "durationMonths": 1})
    post("select base price", "/select-plan", {**token, "planId": paid, "durationMonths": 3})
    run.state("base price", clinic["tenant"])
    post("select option", "/select-plan", {**token, "planId": paid, "durationMonths": 12})
    run.state("selected", clinic["tenant"])
    post("resume at payment", "/resume", token)
    post("cancelled", "/payment/checkout-state", {**token, "status": "cancelled"})
    post("failed", "/payment/checkout-state",
         {**token, "status": "failed", "reason": "  card declined "})
    run.state("failed", clinic["tenant"])
    post("complete unpaid", "/payment/complete", {**token, "paymentMethod": " upi "})

    assert run.keys(clinic["tenant"]) == [["", ""]], "gateway keys present: would call Razorpay"
    post("order no keys", "/payment/create-order",
         {**token, "planId": paid, "durationMonths": 2})
    run.state("no keys", clinic["tenant"])
    payment = {"razorpayOrderId": "order_1", "razorpayPaymentId": "pay_01",
               "razorpaySignature": "0" * 64}
    post("verify no order", "/payment/verify", {**token, **payment})

    order, payment_id = f"order_{run.tag}", f"pay_{run.tag}"
    run.set_keys(clinic["tenant"], order)
    post("verify other order", "/payment/verify", {**token, **payment})
    post("verify bad signature", "/payment/verify",
         {**token, **payment, "razorpayOrderId": order})
    run.state("bad signature", clinic["tenant"])
    good = {**token, "razorpayOrderId": f" {order} ", "razorpayPaymentId": payment_id,
            "razorpaySignature": signature_for(order, payment_id), "paymentMethod": " card "}
    post("pay", "/payment/verify", good)
    run.state("paid", clinic["tenant"])
    post("pay again", "/payment/verify", good)
    post("status paid", "/payment/status", token)
    post("resume paid", "/resume", token)
    post("complete paid", "/payment/complete", {**token, "paymentMethod": "card"})
    post("order when paid", "/payment/create-order", token)
    post("state when paid", "/payment/checkout-state", {**token, "status": "failed"})
    post("reselect when paid", "/select-plan", {**token, "planId": free, "durationMonths": 1})
    run.state("reselected", clinic["tenant"])
    return paid, free


def free_and_webhook(run: Signup, paid: str, free: str):
    post = run.post
    zero = run.signup("zero")
    token = {"onboardingToken": zero["token"]}
    post("free order", "/payment/create-order", {**token, "planId": free, "durationMonths": 1})
    run.state("free", zero["tenant"])
    post("free again", "/payment/create-order", token)

    hooked = run.signup("hook")
    token = {"onboardingToken": hooked["token"]}
    post("hook select", "/select-plan", {**token, "planId": paid, "durationMonths": 2})
    order = f"order_h{run.tag}"
    run.set_keys(hooked["tenant"], order)

    def event(name, order_id=order, payment_id=f"pay_h{run.tag}"):
        return {"event": name, "payload": {"payment": {"entity": {
            "id": payment_id, "order_id": order_id, "method": "upi", "status": "x"}}}}

    slug = hooked["slug"]
    run.hook("hook bad signature", event("payment.failed"), slug=slug, signature="bad")
    run.hook("hook unknown clinic", event("payment.failed"), slug=f"none-{run.tag}")
    run.hook("hook no order", {"event": "payment.failed"}, slug=slug)
    run.hook("hook other order", event("payment.failed", "order_nobody"), slug=slug)
    other = run.signup("other")
    run.set_keys(other["tenant"])
    run.hook("hook wrong clinic", event("payment.failed"), slug=other["slug"])
    run.sql('UPDATE payment_gateway_settings SET "razorpayPublishableKey" = \'\','
            ' "razorpaySecretKey" = \'\' WHERE "tenantId" = :t', t=other["tenant"])
    run.hook("hook ignored", event("refund.created"), slug=slug)
    for name in ("payment.failed", "payment.authorized"):
        run.hook(f"hook {name}", event(name), slug=slug)
        run.state(f"after {name}", hooked["tenant"])
    post("status in review", "/payment/status", token)
    run.hook("hook captured", event("payment.captured"), slug=slug)
    run.state("after captured", hooked["tenant"])
    run.hook("hook paid twice", event("order.paid"), slug=slug)
    run.state("after order.paid", hooked["tenant"])
    return other


def signed_in(run: Signup, paid: str, free: str, clinic: dict):
    post = run.post
    owner = run.director(clinic)

    def session(step, path, body=None, method="POST"):
        return post(f"session: {step}", f"/payment/session/{path}", body, method=method,
                    headers=owner)

    session("status before plan", "status", method="GET")
    session("reconcile before plan", "reconcile")
    # A clinic reaches its session routes only once it is waiting on payment.
    post("session clinic picks a plan", "/select-plan",
         {"onboardingToken": clinic["token"], "planId": paid, "durationMonths": 3})
    session("status with plan", "status", method="GET")
    for method, path in (("GET", "status"), ("POST", "create-order"), ("POST", "verify"),
                         ("POST", "reconcile")):
        post(f"anonymous {path}", f"/payment/session/{path}", method=method)
        clerk = run.clinic("clerk" + path.replace("-", ""))
        user = run.user(clerk, "clerk" + path.replace("-", ""))
        payload = {"sub": user["id"], "tenantId": clerk["id"], "type": "TENANT",
                   "email": user["email"], "exp": datetime.now().timestamp() + 600}
        headers = {"Authorization": f"Bearer {jwt.encode(payload, scenario.SECRET, 'HS256')}",
                   "x-tenant-subdomain": clerk["slug"]}
        post(f"no permission {path}", f"/payment/session/{path}", method=method, headers=headers)
        post(f"foreign {path}", f"/payment/session/{path}", method=method,
             headers={**owner, "x-tenant-subdomain": clerk["slug"]})

    session("order types", "create-order",
            {"planId": 1, "durationMonths": 0, "paymentMethod": 1, "x": 1})
    session("verify types", "verify", {})
    session("order choose plan", "create-order", {"planId": paid, "durationMonths": 2,
                                                  "paymentMethod": "card"})
    run.state("session selected", clinic["tenant"])
    session("status", "status", method="GET")
    session("reconcile no order", "reconcile")
    session("verify no order", "verify", {"razorpayOrderId": "order_1",
                                          "razorpayPaymentId": "pay_01",
                                          "razorpaySignature": "0" * 64})
    order = f"order_s{run.tag}"
    run.sql("UPDATE onboarding_registrations SET \"paymentProviderOrderId\" = :o,"
            ' "paymentAmountPaise" = 100, "paymentStatus" = \'verification_pending\''
            ' WHERE "tenantId" = :t', o=order, t=clinic["tenant"])
    assert run.keys(clinic["tenant"]) == [["", ""]], "gateway keys present: would call Razorpay"
    session("plan locked", "create-order", {"planId": free, "durationMonths": 1})
    session("reconcile no keys", "reconcile")
    run.set_keys(clinic["tenant"])
    session("session verify", "verify", {
        "razorpayOrderId": order, "razorpayPaymentId": f"pay_s{run.tag}",
        "razorpaySignature": signature_for(order, f"pay_s{run.tag}")})
    run.state("session paid", clinic["tenant"])
    session("status paid", "status", method="GET")
    session("order paid", "create-order", {})

    bare = run.clinic("bare")
    bare_owner = run.user(bare, "owner")
    role = run.one('INSERT INTO roles (name, "tenantId") VALUES (\'Director\', :t)', t=bare["id"])
    run.sql('UPDATE users SET "roleId" = :r WHERE id = :u', r=role, u=bare_owner["id"])
    for action in ("read", "update"):
        run.sql('INSERT INTO role_permissions ("roleId", "permissionId") SELECT :r, id FROM'
                " permissions WHERE slug = :s", r=role, s=f"tenant:onboarding:{action}")
    payload = {"sub": bare_owner["id"], "tenantId": bare["id"], "type": "TENANT",
               "email": bare_owner["email"], "exp": datetime.now().timestamp() + 600}
    headers = {"Authorization": f"Bearer {jwt.encode(payload, scenario.SECRET, 'HS256')}",
               "x-tenant-subdomain": bare["slug"]}
    for method, path in (("GET", "status"), ("POST", "create-order"), ("POST", "reconcile")):
        post(f"never signed up {path}", f"/payment/session/{path}", method=method,
             headers=headers)


def seed_permissions(run: Signup):
    """The full tenant catalogue, so the role matrix is compared on every permission."""
    catalogue = json.loads(Path("app/data/permissions.json").read_text(encoding="utf-8"))
    for slug, entry in catalogue["permissions"].items():
        if entry["user"] == "tenant":
            run.sql('INSERT INTO permissions (slug, permission, "user", feature) SELECT :s, :a,'
                    " 'tenant', :f WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE slug = :s)",
                    s=slug, a=entry["permission"], f=entry["feature"])


def script(client, engine, mailbox):
    run = Signup(client, engine, mailbox)
    seed_permissions(run)
    main = registering(run)
    paid, free = paying(run, main)
    other = free_and_webhook(run, paid, free)
    signed_in(run, paid, free, other)
    return run.log


@pytest.fixture(scope="module")
def ours(app, sink, environment):  # noqa: F811
    def no_razorpay(*args, **kwargs):
        raise AssertionError("a test reached for Razorpay")

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(payments, "_razorpay", no_razorpay)
        for name in ("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY",
                     "DEFAULT_TENANT_RAZORPAY_SECRET_KEY"):
            patch.delenv(name, raising=False)
        client = TestClient(app, raise_server_exceptions=False)
        return script(client, app.state.engine, sink)


def test_signup_to_active_clinic(ours):
    seen = {step: (status, body) for step, status, body in ours}
    assert len(seen) == len(ours), "step names must be unique"
    assert seen["session: status before plan"][0] == 401
    for step in ("verify", "select option", "free order", "hook captured", "session: status paid",
                 "session: session verify"):
        assert seen[step][0] == 200, (step, seen[step])
    assert seen["free order"][1]["data"]["activated"] is True
    assert seen["paid tenant"][1][0][0] == "active"
    assert seen["session paid tenant"][1][0][0] == "active"
    assert not [item for item in ours if item[1] >= 500]


def test_matches_nestjs(ours, app, sink, environment):  # noqa: F811
    url = os.environ.get("NEST_URL")
    if not url:
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=url, timeout=60) as client:
        theirs = script(client, app.state.engine, sink)
    mine = {step: (status, body) for step, status, body in ours}
    assert [step for step, *_ in theirs] == [step for step, *_ in ours]
    report = differences(theirs, mine)
    assert not report, report


def test_orders_reconcile_and_notice_emails(app, sink, environment, monkeypatch):  # noqa: F811
    """FastAPI only, with Razorpay faked: NestJS would call the real service."""
    calls = []

    def fake(url, key_id, secret, body, timeout):
        calls.append((url, key_id, body))
        if body:
            return {"id": f"order_f{run.tag}", "amount": body["amount"], "currency": "INR"}
        return {"items": [{"id": f"pay_f{run.tag}", "order_id": f"order_f{run.tag}",
                           "method": "upi", "status": status}]}

    monkeypatch.setattr(payments, "_razorpay", fake)
    run = Signup(TestClient(app, raise_server_exceptions=False), app.state.engine, sink)
    seed_permissions(run)
    clinic = run.signup("fake")
    token = {"onboardingToken": clinic["token"]}
    plan = run.plan("fake", 100)
    run.set_keys(clinic["tenant"])
    order = run.post("order", "/payment/create-order",
                     {**token, "planId": plan, "durationMonths": 3})
    assert order["requiresPayment"] is True and order["amount"] == 35400
    assert calls[-1][2]["receipt"].startswith(f"onb-{clinic['tenant'][:8]}-")

    status = "authorized"
    owner = run.director({**clinic})
    held = run.post("authorised", "/payment/session/reconcile", headers=owner)
    assert (held["paymentStatus"], held["tenantStatus"]) == (
        "verification_pending", "payment_review")

    run.sql('INSERT INTO notification_settings ("tenantId", "channelEnabled", email,'
            ' "emailPassword") VALUES (:t, \'{"email": true}\', CAST(:e AS jsonb), \'x\')',
            t=clinic["tenant"], e=json.dumps({"smtpHost": "127.0.0.1", "username": "",
                                             "smtpPort": int(os.environ["TEST_SMTP_PORT"])}))
    status = "captured"
    paid = run.post("captured", "/payment/session/reconcile", headers=owner)
    assert paid["canAccessTenant"] and paid["paymentRecoveryStatus"] == "reconciled"
    mails = sink.wait_for(clinic["email"], 2)
    assert [str(m["subject"]) for m in mails][-1] == "Invoice Payment Received"
    assert run.sql('SELECT channel, status FROM communication_logs WHERE "tenantId" = :t',
                   t=clinic["tenant"]) == [["email", "SENT"]]
