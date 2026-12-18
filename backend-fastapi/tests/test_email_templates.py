"""Email templates, alone and against NestJS. Setup: see test_tax_rates.py."""

import json
import os
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def _render(body):
    """With MJML_NODE_MODULES set the HTML is mjml's own and is compared byte for byte;
    without it mrml writes different markup, so the HTML is not compared."""
    data = body.get("data") if isinstance(body, dict) else None
    if isinstance(data, dict) and "html" in data and not os.environ.get("MJML_NODE_MODULES"):
        data["html"] = "<html>"
    return body


def run(client, engine):
    admin = seed_admin(engine, {"email_template": ("create", "read", "update", "delete")})
    clinic = scenario.seed(engine, features=("support_ticket",))
    grant(engine, clinic, {"email_template": ("create", "read", "update", "delete")})
    call = AdminRecorder(client, "/api/v1/email-templates", admin)
    tenant = scenario.headers(clinic)
    base = {"name": " Welcome ", "identifier": "auth_login_otp", "layoutKey": "classic",
            "subject": " Code {{otp}} ", "htmlContent": "<p>Hello {{appName}}</p>",
            "category": " auth ", "status": " draft ", "isActive": True}
    names = {}

    def state(step):
        call.log.append((f"state {step}", 0, rows(
            engine, names, 'SELECT name, status, "isActive", "updatedAt" > "createdAt" AS moved,'
                           ' "deletedAt" IS NULL AS live, "fromName", "previewText"'
                           ' FROM email_templates WHERE "tenantId" = :t ORDER BY "createdAt"',
            t=admin["tenant"])))

    call("identifiers", "GET", "/identifiers")
    call("presets", "GET", "/layout-presets")
    call("validation empty", "POST", json={})
    call("validation types", "POST", json={
        "name": 1, "identifier": "x", "layoutKey": "y", "subject": "s" * 201, "fromName": 2,
        "fromEmail": "no", "replyTo": 4, "previewText": "p" * 201, "htmlContent": 5,
        "category": "c" * 65, "status": "s" * 33, "isActive": "yes", "extra": 1})
    first = call("create", "POST", json={**base, "fromName": "  ", "previewText": " Hi "})
    first = first["data"]["id"]
    second = call("create second", "POST", json={**base, "name": "Second"})["data"]["id"]
    state("after create")
    call("list", "GET", "?sortBy=name:ASC")
    call("list filtered", "GET", "?search=second&filter.isActive=true&limit=1"
                                 "&filter.identifier=$in:auth_login_otp")
    call("get", "GET", f"/{first}")
    call("get missing", "GET", f"/{uuid.uuid4()}")
    call("get bad id", "GET", "/abc")
    call("update inactive", "PUT", f"/{first}", json={"subject": " New ", "fromName": " Us "})
    state("after update inactive")
    call("update active", "PUT", f"/{second}", json={"name": "Second renamed"})
    state("after update active")
    call("update activates", "PUT", f"/{second}", json={"isActive": True})
    state("after update activates")
    call("update same", "PUT", f"/{second}", json={})
    state("after update same")
    call("update invalid", "PUT", f"/{first}", json={"identifier": "bad", "isActive": 1})
    call("update null name", "PUT", f"/{first}", json={"name": None})
    call("update missing", "PUT", f"/{uuid.uuid4()}", json={})
    call("activate", "PATCH", f"/{first}/activate")
    state("after activate")
    call("activate again", "PATCH", f"/{first}/activate")
    state("after activate again")
    call("activate missing", "PATCH", f"/{uuid.uuid4()}/activate")

    preview = {"identifier": "tenant_admin_account_setup", "layoutKey": "minimal",
               "subject": " Hi {{contactName}} & {{tenantName}} ", "htmlContent": "<p>x</p>"}
    for step, extra in (
        ("plain", {}),
        ("sender", {"fromName": " A ", "fromEmail": "a@b.co", "replyTo": "c@d.co"}),
        ("blank sender", {"fromName": "   "}),
        ("conditional", {"subject": "{{#if logoUrl}}logo{{else}}none{{/if}} {{{appName}}}"}),
        ("mjml body", {"htmlContent": "<mj-section><mj-column><mj-text>a</mj-text>"
                                      "</mj-column></mj-section>",
                       "layoutKey": "healthcare"}),
        ("unclosed", {"subject": "{{#if appName}}"}),
        ("unknown block", {"htmlContent": "{{missing.value}}"}),
        ("missing condition", {"htmlContent": "ab {{#if nothing}}x{{/if}}"}),
        ("script", {"htmlContent": "<mj-raw>x</mj-raw>"}),
        ("handler", {"htmlContent": '<mj-text onclick="x">a</mj-text>'}),
    ):
        body = {**preview, **extra}
        if step in ("plain", "blank sender", "conditional", "mjml body"):
            body.setdefault("fromEmail", "from@example.com")
        call(f"preview {step}", "POST", "/preview", json=body)
        if step == "unclosed":  # the parser's own explanation is not reproduced
            where, code, reply = call.log[-1]
            reply["message"] = reply["message"].split(":")[0]
    call("preview validation", "POST", "/preview", json={})
    defaults = json.loads((Path(__file__).parent.parent / "app" / "data"
                           / "email_templates.json").read_text("utf-8"))
    for identifier, default in defaults["defaults"].items():
        for layout in defaults["layouts"]:
            call(f"preview default {identifier} {layout}", "POST", "/preview", json={
                "identifier": identifier, "layoutKey": layout, "subject": default["subject"],
                "htmlContent": default["htmlContent"], "previewText": default["previewText"],
                "fromEmail": "from@example.com"})

    call("tenant list", "GET", who=tenant)
    call("tenant identifiers", "GET", "/identifiers", who=tenant)
    call("tenant create", "POST", json=base, who=tenant)
    call("tenant get foreign", "GET", f"/{first}", who=tenant)
    call("forbidden", "GET", who="nobody")
    call("forbidden delete", "DELETE", f"/{first}", who="nobody")
    call("delete", "DELETE", f"/{first}")
    call("delete again", "DELETE", f"/{first}")
    state("after delete")
    call.log.append(("journal", 0, rows(
        engine, names, 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                       ' WHERE "tenantId" = :t ORDER BY "createdAt"', t=admin["tenant"])))
    return [(s, code, _render(scrub(body, names))) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    # NestJS runs with MAIL_FROM_ADDRESS=noreply@example.test; give this side the same sender.
    previous = os.environ.get("MAIL_FROM_ADDRESS")
    os.environ["MAIL_FROM_ADDRESS"] = "noreply@example.test"
    try:
        log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    finally:
        if previous is None:
            os.environ.pop("MAIL_FROM_ADDRESS", None)
        else:
            os.environ["MAIL_FROM_ADDRESS"] = previous
    return {step: (status, body) for step, status, body in log}


def test_email_templates(results):
    for step in ("identifiers", "presets", "list", "list filtered", "get", "update active",
                 "activate", "delete"):
        assert results[step][0] == 200, (step, results[step])
    assert results["create"][0] == 201 and results["preview plain"][0] == 201
    assert results["list"][1]["data"]
    assert results["forbidden"][0] == 403 and results["get missing"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
