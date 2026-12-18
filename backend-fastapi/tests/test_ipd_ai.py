"""The IPD AI scribe. No test calls a provider.

Against NestJS: drafts (list, read, discard) and every refusal of the process route up to "not
configured". The pipeline behind it runs here only, with the two provider calls stubbed.
"""

import json
import os
from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from tests.harness import differences
from tests.ipd_l_seed import Ipd
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

NONE = "00000000-0000-4000-8000-000000000000"
BASE = datetime(2026, 1, 10, 9, 0, 0)
WEBM = ("note.webm", b"\x1a\x45\xdf\xa3 not really audio", "audio/webm")
KEYS = ("ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY")


@pytest.fixture(scope="module", autouse=True)
def no_keys():
    saved = {name: os.environ.pop(name) for name in KEYS if name in os.environ}
    yield
    os.environ.update(saved)


def _no_stored_key(engine) -> None:
    with engine.connect() as c:
        stored = c.execute(text(
            'SELECT count(*) FROM ai_provider_settings WHERE "geminiApiKey" <> \'\''
            ' OR "anthropicApiKey" <> \'\'')).scalar()
    assert stored == 0, "a provider key is stored: the process route must not be driven"


def run(client, engine):
    _no_stored_key(engine)
    s = Ipd(client, engine)
    t = s.tenant
    s.admit("adm", "Scribe Patient")
    s.admit("gone", "Gone Patient", status="Discharged")

    def draft(key, admission, minute, **columns):
        return s.name(key, s.chart("ipd_ai_drafts", admission, **{
            "useCase": "ipd_nursing_note", "transcript": f"heard {key}",
            "result": {"note": key, "warnings": []}, "createdByUserId": s.director,
            "createdAt": BASE.replace(minute=minute), **columns}))

    draft("first", "adm", 1)
    draft("second", "adm", 2, useCase="ipd_handover")
    draft("accepted", "adm", 3, status="Accepted", resolvedByUserId=s.director, resolvedAt=BASE)
    draft("theirs", "adm", 4, createdByUserId=s.ids["nurse"])
    draft("closed", "gone", 5)

    drafts = f"/admissions/{s.ids['adm']}/ai/drafts"
    s("list", "GET", drafts)
    s("list unknown", "GET", f"/admissions/{NONE}/ai/drafts")
    s("list bad id", "GET", "/admissions/x/ai/drafts")
    s("list refused", "GET", drafts, who="nobody")
    for step, key in (("get", "first"), ("get accepted", "accepted"), ("get theirs", "theirs"),
                      ("get closed admission", "closed")):
        s(step, "GET", f"/ai/drafts/{s.ids[key]}")
    s("get unknown", "GET", f"/ai/drafts/{NONE}")
    s("get bad id", "GET", "/ai/drafts/x")
    s("get refused", "GET", f"/ai/drafts/{s.ids['first']}", who="nobody")
    s("discard refused", "POST", f"/ai/drafts/{s.ids['first']}/discard", who="nobody")
    s("discard", "POST", f"/ai/drafts/{s.ids['first']}/discard")
    s("discard twice", "POST", f"/ai/drafts/{s.ids['first']}/discard")
    s("discard accepted", "POST", f"/ai/drafts/{s.ids['accepted']}/discard")
    s("discard theirs", "POST", f"/ai/drafts/{s.ids['theirs']}/discard")
    s("discard unknown", "POST", f"/ai/drafts/{NONE}/discard")
    s("discard bad id", "POST", "/ai/drafts/x/discard")
    s("list after", "GET", drafts)

    def process(step, admission="adm", use_case="ipd_nursing_note", file=WEBM, who="director",
                **kwargs):
        target = s.ids.get(admission, admission)
        if file:
            kwargs["files"] = {"audio": file}
        return s(step, "POST", f"/admissions/{target}/ai/{use_case}/process", who=who, **kwargs)

    process("process refused", who="nobody")
    process("process bad id", admission="x", use_case="nothing")
    process("process unknown use case", use_case="ipd_poem")
    process("process unknown admission", admission=NONE)
    process("process closed", admission="gone")
    process("process not multipart", file=None, json={"audio": "x"})
    process("process no file", file=None, files={"label": (None, "x")})
    process("process empty", file=("a.webm", b"", "audio/webm"))
    process("process wrong type", file=("a.txt", b"hello", "text/plain"))
    process("process fake mp3", file=("a.mp3", b"hello", "audio/mpeg"))
    process("process generic not mp3", file=("a.wav", b"ID3hello", "application/octet-stream"))
    for number, use_case in enumerate(("ipd_round_note", "ipd_orders", "ipd_nursing_note",
                                       "ipd_handover", "ipd_discharge_summary")):
        process(f"process not configured {number}", use_case=use_case)
    process("process mp3 by name", file=("a.mp3", b"ID3hello", "application/octet-stream"))

    s.sql('UPDATE plans SET "aiCreditsIncluded" = 1 WHERE id ='
          ' (SELECT "planId" FROM tenants WHERE id = :t)')
    s.sql('UPDATE subscriptions SET "entitlementSnapshot" = NULL WHERE "tenantId" = :t')
    s.add("ai_usage_events", tenantId=t, feature="ipd_scribe", purpose="x", sourceModule="ipd",
          provider="gemini", model="m", operation="o", status="success", creditUnits=2,
          startedAt=datetime.now(), completedAt=datetime.now())
    process("process no credits")
    s.sql('UPDATE ai_usage_events SET "creditUnits" = 0.5 WHERE "tenantId" = :t')
    process("process credits left", file=None, json={})

    s.sql('DELETE FROM role_permissions WHERE "roleId" = (SELECT "roleId" FROM users WHERE'
          ' id = :u) AND "permissionId" IN (SELECT id FROM permissions WHERE slug = :slug)',
          u=s.director, slug="tenant:ipd.nursing:care")
    process("process no write permission", use_case="ipd_handover")

    s.sql('UPDATE ai_reporting_settings SET "featureToggles" = CAST(:off AS jsonb)'
          ' WHERE "tenantId" = :t', off=json.dumps({"ipd_scribe": False}))
    process("process switched off")
    process("process switched off unknown admission", admission=NONE)
    s.table("drafts", 'SELECT transcript, status, "resolvedByUserId",'
                      ' "resolvedAt" IS NOT NULL FROM ipd_ai_drafts WHERE "tenantId" = :t'
                      ' ORDER BY transcript')
    s.table("usage", 'SELECT count(*) FROM ai_usage_events WHERE "tenantId" = :t')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_refusals(results):
    for step in ("list", "get", "get accepted", "get closed admission", "list after"):
        assert results[step][0] == 200, (step, results[step])
    assert results["discard"][0] == 201, results["discard"]
    assert results["process no credits"][0] == 403, results["process no credits"]
    assert results["process not configured 0"][0] == 500


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)


HEARD = "start paracetamol 650 mg twice a day"
ANSWERS = {
    "ipd_round_note": {
        "note": {"subjective": " pain ", "plan": "watch"},
        "medicines": [
            {"spokenName": "Paracetamol", "strength": "650 mg", "doseAmount": 650,
             "doseUnit": "milligrams", "route": "by mouth", "frequency": "twice a day"},
            {"spokenName": "Zzyzx", "frequency": "whenever"},
            {"spokenName": "Warfarin", "doseAmount": 5, "doseUnit": "mg", "route": "PO",
             "frequency": "SOS", "unclear": True}],
        "instructions": [{"orderType": "Diet", "instruction": "soft diet"}],
        "investigations": [{"name": "blood count"}]},
    "ipd_orders": {},
    "ipd_nursing_note": {"category": "odd", "note": "slept well"},
    "ipd_handover": {"situation": "stable"},
    "ipd_discharge_summary": {"finalDiagnosis": "Viral fever"},
}


@pytest.fixture
def stubbed(app, monkeypatch):  # noqa: F811
    """Fake keys and a fake `post`, so nothing can leave the machine."""
    sent: list = []
    reply: dict = {}
    real = providers.config

    def post(url, headers, body):
        sent.append((url, body))
        if "anthropic" in url:
            words = reply["text"]
            return json.dumps({"content": [{"type": "text", "text": words}],
                               "usage": {"input_tokens": 3, "output_tokens": 4}})
        return json.dumps({"candidates": [{"content": {"parts": [{"text": HEARD}]}}]})

    monkeypatch.setattr(providers, "post", post)
    monkeypatch.setattr(providers, "config",
                        lambda conn: {**real(conn), "geminiKey": "stub", "anthropicKey": "stub"})
    monkeypatch.setattr(providers, "_meter", lambda *args, **kwargs: None)
    return sent, reply


def test_pipeline_with_stubbed_providers(app, stubbed):  # noqa: F811
    sent, reply = stubbed
    s = Ipd(TestClient(app, raise_server_exceptions=False), app.state.engine)
    t = s.tenant
    s.admit("adm", "Stub Patient")
    s.sql("UPDATE patients SET allergies = ARRAY['Paracetamol allergy', 'nil'] WHERE id = :p",
          p=s.ids["adm_patient"])
    s.medicine("Paracetamol 650", genericName="Paracetamol", strength="650 mg")
    warfarin = s.medicine("Warfarin", genericName="Warfarin", strength="5 mg")
    order = s.chart("ipd_orders", "adm", orderType="Medication", status="Active",
                    orderedByUserId=s.director, orderedAt=BASE, startAt=BASE)
    s.add("ipd_order_medications", tenantId=t, orderId=order, medicineId=warfarin,
          medicineName="Warfarin", genericName="Warfarin", doseAmount=5, doseUnit="mg",
          route="Oral", frequency="OD")
    s.add("pharmacy_drug_interactions", tenantId=t, ingredientA="paracetamol",
          ingredientB="warfarin", severity="Moderate", effect="bleeding")

    results = {}
    for use_case, answer in ANSWERS.items():
        reply["text"] = f"```json\n{json.dumps(answer)}\n```"
        body = s(use_case, "POST", f"/admissions/{s.ids['adm']}/ai/{use_case}/process",
                 files={"audio": WEBM})
        assert body["statusCode"] == 200, body
        assert body["data"]["transcript"] == HEARD
        results[use_case] = body["data"]["result"]

    round_note = results["ipd_round_note"]
    paracetamol, unknown, held = round_note["medicines"]
    assert paracetamol["match"]["status"] == "matched"
    assert paracetamol["order"]["frequency"] == "BD" and paracetamol["order"]["route"] == "Oral"
    assert paracetamol["problems"] == []
    assert [a["reason"] for a in paracetamol["safety"]["allergies"]] == ["name"]
    assert paracetamol["safety"]["interactions"][0]["withMedicine"] == "Paracetamol 650"
    assert unknown["match"]["status"] == "unmatched" and unknown["safety"] is None
    assert held["safety"]["duplicates"] and held["safety"]["isHighAlert"]
    assert "An as-needed order needs a reason for giving it" in held["problems"]
    assert round_note["useCase"] == "ipd_round_note" and round_note["note"]["subjective"] == "pain"
    assert results["ipd_orders"] == {"medicines": [], "instructions": [], "investigations": [],
                                     "warnings": [], "useCase": "ipd_orders"}
    assert results["ipd_nursing_note"] == {"category": "Progress", "priority": "Normal",
                                           "note": "slept well", "warnings": []}
    assert results["ipd_discharge_summary"]["warnings"]
    assert "What the chart already says" in sent[-1][1]["messages"][0]["content"][0]["text"]

    reply["text"] = "I cannot help"
    body = s("unreadable", "POST", f"/admissions/{s.ids['adm']}/ai/ipd_handover/process",
             files={"audio": WEBM})
    assert body["statusCode"] == 502, body
