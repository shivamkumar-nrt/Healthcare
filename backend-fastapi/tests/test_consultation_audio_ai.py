"""Consultation audio AI (audio.py) with the provider calls mocked; no database."""

import json

import pytest

from app.common.filters.errors import ApiError
from app.modules.consultation_summary.service import consultation_summary_audio_service as audio
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers


class Spy:
    def __init__(self):
        self.events = []

    def record(self, started, **fields):
        self.events.append(fields)

    def gemini(self, started, status, model, *args, **kwargs):
        self.events.append({"provider": "gemini", "status": status, "model": model})


def settings(**over):
    base = {"geminiKey": "g", "geminiVersion": "", "transcribeModel": "", "attempts": "1",
            "fallbacks": "", "anthropicKey": "a", "anthropicModel": "", "maxTokens": ""}
    return {**base, **over}


def gemini_reply(text):
    return json.dumps({"candidates": [{"content": {"parts": [{"text": text}]}}],
                       "usageMetadata": {"promptTokenCount": 3}})


def claude_reply(text):
    return json.dumps({"content": [{"type": "text", "text": text}],
                       "usage": {"input_tokens": 5, "output_tokens": 7}})


def test_transcript_falls_back_on_missing_model(monkeypatch):
    calls = []

    def post(url, headers, body):
        calls.append(url)
        if len(calls) == 1:
            raise providers.HttpFailure(404, "model not found")
        return gemini_reply("Doctor: hello")

    monkeypatch.setattr(providers, "post", post)
    spy = Spy()
    assert audio.request_transcript(settings(), spy, b"x", "audio/wav") == "Doctor: hello"
    assert len(calls) == 2 and spy.events[0]["status"] == "failed"
    assert spy.events[1]["status"] == "success"


def test_transcript_errors(monkeypatch):
    with pytest.raises(ApiError) as missing:
        audio.request_transcript(settings(geminiKey=""), Spy(), b"x", "audio/wav")
    assert (missing.value.status, missing.value.message) == (
        500, "Gemini transcription service is not configured")
    monkeypatch.setattr(providers, "post", lambda *a: gemini_reply(""))
    monkeypatch.setattr(audio.time, "sleep", lambda s: None)
    with pytest.raises(ApiError) as empty:
        audio.request_transcript(settings(), Spy(), b"x", "audio/wav")
    assert (empty.value.status, empty.value.message) == (
        502, "Unable to process consultation audio")


def test_prescription_retry_then_gemini_fallback(monkeypatch):
    answers = iter([claude_reply("no json"), claude_reply("still none")])
    posted = []

    def post(url, headers, body):
        posted.append(url)
        if "anthropic" in url:
            return next(answers)
        return gemini_reply('{"transcript": [], "suggestions": [{"medication": " Paracetamol "}]}')

    monkeypatch.setattr(providers, "post", post)
    monkeypatch.setattr(audio, "_gemini_structured_model", lambda e: "")
    result, debug = audio.structure_prescription(None, settings(), Spy(), "Doctor: x", None, None)
    assert len(posted) == 3 and [p["label"] for p in debug["prompts"]] == [
        "structured_prescription", "strict_json_retry", "structured_prescription_fallback"]
    state = audio.normalize_state(result, "Doctor: x")
    assert state["suggestions"][0]["medication"] == "Paracetamol"
    assert state["transcript"] == ["Doctor: x"]


def test_provider_failure_is_502_and_no_key_is_500(monkeypatch):
    def boom(*args):
        raise providers.HttpFailure(500, "down")

    monkeypatch.setattr(providers, "post", boom)
    with pytest.raises(ApiError) as failed:
        audio.structure_prescription(None, settings(), Spy(), "t", None, None)
    assert (failed.value.status, failed.value.message) == (
        502, "Unable to process consultation audio")
    with pytest.raises(ApiError) as bare:
        audio.structure_intake(settings(anthropicKey=""), Spy(), "t", None)
    assert (bare.value.status, bare.value.message) == (
        500, "AI prescription service is not configured")


def test_intake_fallback_and_normalising(monkeypatch):
    monkeypatch.setattr(providers, "post", lambda *a: claude_reply("nope"))
    result, _ = audio.structure_intake(settings(), Spy(), "Patient: cough", None)
    state = audio.normalize_intake(result, "Patient: cough")
    assert state["reportReady"] is False and state["reportProgress"] == 0
    assert state["reportPayload"]["prePrescriptionIntake"]["notes"] == "Patient: cough"
    assert state["aiReportSections"] == {"prePrescriptionIntake": True}


def test_followup_snaps_to_available_slot():
    context = {"slots": [{"date": "2030-01-02", "day": "Wednesday", "startTime": "10:00",
                          "endTime": "10:15", "availableCount": 1},
                         {"date": "2030-01-05", "day": "Saturday", "startTime": "09:00",
                          "endTime": "09:15", "availableCount": 1}]}
    result = {"reportPayload": {"consultationDraft": {
        "followUp": {"nextVisit": "2030-01-03", "time": ""}}, "followUp": {}}}
    audio.apply_followup(result, context)
    assert result["reportPayload"]["consultationDraft"]["followUp"] == {
        "nextVisit": "2030-01-05", "time": "09:00"}


def test_persist_recording(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    saved = audio.persist_recording("t1", "a1", "voice.MP3", "audio/mpeg", b"abc")
    assert saved["fileName"].endswith(".mp3") and saved["sizeBytes"] == 3
    assert saved["url"].startswith("/public/uploads/consultations/ai-prescriptions/")
    assert (tmp_path / "public/t1/uploads/consultations/ai-prescriptions"
            / saved["fileName"]).read_bytes() == b"abc"
