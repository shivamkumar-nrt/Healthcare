"""One tiny REAL call per configured AI provider, through the app's own provider code.

    ANTHROPIC_API_KEY=... GEMINI_API_KEY=... AI_EMBEDDING_SERVICE_URL=http://host:port \
        python scripts/smoke_ai.py [--dry-run]

Keys come only from environment variables and are never printed. Providers without a key are SKIPPED.
(OPENAI_API_KEY and ASSEMBLYAI_API_KEY are not used by this app, so they are not tested.)
"""

import argparse
import base64
import io
import json
import math
import os
import re
import struct
import sys
import time
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

SECRET_VARS = ("ANTHROPIC_API_KEY", "GEMINI_API_KEY")


def redact(text: str) -> str:
    for name in SECRET_VARS:
        value = os.environ.get(name, "").strip()
        if value:
            text = text.replace(value, "***")
    return re.sub(r"(AIza|sk-ant-)[\w-]+", "***", text)[:300]


def tone_wav(seconds: float = 0.6, rate: int = 16000) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1), out.setsampwidth(2), out.setframerate(rate)
        out.writeframes(b"".join(
            struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / rate)))
            for i in range(int(seconds * rate))))
    return buffer.getvalue()


def anthropic_call():
    from app.modules.ipd_ai.service.ipd_ai_providers_service import post
    model = os.environ.get("ANTHROPIC_MODEL", "").strip() or "claude-sonnet-4-5"
    reply = json.loads(post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": os.environ["ANTHROPIC_API_KEY"].strip(), "anthropic-version": "2023-06-01"},
        {"model": model, "max_tokens": 16, "temperature": 0,
         "messages": [{"role": "user", "content": [{"type": "text", "text": "Reply with the word OK."}]}]}))
    if not any(b.get("type") == "text" and b.get("text") for b in reply.get("content") or []):
        raise RuntimeError("empty reply")
    return model


def gemini_call():
    from app.modules.ipd_ai.service.ipd_ai_providers_service import post
    model = os.environ.get("GEMINI_TRANSCRIBE_MODEL", "").strip() or "gemini-2.5-flash"
    version = os.environ.get("GEMINI_API_VERSION", "").strip() or "v1beta"
    base = (os.environ.get("GEMINI_BASE_URL", "").strip()
            or "https://generativelanguage.googleapis.com").rstrip("/")
    body = {"contents": [{"role": "user", "parts": [
        {"text": "Transcribe this audio. If there is no speech, reply NO SPEECH."},
        {"inlineData": {"mimeType": "audio/wav", "data": base64.b64encode(tone_wav()).decode()}}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "text/plain"}}
    json.loads(post(f"{base}/{version}/models/{model}:generateContent",
                    {"x-goog-api-key": os.environ["GEMINI_API_KEY"].strip()}, body))
    return f"{model} (audio: generated 0.6s tone; a 200 response proves key+model+audio path)"


def embedding_call():
    from app.modules.ai_rag.service import ai_rag_client_service as client
    vector = client.embed_text("hello world")
    if not vector or not all(isinstance(x, (int, float)) for x in vector):
        raise RuntimeError("no numeric vector")
    return f"{client.model()} dim={len(vector)}"


PROVIDERS = [
    ("Anthropic messages", "ANTHROPIC_API_KEY", anthropic_call, "one 16-token message to api.anthropic.com"),
    ("Gemini transcription", "GEMINI_API_KEY", gemini_call, "generateContent with a 0.6s generated tone"),
    ("Embedding service", "AI_EMBEDDING_SERVICE_URL", embedding_call, "POST {url}/embed with 'hello world'"),
]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="only print what would be called")
    args = parser.parse_args(argv)
    failed = 0
    for name, var, call, what in PROVIDERS:
        if not os.environ.get(var, "").strip():
            print(f"SKIPPED  {name}  ({var} not set)")
            continue
        if args.dry_run:
            print(f"WOULD CALL  {name}: {what}")
            continue
        started = time.perf_counter()
        try:
            detail = call()
            print(f"PASS  {name}  {(time.perf_counter() - started) * 1000:.0f} ms  {redact(str(detail))}")
        except Exception as error:  # noqa: BLE001 - report every failure kind
            failed += 1
            message = getattr(error, "body", "") or str(error)
            print(f"FAIL  {name}  {(time.perf_counter() - started) * 1000:.0f} ms  "
                  f"{type(error).__name__}: {redact(message)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
