"""The model side of the clinical summaries and the dosing suggestion, with the HTTP mocked."""

import json
from unittest import mock

from app.common.guards.auth import User
from app.modules.consultation_summary.service import consultation_summary_summary_ai_service as summary_ai
from app.modules.ipd_ai.service.ipd_ai_providers_service import HttpFailure

CONFIG = {"anthropicKey": "ak", "anthropicModel": "", "maxTokens": "", "geminiKey": "gk",
          "geminiVersion": ""}
USER = User(id="u", type="tenant", tenant_id="t")


def _meter(events):
    meter = summary_ai.Meter(None, USER, "r1", "ai_reporting", "clinical_summary", "a", "p")
    return meter, mock.patch.object(summary_ai, "record_usage",
                                    side_effect=lambda _e, event: events.append(event))


def _claude(text):
    return json.dumps({"content": [{"type": "text", "text": text}],
                       "usage": {"input_tokens": 3, "output_tokens": 4}})


def test_anthropic_reply_is_metered_and_returned():
    events = []
    meter, patched = _meter(events)
    with patched, mock.patch.object(summary_ai.providers, "post", return_value=_claude(" hi ")):
        reply = summary_ai.try_anthropic(None, CONFIG, meter, "s", "u")
    assert reply == {"text": "hi", "model": "claude-sonnet-4-5", "provider": "anthropic"}
    assert events[0]["status"] == "success" and events[0]["totalTokens"] == 7
    assert events[0]["purpose"] == "clinical_summary" and events[0]["requestId"] == "r1"


def test_anthropic_failure_falls_back_to_gemini():
    events = []
    meter, patched = _meter(events)
    gemini = json.dumps({"candidates": [{"content": {"parts": [{"text": "from gemini"}]}}],
                         "usageMetadata": {"promptTokenCount": 1, "candidatesTokenCount": 2,
                                           "totalTokenCount": 3}})
    calls = []

    def post(url, headers, body):
        calls.append(url)
        if "anthropic" in url:
            raise HttpFailure(500, "boom")
        return gemini

    class Engine:
        def connect(self):
            return self

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    with patched, mock.patch.object(summary_ai.providers, "post", side_effect=post), \
            mock.patch.object(summary_ai.providers, "config", return_value=CONFIG), \
            mock.patch.object(summary_ai, "_gemini_report_model", return_value="gm"):
        reply = summary_ai.summarise(Engine(), meter, "s", "u")
    assert reply == {"summary": "from gemini", "model": "gm", "provider": "gemini"}
    assert [e["status"] for e in events] == ["failed", "success"]
    assert events[0]["errorCategory"] == "provider_error"
    assert "generativelanguage" in calls[1]


def test_no_keys_means_no_reply():
    meter, patched = _meter([])
    empty = {**CONFIG, "anthropicKey": "", "geminiKey": ""}
    with patched:
        assert summary_ai.try_anthropic(None, empty, meter, "s", "u") is None
        assert summary_ai.try_gemini(None, empty, meter, "s", "u", "text/plain") is None


def test_parse_summary_sorts_sections_and_falls_back_to_text():
    reply = json.dumps({"overview": "O", "alerts": ["A"], "sections": [
        {"title": "Procedures", "points": ["p"]}, {"title": "Medications", "points": ["m"]},
        {"title": "Empty", "points": []}]})
    parsed = summary_ai.parse_summary("```json\n" + reply + "\n```")
    assert [s["title"] for s in parsed["sections"]] == ["Medications", "Procedures"]
    assert parsed["summary"] == "O\n\nAlerts:\n- A\n\nMedications:\n- m\n\nProcedures:\n- p"
    assert summary_ai.parse_summary("plain words") == {
        "overview": "plain words", "alerts": [], "sections": [], "summary": "plain words"}


def test_clinical_prompt_flags_pending_and_abnormal():
    _, user = summary_ai.clinical_summary_prompt(
        {"age": 40, "gender": "Male", "importantNotes": "n"},
        [{"visitDate": "2026-01-02T00:00:00Z", "doctorName": "D", "isSigned": False,
          "medications": [{"medication": "AZR", "dosage": "500 mg"}]}], [],
        [{"orderDate": "2026-01-01", "status": "Ordered", "tests": [{"testName": "CBC"}]},
         {"orderDate": "2026-01-01", "tests": [{"testName": "LFT", "results": [
             {"paramName": "ALT", "value": "90", "unit": "U", "flag": "High", "refRange": "<40"}]}]}],
        [], [])
    assert "- 40 years, Male" in user and "[DRAFT, not signed]" in user
    assert "status: Ordered (results pending)" in user
    assert "ABNORMAL: LFT/ALT: 90 U (High, ref <40)" in user


def test_dosing_reply_is_coerced_onto_the_table_vocabulary():
    reply = json.dumps({"dosage": "1 tablet", "frequency": "twice daily", "timing": "after meal",
                        "duration": "1 weeks", "instructions": "x",
                        "alternatives": {"frequency": ["BD", "once daily", "tid"],
                                         "timing": ["Banana"], "duration": ["5 days"]}})
    parsed = summary_ai.parse_dosing("note " + reply)
    assert (parsed["frequency"], parsed["timing"], parsed["duration"]) == (
        "BD", "After Meal", "1 Week")
    assert parsed["alternatives"] == {"dosage": [], "frequency": ["OD", "TDS"], "timing": [],
                                      "duration": ["5 Days"]}
    assert summary_ai.parse_dosing('{"instructions": "only"}') is None
    assert summary_ai.parse_dosing("no json") is None


def test_dosing_tries_gemini_when_claude_reply_is_unusable():
    meter, patched = _meter([])
    good = json.dumps({"candidates": [{"content": {"parts": [
        {"text": '{"dosage":"5 ml","frequency":"BD","duration":"3 days"}'}]}}]})

    def post(url, headers, body):
        return _claude("nonsense") if "anthropic" in url else good

    class Engine:
        def connect(self):
            return self

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    with patched, mock.patch.object(summary_ai.providers, "post", side_effect=post), \
            mock.patch.object(summary_ai.providers, "config", return_value=CONFIG), \
            mock.patch.object(summary_ai, "_gemini_report_model", return_value="gm"):
        result = summary_ai.dosing(Engine(), meter, "s", "u")
    assert result["provider"] == "gemini" and result["duration"] == "3 Days"


def test_pharmacy_form_and_prompt():
    assert summary_ai.pharmacy_form({"dosageForm": " Syrup "}) == "Syrup"
    assert summary_ai.pharmacy_form({"category": "Tablet"}) == "Tablet"
    assert summary_ai.pharmacy_form({"category": "Allopathic Medicine"}) is None
    _, user = summary_ai.dosing_prompt("Calpol", None, "250", "Syrup", True, ["fever"], 6, "M")
    assert "Form: Syrup (as stocked in this clinic's pharmacy)" in user
    assert "Patient age: 6 years" in user and "Diagnoses this visit: fever" in user
