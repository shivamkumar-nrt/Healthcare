"""embedding-client.service.ts: POST {AI_EMBEDDING_SERVICE_URL}/embed. Unset URL means unavailable."""

import logging
import os

import httpx

logger = logging.getLogger("klinivate")


class EmbeddingUnavailable(RuntimeError):
    """The embedding service is not configured, or did not answer usefully."""


def model() -> str:
    return (os.environ.get("AI_EMBEDDING_MODEL") or "").strip() or "bge-m3"


def service_url() -> str:
    return (os.environ.get("AI_EMBEDDING_SERVICE_URL") or "").strip()


def configured() -> bool:
    return bool(service_url())


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name) or default) or default
    except ValueError:
        return default


def embed_texts(texts: list[str]) -> list[list[float]]:
    url = service_url()
    if not url:
        raise EmbeddingUnavailable("Embedding service is not configured")
    limit, timeout = _int("AI_EMBEDDING_MAX_TEXT_LENGTH", 8000), _int("AI_EMBEDDING_TIMEOUT_MS", 15000)
    try:
        response = httpx.post(f"{url.rstrip('/')}/embed", timeout=timeout / 1000,
                              json={"model": model(), "texts": [t[:limit] for t in texts]})
        body = response.json() if response.content else None
        if not response.is_success or not isinstance(body, dict):
            raise EmbeddingUnavailable(f"Embedding service returned {response.status_code}")
        if isinstance(body.get("embeddings"), list):
            vectors = body["embeddings"]
        elif isinstance(body.get("embedding"), list):
            vectors = [body["embedding"]]
        else:
            vectors = []
        if len(vectors) != len(texts):
            raise EmbeddingUnavailable("Embedding service returned unexpected result count")
        return vectors
    except EmbeddingUnavailable as error:
        logger.warning("Embedding request failed: %s", error)
        raise
    except Exception as error:  # noqa: BLE001 - network, timeout and bad JSON all mean "no vector"
        logger.warning("Embedding request failed: %s", type(error).__name__)
        raise EmbeddingUnavailable(type(error).__name__) from error


def embed_text(text: str) -> list[float]:
    vectors = embed_texts([text])
    if not vectors:
        raise EmbeddingUnavailable("Embedding service returned no data")
    return vectors[0]
