"""ai_rag: documents, hashes, the embedding client and context, without a database."""

import hashlib
import json

import httpx
import pytest

from app.modules.ai_rag.service import ai_rag_client_service as client
from app.modules.ai_rag.service import ai_rag_context_service as context
from app.modules.ai_rag.service import ai_rag_hooks_service as hooks
from app.modules.ai_rag.entity.ai_rag_entity import build_document, hash_document, vector_literal


def test_documents_match_the_nestjs_builder():
    doc = build_document("tenant_allergy_master", {"id": "a1", "tenantId": "t1", "name": " Penicillin ",
                                                   "description": None, "isActive": True,
                                                   "deletedAt": None})
    assert doc == {"tenantId": "t1", "entityType": "allergy", "entityId": "a1",
                   "displayText": "Allergy | Penicillin",
                   "metadata": {"name": "Penicillin", "description": None}, "isActive": True}
    system = build_document("system_symptom_master", {"id": "s1", "tenantId": "ignored",
                                                      "name": "Cough", "description": "Dry"})
    assert system["tenantId"] is None and system["displayText"] == "Symptom | Cough | Dry"
    gone = build_document("lab_tests", {"id": "l1", "tenantId": "t", "name": "CBC", "deletedAt": 1})
    assert gone["isActive"] is False and gone["displayText"] == "Lab test | CBC"
    assert build_document("patients", {"id": "x"}) is None
    expected = hashlib.sha256(json.dumps(
        {"tenantId": "t1", "entityType": "allergy", "entityId": "a1",
         "displayText": "Allergy | Penicillin",
         "metadata": {"name": "Penicillin", "description": None}, "isActive": True},
        separators=(",", ":")).encode()).hexdigest()
    assert hash_document(doc) == expected
    assert vector_literal([1, 0.5]) == "[1.00000000,0.50000000]"


def test_unset_service_degrades(monkeypatch):
    monkeypatch.delenv("AI_EMBEDDING_SERVICE_URL", raising=False)
    assert not client.configured() and client.model() == "bge-m3"
    with pytest.raises(client.EmbeddingUnavailable):
        client.embed_text("x")
    assert context.get_context(None, "t", "cough and fever") == context.empty_context()
    assert context.prompt_section(None).endswith("RAG: none.")


def test_client_posts_to_embed(monkeypatch):
    monkeypatch.setenv("AI_EMBEDDING_SERVICE_URL", "http://emb:1/")
    seen = {}

    def post(url, json, timeout):
        seen.update(url=url, body=json)
        return httpx.Response(200, json={"embeddings": [[0.1, 0.2]]}, request=httpx.Request("POST", url))
    monkeypatch.setattr(httpx, "post", post)
    assert client.embed_text("a" * 9000) == [0.1, 0.2]
    assert seen["url"] == "http://emb:1/embed" and len(seen["body"]["texts"][0]) == 8000
    monkeypatch.setattr(httpx, "post", lambda *a, **k: httpx.Response(
        500, json={}, request=httpx.Request("POST", "http://emb:1/embed")))
    with pytest.raises(client.EmbeddingUnavailable):
        client.embed_text("x")


def test_format_and_write_detection():
    ctx = context.empty_context()
    ctx["allergy"] = [{"entityId": "a1", "displayText": "Allergy | Dust", "metadata": {"name": "Dust"},
                       "score": 1.0}]
    assert context.format_for_claude(ctx) == \
        'allergy:\n{"id":"a1","text":"Allergy | Dust","metadata":{"name":"Dust"},"score":1}'
    assert "Prefer matching IDs" in context.prompt_section(ctx)
    assert hooks._WRITE.match('INSERT INTO "lab_tests" ("name") VALUES (:n)').group(1) == "lab_tests"
    assert hooks._WRITE.match("UPDATE symptom_x SET a=1") is None
    assert hooks._WRITE.match("UPDATE tenant_symptom_master SET a=1").group(1) == "tenant_symptom_master"
