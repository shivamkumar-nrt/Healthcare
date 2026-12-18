"""Settings screens, alone and against NestJS. Image uploads run against FastAPI only:
NestJS would write them into its own (read-only) public folder."""

import base64
import os
import shutil
import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.secret_crypto import decrypt_secret, encrypt_secret
from app.core.storage import public_dir
from tests import scenario
from tests.harness import Recorder, differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401

BOTH = ("read", "update")


def clinic_with(engine) -> dict:
    clinic = scenario.seed(
        engine, features=("administration.settings", "administration.notifications"))
    grant(engine, clinic, {f"settings.{name}": BOTH for name in
                           ("general", "branding", "security", "menu-visibility")})
    clinic["users"]["director"] = clinic["users"]["editor"]
    return clinic


def journal(call, engine, clinic, names):
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "tenantId" = :t ORDER BY "createdAt"', t=clinic["tenant"])))


def profile(call, clinic):
    public = {"x-tenant-subdomain": clinic["slug"]}
    for area in ("general", "branding"):
        call(f"{area} public before", "GET", f"/{area}/public", who=public)
    call("general get", "GET", "/general")
    call("branding get", "GET", "/branding")
    for label, body in {
        "types": {"clinicName": 1, "tagline": [], "description": 2, "primaryColor": "red",
                  "secondaryColor": 1, "accentColor": "", "logoUrl": 1, "faviconUrl": True,
                  "phoneNumber": 1, "emailAddress": "x", "website": "example.com",
                  "timezone": 1, "language": 1, "currency": 1, "dateFormat": 1, "x": 1},
        "phone": {"phoneNumber": "123", "website": "http://localhost"},
        "null": {"clinicName": None},
        "null colour": {"primaryColor": None},
        "long currency": {"currency": "ABCDEFGHIJ"},
    }.items():
        call(f"general {label}", "PATCH", "/general", json=body)
    call("general update", "PATCH", "/general", json={
        "clinicName": "  City Care ", "tagline": " t ", "description": "  ", "primaryColor": "#AbC",
        "secondaryColor": "123456", "accentColor": "#12345678", "phoneNumber": " 98765 43210 ",
        "emailAddress": "Info@Example.COM", "website": "https://example.co.in/x",
        "timezone": " UTC ", "language": " hi ", "currency": " usd ", "dateFormat": " DD ",
        "logoUrl": "https://cdn.example.com/l.png", "faviconUrl": ""})
    call("general empty", "PATCH", "/general", json={})
    call("general null logo", "PATCH", "/general", json={"logoUrl": None})
    for label, body in {
        "types": {"primaryColor": "zz", "appName": 1, "supportEmail": 1, "currencySymbol": 5},
        "symbol long": {"currencySymbol": "123456789"},
        "symbol short": {"currencySymbol": ""},
        "null": {"appName": None},
    }.items():
        call(f"branding {label}", "PATCH", "/branding", json=body)
    call("branding empty", "PATCH", "/branding", json={})
    call("branding update", "PATCH", "/branding", json={
        "appName": "Care", "description": "About us", "logoUrl": "", "metaDescription": None,
        "currencySymbol": "Rs"})
    call("branding after", "GET", "/branding")
    for area in ("general", "branding"):
        call(f"{area} public", "GET", f"/{area}/public", who=public)
        call(f"{area} public unknown", "GET", f"/{area}/public",
             who={"x-tenant-subdomain": f"no-{uuid.uuid4().hex}"})
        call(f"{area} forbidden", "GET", f"/{area}", who="nobody")
        call(f"{area} reader", "PATCH", f"/{area}", who="reader", json={})


def security(call):
    call("security get", "GET", "/security")
    for label, body in {
        "types": {"minPasswordLength": "x", "requireUppercase": 1, "allowedSpecialChars": 1,
                  "passwordExpirationDays": 0, "preventPasswordReuseCount": 25,
                  "rememberDeviceDays": 1.5, "require2FA": "yes", "x": 1},
        "bounds": {"minPasswordLength": 5, "rememberDeviceDays": 366},
        "null": {"minPasswordLength": None},
        "null flag": {"requireNumbers": None},
        "2fa alone": {"require2FA": True},
        "2fa none": {"require2FA": True, "allow2FAApp": False, "allow2FASMS": False},
        "chars alone": {"requireSpecialChars": True},
        "chars blank": {"requireSpecialChars": True, "allowedSpecialChars": "  "},
    }.items():
        call(f"security {label}", "PATCH", "/security", json=body)
    call("security empty", "PATCH", "/security", json={})
    call("security update", "PATCH", "/security", json={
        "minPasswordLength": "12", "passwordExpirationDays": "90", "allow2FAEmail": True,
        "require2FA": False})
    call("security expiry off", "PATCH", "/security", json={"passwordExpirationDays": None})
    call("security second", "PATCH", "/security", json={"rememberDeviceDays": 7})
    call("security after", "GET", "/security")
    call("security forbidden", "GET", "/security", who="nobody")


def layout(call):
    call("layout get", "GET", "/consultation-layout")
    for label, body in {
        "missing": {}, "scalar": {"sections": "x"},
        "template": {"sections": {}, "printTemplate": "x"},
        "unknown": {"sections": {"zzz": {}}},
        "state": {"sections": {"notes": 1}},
        "flags": {"sections": {"notes": {"enabled": True}}},
        "print flag": {"sections": {"notes": {"enabled": True, "defaultOpen": True,
                                              "showInPrint": 1}}},
        "order": {"sections": {"notes": {"enabled": True, "defaultOpen": True, "order": "1"}}},
        "null template": {"sections": {}, "printTemplate": None},
    }.items():
        call(f"layout {label}", "PATCH", "/consultation-layout", json=body)
    call("layout update", "PATCH", "/consultation-layout", json={
        "printTemplate": "bold", "sections": {
            "procedures": {"enabled": False, "defaultOpen": False, "order": -1, "extra": 1},
            "notes": {"enabled": True, "defaultOpen": False, "showInPrint": False, "order": 0}}})
    call("layout after", "GET", "/consultation-layout")
    call("layout reader", "GET", "/consultation-layout", who="reader")
    call("layout forbidden", "PATCH", "/consultation-layout", who="reader", json={"sections": {}})


def appearance(call, engine, clinic):
    public = {"x-tenant-subdomain": clinic["slug"]}
    call("appearance public before", "GET", "/appearance/public", who=public)
    call("appearance me first", "GET", "/appearance/me")
    call("appearance get", "GET", "/appearance")
    doctor = clinic["users"]["reader"]
    stranger = str(uuid.uuid4())
    for label, body in {
        "types": {"typography": {"fontFamily": "x", "headingWeight": 350, "bodyWeight": "400",
                                 "baseFontSize": 12, "radius": 1.5, "density": "x", "z": 1},
                  "calendarColors": {"cardColorBy": "x", "category": [], "status": 1,
                                     "visitNature": "a", "doctor": 1, "room": []}, "y": 1},
        "scalar": {"typography": "x", "calendarColors": 5},
        "null font": {"typography": {"fontFamily": None}},
        "null density": {"typography": {"density": None}},
        "null weight": {"typography": {"bodyWeight": None}},
        "null source": {"calendarColors": {"cardColorBy": None}},
        "category key": {"calendarColors": {"category": {"X": "#fff"}}},
        "category colour": {"calendarColors": {"category": {"OPD": "red"}}},
        "status key": {"calendarColors": {"status": {"Gone": None}}},
        "nature colour": {"calendarColors": {"visitNature": {"Follow-up": 1}}},
        "doctor key": {"calendarColors": {"doctor": {"abc": "#fff"}}},
        "doctor colour": {"calendarColors": {"doctor": {doctor: "x"}}},
        "doctor stranger": {"calendarColors": {"doctor": {stranger: "#fff"}}},
        "room stranger": {"calendarColors": {"room": {stranger: "#fff"}}},
    }.items():
        call(f"appearance {label}", "PATCH", "/appearance", json=body)
    call("appearance empty", "PATCH", "/appearance", json={})
    call("appearance update", "PATCH", "/appearance", json={
        "typography": {"fontFamily": "inter", "baseFontSize": 14.0, "radius": None},
        "calendarColors": {"cardColorBy": "doctor", "category": {"OPD": " #FFF "},
                           "status": {"Waiting": ""}, "doctor": {doctor.upper(): "#ABCDEF"}}})
    call("appearance second", "PATCH", "/appearance", json={
        "calendarColors": {"category": {"Surgery": "#123"}}})
    call("appearance public", "GET", "/appearance/public", who=public)
    call("appearance public unknown", "GET", "/appearance/public",
         who={"x-tenant-subdomain": f"no-{uuid.uuid4().hex}"})
    call("appearance remove doctor", "PATCH", "/appearance",
         json={"calendarColors": {"doctor": {doctor: None}}})
    for label, body in {"missing": {}, "low": {"fontScale": 84}, "high": {"fontScale": 131},
                        "half": {"fontScale": 100.5}, "extra": {"fontScale": 100, "x": 1}}.items():
        call(f"appearance me {label}", "PATCH", "/appearance/me", json=body)
    call("appearance me set", "PATCH", "/appearance/me", json={"fontScale": 130})
    call("appearance me again", "PATCH", "/appearance/me", json={"fontScale": 85}, who="nobody")
    call("appearance me get", "GET", "/appearance/me")
    call("appearance forbidden", "PATCH", "/appearance", who="reader", json={})


def menus(call, engine, clinic):
    with engine.begin() as c:
        role = str(c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                             {"u": clinic["users"]["editor"]}).scalar())
    call("menu get", "GET", "/menu-visibility")
    call("menu roles", "GET", "/menu-visibility/roles")
    call("menu me empty", "GET", "/menu-visibility/me", who="nobody")
    put = f"/menu-visibility/roles/{role}"
    for label, body in {
        "missing": {}, "scalar": {"hiddenItems": "a"}, "items": {"hiddenItems": [1]},
        "long": {"hiddenItems": ["a" * 121]}, "unknown": {"hiddenItems": ["zz"]},
        "locked": {"hiddenItems": ["administration"]},
    }.items():
        call(f"menu {label}", "PUT", put, json=body)
    call("menu bad role", "PUT", "/menu-visibility/roles/abc", json={"hiddenItems": []})
    call("menu both bad", "PUT", "/menu-visibility/roles/abc", json={})
    call("menu missing role", "PUT", f"/menu-visibility/roles/{uuid.uuid4()}",
         json={"hiddenItems": []})
    call("menu set", "PUT", put, json={"hiddenItems": [" reports ", "opd", "reports"]})
    call("menu me", "GET", "/menu-visibility/me")
    call("menu after", "GET", "/menu-visibility")
    call("menu clear", "PUT", put, json={"hiddenItems": []})
    call("menu forbidden", "GET", "/menu-visibility", who="reader")


def run(client, engine):
    clinic = clinic_with(engine)
    call = Recorder(client, "/api/v1/settings", clinic)
    profile(call, clinic)
    security(call)
    layout(call)
    appearance(call, engine, clinic)
    menus(call, engine, clinic)
    names = {clinic["slug"].removeprefix("clinic-"): "<clinic>"}
    journal(call, engine, clinic, names)
    return [(s, code, scrub(body, names)) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_settings(results):
    for step in ("general get", "general update", "general public", "branding get",
                 "branding update", "branding public", "security get", "security update",
                 "layout get", "layout update", "appearance get", "appearance update",
                 "appearance public", "appearance me set", "menu get", "menu set", "menu me"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("general forbidden", "branding forbidden", "security forbidden",
                 "layout forbidden", "appearance forbidden", "menu forbidden"):
        assert results[step][0] == 403, (step, results[step])


def test_image_upload(app):  # noqa: F811
    engine = app.state.engine
    clinic = clinic_with(engine)
    call = Recorder(TestClient(app, raise_server_exceptions=False), "/api/v1/settings", clinic)
    folder = public_dir() / clinic["tenant"]
    try:
        image = "data:image/svg+xml;base64," + base64.b64encode(b"<svg/>").decode()
        first = call("logo", "PATCH", "/general", json={"logoUrl": image})["data"]["logoUrl"]
        assert first.startswith("/public/uploads/") and first.endswith(".svg")
        assert (folder / "uploads" / first.rsplit("/", 1)[1]).read_bytes() == b"<svg/>"
        png = "data:image/png;base64," + base64.b64encode(b"png").decode()
        second = call("replace", "PATCH", "/branding", json={"logoUrl": png})["data"]["logoUrl"]
        assert second.endswith(".png")
        assert not (folder / "uploads" / first.rsplit("/", 1)[1]).exists()
        call("remove", "PATCH", "/general", json={"logoUrl": ""})
        assert not (folder / "uploads" / second.rsplit("/", 1)[1]).exists()
        call("broken", "PATCH", "/general", json={"logoUrl": "data:image/png;x"})
        assert call.log[-1][1] == 500
    finally:
        shutil.rmtree(folder, ignore_errors=True)


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def gateway(call, admin_call):
    call("gateway get", "GET", "/payment-gateway")
    for label, body in {
        "types": {"razorpayEnabled": 1, "razorpayPublishableKey": 1, "razorpaySecretKey": "s" * 256,
                  "defaultCurrency": "inr", "statementDescriptor": "", "supportPhone": 1, "x": 1},
        "phone": {"supportPhone": "123", "defaultCurrency": "INRR",
                  "statementDescriptor": "a" * 23},
        "null currency": {"defaultCurrency": None},
        "null flag": {"stripeEnabled": None},
    }.items():
        call(f"gateway {label}", "PATCH", "/payment-gateway", json=body)
    call("gateway set", "PATCH", "/payment-gateway", json={
        "razorpayPublishableKey": " pk ", "razorpaySecretKey": " sk ",
        "stripeWebhookSecret": "wh", "statementDescriptor": "clinic", "defaultCurrency": "USD",
        "supportPhone": "9876543210"})
    call("gateway other field", "PATCH", "/payment-gateway", json={"stripeEnabled": True})
    call("gateway blank secret", "PATCH", "/payment-gateway",
         json={"razorpaySecretKey": "", "stripeSecretKey": "  ", "supportPhone": None})
    call("gateway empty", "PATCH", "/payment-gateway", json={})
    call("gateway after", "GET", "/payment-gateway")
    call("gateway forbidden", "GET", "/payment-gateway", who="nobody")
    admin_call("gateway admin", "GET", "/payment-gateway")
    admin_call("gateway admin forbidden", "GET", "/payment-gateway", who="nobody")


def reporting(call):
    call("reporting get", "GET", "/ai-reporting")
    for label, body in {
        "missing": {}, "types": {"enabled": 1, "dataScopes": "x", "featureToggles": []},
        "scope": {"enabled": True, "dataScopes": {"x": True}},
        "scope state": {"enabled": True, "dataScopes": {"lab": 1}},
        "feature": {"enabled": True, "dataScopes": {}, "featureToggles": {"x": True}},
        "feature state": {"enabled": True, "dataScopes": {},
                          "featureToggles": {"report_chat": None}},
    }.items():
        call(f"reporting {label}", "PATCH", "/ai-reporting", json=body)
    call("reporting update", "PATCH", "/ai-reporting", json={
        "enabled": False, "dataScopes": {"lab": False},
        "featureToggles": {"report_chat": False}})
    call("reporting keep", "PATCH", "/ai-reporting", json={
        "enabled": True, "dataScopes": {"audit": False}, "featureToggles": None})
    call("reporting after", "GET", "/ai-reporting")
    call("reporting forbidden", "GET", "/ai-reporting", who="nobody")


def providers(call, admin_call):
    call("providers tenant", "GET", "/ai-providers")
    admin_call("providers forbidden", "GET", "/ai-providers", who="nobody")
    admin_call("providers types", "PATCH", "/ai-providers", json={
        "anthropicEnabled": "x", "anthropicApiKey": 1, "anthropicModel": "m" * 121,
        "anthropicMaxOutputTokens": 10, "geminiTranscribeMaxAttempts": 1.5,
        "geminiApiVersion": "v" * 21, "x": 1})
    admin_call("providers null", "PATCH", "/ai-providers", json={"geminiEnabled": None})
    admin_call("providers set", "PATCH", "/ai-providers", json={
        "anthropicApiKey": " sk-test-abcd1234 ", "geminiApiKey": "abc", "anthropicModel": " m ",
        "anthropicMaxOutputTokens": 2048, "geminiEnabled": False, "geminiApiVersion": "v1",
        "geminiTranscribeModel": "t", "geminiReportModel": "r", "geminiStructuredModel": "s",
        "geminiLabModel": "l", "geminiTranscribeMaxAttempts": None,
        "geminiTranscribeFallbackModels": "a,b", "anthropicEnabled": True})
    admin_call("providers blank key", "PATCH", "/ai-providers", json={"anthropicApiKey": "  "})
    admin_call("providers get", "GET", "/ai-providers")


def run_keys(client, engine):
    clinic = clinic_with(engine)
    grant(engine, clinic, {"settings.payment-gateway": BOTH, "settings.ai-reporting": BOTH})
    admin = seed_admin(engine, {"setting": BOTH})
    call = Recorder(client, "/api/v1/settings", clinic)
    admin_call = AdminRecorder(client, "/api/v1/settings", admin)
    with engine.begin() as c:  # both backends start from the same platform rows
        c.execute(text('DELETE FROM ai_provider_settings WHERE "tenantId" IS NULL'))
    try:
        gateway(call, admin_call)
        reporting(call)
        providers(call, admin_call)
    finally:
        with engine.begin() as c:
            c.execute(text('DELETE FROM ai_provider_settings WHERE "tenantId" IS NULL'))
    admin_log = [(s, code, _platform(s, body)) for s, code, body in admin_call.log]
    return [(s, code, scrub(body, {})) for s, code, body in call.log + admin_log]


def _platform(step, body):
    """Other runs may already own the platform gateway row, so only its shape compares."""
    if step == "gateway admin":
        return {**body, "data": sorted(body["data"])}
    return scrub(body, {})


@pytest.fixture(scope="module")
def key_results(app):  # noqa: F811
    log = run_keys(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_key_settings(key_results):
    for step in ("gateway get", "gateway set", "gateway admin", "reporting update",
                 "providers set", "providers get"):
        assert key_results[step][0] == 200, (step, key_results[step])
    hint = key_results["providers get"][1]["data"]["anthropicApiKeyHint"]
    assert hint == "\u2022" * 8 + "1234"


def test_secret_round_trip():
    stored = encrypt_secret("key \u20b9 value")
    assert "value" not in stored and decrypt_secret(stored) == "key \u20b9 value"
    iv, tag, data = stored.split(".")
    with pytest.raises(ValueError):
        decrypt_secret(f"{iv}.{base64.b64encode(bytes(16)).decode()}.{data}")


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_key_settings_same_as_nestjs(app, key_results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run_keys(client, app.state.engine)
    report = differences(theirs, key_results)
    assert not report, report


def _payload(**over) -> dict:
    body = {
        "channelEnabled": {"email": True, "webhook": True},
        "enforceToAllBranches": True,
        "eventMatrix": {"booking_confirmation": {"email": False}},
        "email": {"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "u@example.com",
                  "encryption": "none", "password": " pw ", "fromName": "Clinic",
                  "fromEmail": "from@example.com", "digestFrequency": "daily"},
        "sms": {"provider": "twilio", "accountSid": "", "senderNumber": "", "senderId": "",
                "dltTemplatePrefix": ""},
        "whatsapp": {"provider": "meta", "businessPhoneNumber": "", "phoneNumberId": "",
                     "businessAccountId": "", "webhookUrl": ""},
        "inApp": {"autoDismissAfter": "never", "sound": "bell", "maxVisibleNotifications": "3",
                  "notificationRetention": "7"},
        "push": {"fcmProjectId": ""},
        "webhook": {"url": "http://hook.invalid/x", "description": "d", "timeoutSeconds": 2,
                    "signingSecret": "shh"},
    }
    return {**body, **over}


def notifications(call, engine, clinic):
    call("test without settings", "POST", "/notifications/test", json={"channel": "sms"})
    call("deliveries empty", "GET", "/notifications/webhook-deliveries")
    call("notify get", "GET", "/notifications")
    base = _payload()
    for label, body in {
        "empty": {},
        "types": {"channelEnabled": 1, "enforceToAllBranches": "x", "eventMatrix": [],
                  "email": None, "sms": "x", "x": 1},
        "email": _payload(email={"smtpHost": 1, "smtpPort": 0, "username": "u" * 321,
                                 "encryption": "x", "fromName": "n" * 201, "fromEmail": "x",
                                 "digestFrequency": "x", "extra": 1}),
        "sections": _payload(sms={"provider": "x"}, whatsapp={"provider": "x", "webhookUrl": "no url"},
                             inApp={"sound": "x"}, push={"serviceAccountJson": 1},
                             webhook={"url": "ftp://a.com", "timeoutSeconds": 31}),
        "channel": _payload(channelEnabled={"fax": True}),
        "channel state": _payload(channelEnabled={"email": 1}),
        "event": _payload(eventMatrix={"nope": {}}),
        "event channel": _payload(eventMatrix={"security_alert": {"fax": True}}),
        "event state": _payload(eventMatrix={"security_alert": {"email": "y"}}),
        "event null": _payload(eventMatrix={"security_alert": None}),
        "private url": _payload(webhook={**base["webhook"], "url": "http://10.0.0.1/a"}),
        "localhost url": _payload(webhook={**base["webhook"], "url": "http://localhost:80"}),
        "credentials url": _payload(webhook={**base["webhook"], "url": "http://a:b@example.com"}),
        "bare url": _payload(webhook={**base["webhook"], "url": "example.com/x"}),
        "no webhook section": {k: v for k, v in base.items() if k != "webhook"},
    }.items():
        call(f"notify {label}", "PATCH", "/notifications", json=body)
    call("notify update", "PATCH", "/notifications", json=base)
    call("notify keep secrets", "PATCH", "/notifications", json=_payload(
        email={**base["email"], "password": "  "},
        webhook={"url": base["webhook"]["url"], "description": "", "timeoutSeconds": 2}))
    call("notify after", "GET", "/notifications")
    call("test bad", "POST", "/notifications/test", json={"channel": "fax", "recipient": 1, "x": 1})
    for channel in ("email", "sms", "whatsapp", "push"):
        call(f"test {channel}", "POST", "/notifications/test", json={"channel": channel})
    call("test webhook", "POST", "/notifications/test", json={"channel": "webhook"})
    time.sleep(4)
    listed = call("deliveries", "GET", "/notifications/webhook-deliveries")["data"]
    call("retry", "POST", f"/notifications/webhook-deliveries/{listed[0]['id']}/retry")
    time.sleep(4)
    call("deliveries after retry", "GET", "/notifications/webhook-deliveries")
    with engine.begin() as c:
        c.execute(text("UPDATE notification_webhook_deliveries SET status = 'delivered'"
                       ' WHERE "tenantId" = :t'), {"t": clinic["tenant"]})
    call("retry delivered", "POST", f"/notifications/webhook-deliveries/{listed[0]['id']}/retry")
    call("retry missing", "POST", f"/notifications/webhook-deliveries/{uuid.uuid4()}/retry")
    call("retry bad id", "POST", "/notifications/webhook-deliveries/abc/retry")
    call("notify forbidden", "GET", "/notifications", who="nobody")


def run_notifications(client, engine):
    clinic = clinic_with(engine)
    grant(engine, clinic, {"settings.notifications": BOTH})
    call = Recorder(client, "/api/v1/settings", clinic)
    notifications(call, engine, clinic)
    journal(call, engine, clinic, {})
    return [(s, code, scrub(body, {})) for s, code, body in call.log]


@pytest.fixture(scope="module")
def notify_results(app):  # noqa: F811
    log = run_notifications(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_notifications(notify_results):
    for step in ("notify get", "notify update", "notify after", "deliveries"):
        assert notify_results[step][0] == 200, (step, notify_results[step])
    assert notify_results["deliveries"][1]["data"][0]["status"] == "retrying"
    assert notify_results["notify forbidden"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_notifications_same_as_nestjs(app, notify_results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run_notifications(client, app.state.engine)
    report = differences(theirs, notify_results)
    assert not report, report


def calling(call, admin_call):
    call("calling get", "GET", "/calling")
    for label, body in {
        "types": {"callingEnabled": 1, "defaultProvider": "teams", "zoomEnabled": "x",
                  "zoomAccountId": 1, "zoomClientSecret": "s" * 501, "googleRefreshToken": 2,
                  "googleCalendarId": "", "x": 1},
        "empty": {},
        "zoom off": {"defaultProvider": "zoom"},
        "zoom no keys": {"defaultProvider": "zoom", "zoomEnabled": True},
        "meet off": {"defaultProvider": "google_meet"},
        "meet no keys": {"defaultProvider": "google_meet", "googleMeetEnabled": True},
    }.items():
        call(f"calling {label}", "PATCH", "/calling", json=body)
    zoom = {"defaultProvider": "zoom", "zoomEnabled": True, "zoomAccountId": " acc ",
            "zoomClientId": "cid", "zoomClientSecret": " sec ", "callingEnabled": True}
    call("calling zoom", "PATCH", "/calling", json=zoom)
    call("calling keep secret", "PATCH", "/calling", json={**zoom, "zoomClientSecret": ""})
    call("calling meet", "PATCH", "/calling", json={
        "defaultProvider": "google_meet", "googleMeetEnabled": True, "googleClientId": "g",
        "googleClientSecret": "s", "googleRefreshToken": "r", "googleCalendarId": "cal"})
    call("calling after", "GET", "/calling")
    call("calling forbidden", "GET", "/calling", who="nobody")
    admin_call("calling admin", "GET", "/calling")


def telecrm(call, admin_call):
    call("telecrm get", "GET", "/telecrm")
    call("telecrm test unconfigured", "POST", "/telecrm/test-connection")
    for label, body in {
        "types": {"enabled": 1, "dataScopes": "x", "enterpriseId": 1, "asyncAccessToken": 1,
                  "leadIdentifierApiName": "1a", "sourceFieldApiName": "a b",
                  "sourceFieldValue": "v" * 201, "x": 1},
        "scopes": {"dataScopes": {"appointments": 1, "y": True}, "leadIdentifierApiName": ""},
        "enable without id": {"enabled": True},
        "enable without token": {"enabled": True, "enterpriseId": "e"},
        "null id": {"enabled": True, "enterpriseId": None},
    }.items():
        call(f"telecrm {label}", "PATCH", "/telecrm", json=body)
    call("telecrm update", "PATCH", "/telecrm", json={
        "enabled": True, "enterpriseId": " e1 ", "asyncAccessToken": " tok ",
        "leadIdentifierApiName": "email", "sourceFieldApiName": "",
        "sourceFieldValue": "  ", "dataScopes": {"appointments": True}})
    call("telecrm blank token", "PATCH", "/telecrm", json={
        "asyncAccessToken": " ", "dataScopes": {"websiteFormData": False}})
    call("telecrm after", "GET", "/telecrm")
    call("telecrm forbidden", "GET", "/telecrm", who="nobody")
    admin_call("telecrm admin", "GET", "/telecrm")


def run_integrations(client, engine):
    clinic = clinic_with(engine)
    grant(engine, clinic, {"settings.integrations": BOTH})
    admin = seed_admin(engine, {"setting": BOTH})
    call = Recorder(client, "/api/v1/settings", clinic)
    admin_call = AdminRecorder(client, "/api/v1/settings", admin)
    # Refusals only: a configured Zoom, Google or TeleCRM test would call the real service.
    call("calling test unconfigured", "POST", "/calling/test-connection")
    calling(call, admin_call)
    telecrm(call, admin_call)
    return [(s, code, scrub(body, {})) for s, code, body in call.log + admin_call.log]


@pytest.fixture(scope="module")
def integration_results(app):  # noqa: F811
    log = run_integrations(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_integrations(integration_results):
    for step in ("calling get", "calling zoom", "calling meet", "telecrm get", "telecrm update"):
        assert integration_results[step][0] == 200, (step, integration_results[step])
    assert integration_results["calling test unconfigured"][0] == 400


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_integrations_same_as_nestjs(app, integration_results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run_integrations(client, app.state.engine)
    report = differences(theirs, integration_results)
    assert not report, report
