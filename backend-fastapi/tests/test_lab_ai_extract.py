"""Lab report extraction with the provider calls mocked."""

import json
from contextlib import contextmanager
from types import SimpleNamespace

import pytest

from app.common.filters.errors import ApiError
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.lab.service import lab_ai_service as ai

USER = SimpleNamespace(tenant_id="t", id="u", type="staff")
TARGETS = [{"testId": "a1", "testName": "CBC", "parameters": ["Hemoglobin", "WBC"]}]
GEMINI = {"candidates": [{"content": {"parts": [{"text": json.dumps({"tests": [
    {"testId": "a1", "results": [{"paramName": "hemoglobin", "value": 13.5},
                                  {"paramName": "Hemoglobin", "value": "x"},
                                  {"paramName": "Other", "value": "1"}]},
    {"testId": "zz", "results": [{"paramName": "WBC", "value": "5"}]}]})}]}}],
    "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 5}}


class Engine:
    @contextmanager
    def connect(self):
        yield None


@pytest.fixture
def wired(monkeypatch):
    events = []
    monkeypatch.setattr(ai, "assert_enabled", lambda *a: None)
    monkeypatch.setattr(ai, "_models", lambda e: {"gemini": "g-model", "anthropic": "c-model"})
    monkeypatch.setattr(ai, "record_usage", lambda e, event: events.append(event))
    return events


def keys(monkeypatch, gemini="gk", anthropic="ak"):
    monkeypatch.setattr(providers, "config", lambda conn: {
        "geminiKey": gemini, "geminiVersion": "", "anthropicKey": anthropic, "maxTokens": ""})


def test_gemini_answers(monkeypatch, wired):
    keys(monkeypatch)
    monkeypatch.setattr(providers, "post", lambda url, h, b: json.dumps(GEMINI))
    found = ai.extract(Engine(), USER, "o1", TARGETS, "image/png", b"abc")
    assert found == {"source": "gemini", "tests": [
        {"testId": "a1", "results": [{"paramName": "Hemoglobin", "value": "13.5"}]}]}
    assert [e["status"] for e in wired] == ["success"]
    assert wired[0]["totalTokens"] == 15 and wired[0]["feature"] == "lab_extraction"


def test_falls_back_to_claude(monkeypatch, wired):
    keys(monkeypatch)
    sent = []

    def post(url, headers, body):
        sent.append(url)
        if "googleapis" in url:
            raise providers.HttpFailure(500, "boom")
        return json.dumps({"content": [{"type": "text", "text": '```json\n{"tests": []}\n```'}],
                           "usage": {"input_tokens": 3, "output_tokens": 2}})

    monkeypatch.setattr(providers, "post", post)
    found = ai.extract(Engine(), USER, "o1", TARGETS, "application/pdf", b"abc")
    assert found == {"tests": [], "source": "anthropic"}
    assert [e["status"] for e in wired] == ["failed", "success"]
    assert wired[0]["errorCode"] == "Error"


def test_no_keys_is_500_and_metered(monkeypatch, wired):
    keys(monkeypatch, "", "")
    with pytest.raises(ApiError) as caught:
        ai.extract(Engine(), USER, "o1", TARGETS, "image/png", b"abc")
    assert caught.value.status == 500 and caught.value.message == ai.NOT_READ
    assert [e["provider"] for e in wired] == ["gemini", "anthropic"]
    assert {e["errorCode"] for e in wired} == {"InternalServerErrorException"}


FULL = {"tests": [{"testName": "CBC", "results": [
    {"paramName": "Hb", "value": 13.5, "unit": "g/dL", "refRange": "12-16", "flag": "Normal"},
    {"paramName": "", "value": "1"}, {"paramName": "WBC", "value": ""}]}, {"testName": ""}]}


def gemini_reply(payload):
    return json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]})


def test_full_report_gemini(monkeypatch, wired):
    keys(monkeypatch)
    monkeypatch.setattr(providers, "post", lambda url, h, b: gemini_reply(FULL))
    found = ai.extract_full_report(Engine(), USER, "d1", "application/pdf", b"abc")
    assert found == {"source": "gemini", "tests": [{"testName": "CBC", "results": [
        {"paramName": "Hb", "value": "13.5", "unit": "g/dL", "refRange": "12-16",
         "flag": "Normal"}]}]}
    assert wired[0]["sourceEntityId"] == "d1"


def test_full_report_empty_then_claude(monkeypatch, wired):
    keys(monkeypatch)

    def post(url, headers, body):
        if "googleapis" in url:
            return gemini_reply({"tests": []})
        return json.dumps({"content": [{"type": "text", "text": json.dumps(FULL)}],
                           "usage": {"input_tokens": 1, "output_tokens": 2}})
    monkeypatch.setattr(providers, "post", post)
    found = ai.extract_full_report(Engine(), USER, "d1", "image/png", b"abc")
    assert found["source"] == "anthropic" and len(found["tests"]) == 1


def test_full_report_nothing_read(monkeypatch, wired):
    keys(monkeypatch)
    monkeypatch.setattr(providers, "post", lambda u, h, b: gemini_reply({"tests": []}))
    assert ai.extract_full_report(Engine(), USER, "d1", "image/png", b"abc") == {
        "tests": [], "source": "anthropic"}


def test_full_report_no_keys(monkeypatch, wired):
    keys(monkeypatch, "", "")
    with pytest.raises(ApiError) as error:
        ai.extract_full_report(Engine(), USER, "d1", "image/png", b"abc")
    assert error.value.status == 500 and error.value.message == ai.FULL_UNREAD
    assert [e["status"] for e in wired] == ["failed", "failed"]


def test_generate_stores_flagged_table(monkeypatch, wired):
    from app.modules.lab.service import lab_external_service as external
    saved = []
    document = {"id": "d1", "storagePath": "/public/uploads/x", "mimeType": None,
                "aiExtraction": None, "title": "t", "externalLabName": None, "reportDate": None,
                "labOrderId": None, "source": "X", "createdAt": __import__("datetime").datetime(
                    2026, 1, 1)}
    monkeypatch.setattr(external, "_documents", lambda *a: [document])
    monkeypatch.setattr(external, "_content", lambda *a: b"pdf")
    monkeypatch.setattr(external, "_save_extraction", lambda e, t, i, x: saved.append(x))
    monkeypatch.setattr(external.common, "tenant_url", lambda p, t: p)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(engine=Engine())))
    monkeypatch.setattr(ai, "extract_full_report", lambda *a: {"source": "gemini", "tests": [
        {"testName": "CBC", "results": [{"paramName": "Hb", "value": "5", "unit": "",
                                         "refRange": "12-16", "flag": "Normal"}]}]})
    out = external.generate(request, USER, "p1", "d1")
    line = saved[0]["fullReport"]["tests"][0]["results"][0]
    assert line["flag"] == "Critical" and out["aiExtraction"] == saved[0]
    assert saved[0]["source"] == "gemini" and saved[0]["tests"] == []
