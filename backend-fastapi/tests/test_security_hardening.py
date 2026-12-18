"""Hardening helpers: startup checks, headers, login backoff, throttle stores, upload sniffing."""

import io
import os
import zipfile

import pytest
from sqlalchemy import create_engine, text
from starlette.applications import Starlette
from starlette.responses import PlainTextResponse
from starlette.routing import Route
from starlette.testclient import TestClient

from app.common.filters.errors import ApiError
from app.common.guards.login_backoff import LoginBackoff, PostgresBackoffStore, wait_for
from app.common.guards.throttle import PostgresThrottle, Throttle, make_throttle
from app.common.interceptors.security_headers import SecurityHeadersMiddleware
from app.common.pipes.upload_check import check_upload, sniff
from app.common.startup_checks import (InsecureConfiguration, assert_secure_startup,
                                          production_problems)

GOOD = {"JWT_SECRET": "x" * 32, "TOTP_ENCRYPTION_KEY": "k", "CORS_ORIGINS": "https://a.example"}


def test_startup_checks():
    assert production_problems(GOOD) == []
    assert len(production_problems({})) == 3
    assert any("CORS" in p for p in production_problems({**GOOD, "CORS_ORIGINS": "*"}))
    assert any("JWT_SECRET" in p for p in production_problems({**GOOD, "JWT_SECRET": "short"}))
    assert any("SEED_ADMIN" in p for p in production_problems(GOOD, seeding=True))
    seeded = {**GOOD, "SEED_ADMIN_PASSWORD": "Str0ng!pass", "SEED_TENANT_USER_PASSWORD": "An0ther!pw"}
    assert production_problems(seeded, seeding=True) == []


def test_startup_assert_only_in_production(monkeypatch):
    monkeypatch.setenv("SECURITY_STRICT", "true")
    monkeypatch.setenv("NODE_ENV", "test")
    monkeypatch.delenv("JWT_SECRET", raising=False)
    assert_secure_startup()
    monkeypatch.setenv("NODE_ENV", "production")
    with pytest.raises(InsecureConfiguration):
        assert_secure_startup()
    monkeypatch.setenv("SECURITY_STRICT", "false")
    assert_secure_startup()


def _wrapped():
    async def ok(request):
        return PlainTextResponse("x")

    async def own(request):
        return PlainTextResponse("x", headers={"X-Frame-Options": "SAMEORIGIN"})
    app = Starlette(routes=[Route("/", ok), Route("/own", own)])
    return TestClient(SecurityHeadersMiddleware(app), base_url="http://t")


def test_security_headers(monkeypatch):
    monkeypatch.delenv("TRUST_PROXY_HEADERS", raising=False)
    monkeypatch.setenv("SECURITY_HEADERS", "true")
    r = _wrapped().get("/")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert "permissions-policy" in r.headers
    assert "strict-transport-security" not in r.headers
    # not trusted -> forwarded proto ignored
    assert "strict-transport-security" not in _wrapped().get("/", headers={"x-forwarded-proto": "https"}).headers
    assert _wrapped().get("/own").headers["x-frame-options"] == "SAMEORIGIN"
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "true")
    assert "strict-transport-security" in _wrapped().get("/", headers={"x-forwarded-proto": "https"}).headers
    monkeypatch.setenv("SECURITY_HEADERS", "false")
    assert "x-frame-options" not in _wrapped().get("/").headers


def test_login_backoff_curve_and_clear():
    now = [1000.0]
    b = LoginBackoff(clock=lambda: now[0])
    for _ in range(4):
        b.failed("k")
        assert b.check("k") == 0
    b.failed("k")
    assert b.check("k") == 30
    now[0] += 31
    assert b.check("k") == 0
    b.failed("k")
    assert b.check("k") == 60
    assert b.check("other") == 0
    b.cleared("k")
    assert b.check("k") == 0
    assert [wait_for(n) for n in (4, 5, 6, 7, 8, 12)] == [0, 30, 60, 120, 240, 300]


def test_memory_throttle_blocks_and_factory(monkeypatch):
    t = Throttle(limit=2, window=60)
    assert t.hit("a") is None and t.hit("a") is None
    assert t.hit("a") == 60
    assert t.hit("b") is None
    monkeypatch.delenv("THROTTLE_STORE", raising=False)
    assert isinstance(make_throttle(object()), Throttle)


@pytest.fixture()
def engine():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    eng = create_engine(url.replace("postgresql://", "postgresql+psycopg2://", 1))
    yield eng
    with eng.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS security_throttle"))


def test_postgres_throttle(engine, monkeypatch):
    t = PostgresThrottle(engine, limit=2, window=60)
    assert t.hit("a") is None and t.hit("a") is None
    wait = t.hit("a")
    assert wait is not None and 58 <= wait <= 60
    assert t.hit("b") is None
    # a second instance (another worker) sees the same state
    assert PostgresThrottle(engine, limit=2, window=60).hit("a") is not None
    monkeypatch.setenv("THROTTLE_STORE", "postgres")
    assert isinstance(make_throttle(engine), PostgresThrottle)


def test_postgres_backoff(engine):
    b = LoginBackoff(PostgresBackoffStore(engine))
    for _ in range(5):
        b.failed("u")
    assert 28 <= b.check("u") <= 30
    assert LoginBackoff(PostgresBackoffStore(engine)).check("u") > 0
    b.cleared("u")
    assert b.check("u") == 0


def _zip(prefix):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(prefix + "x.xml", "<a/>")
    return buf.getvalue()


SAMPLES = {
    "image/png": b"\x89PNG\r\n\x1a\n" + b"0" * 8, "image/jpeg": b"\xff\xd8\xff\xe0" + b"0" * 8,
    "image/gif": b"GIF89a" + b"0" * 8, "image/webp": b"RIFF\x00\x00\x00\x00WEBPVP8 ",
    "application/pdf": b"%PDF-1.7\n", "text/csv": b"a,b\n1,2\n",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": _zip("xl/"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": _zip("word/"),
}


@pytest.fixture(autouse=True)
def _sniff_on(monkeypatch):
    monkeypatch.setenv("UPLOAD_SNIFF", "true")


@pytest.mark.parametrize("mime,data", SAMPLES.items())
def test_upload_sniff_accepts(mime, data):
    assert sniff(data) == mime
    assert check_upload(data, mime) == mime


def test_upload_rejections():
    with pytest.raises(ApiError):
        check_upload(SAMPLES["image/png"], "application/pdf")
    with pytest.raises(ApiError):
        check_upload(b"<svg onload=alert(1)/>", "image/png")
    with pytest.raises(ApiError):
        check_upload(SAMPLES["application/pdf"], "application/pdf", filename="x.png")
    with pytest.raises(ApiError):
        check_upload(b"MZ\x90\x00\x00", "text/csv")
    with pytest.raises(ApiError):
        check_upload(SAMPLES["image/png"], "image/png", allowed={"application/pdf"})
    assert check_upload(SAMPLES["image/png"], "application/octet-stream", filename="a.png") == "image/png"
