"""Staff login backoff and upload sniffing, enabled explicitly (tests turn both off by default).
Setup: see test_auth.py (TEST_DATABASE_URL, TEST_RSA_KEY)."""

import base64

import pytest
from fastapi.testclient import TestClient

from app.common.filters.errors import ApiError
from app.common.pipes.upload_check import check_known_upload
from app.modules.auth.service import auth_service
from tests.test_auth import PASSWORD, Run, environment, pytestmark, sink  # noqa: F401
from tests.test_tax_rates import app  # noqa: F401

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


@pytest.fixture()
def run(app, sink, environment, monkeypatch):  # noqa: F811
    monkeypatch.setenv("SECURITY_STRICT", "true")
    monkeypatch.setattr(auth_service, "_login_backoff", None)
    return Run(TestClient(app, raise_server_exceptions=False), app.state.engine, sink)


def test_staff_login_locks_after_repeated_failures(run):
    clinic = run.clinic("bo")
    victim, other = run.user(clinic, "victim"), run.user(clinic, "other")
    key = f"login:{victim['email'].lower()}"
    for attempt in range(5):
        run.login(f"bad {attempt}", victim, "wrong")
        assert run.log[-1][1] == 401
    assert auth_service._login_backoff.check(key) > 0
    run.login("locked even when right", victim)
    assert run.log[-1][1] == 429
    run.login("another user", other)
    assert run.log[-1][1] == 200
    assert auth_service._login_backoff.check(f"login:{other['email'].lower()}") == 0


def test_success_clears_the_count(run):
    clinic = run.clinic("bc")
    user = run.user(clinic, "clears")
    for attempt in range(4):
        run.login(f"bad {attempt}", user, "wrong")
    run.login("good", user)
    assert run.log[-1][1] == 200
    assert auth_service._login_backoff.store.get(f"login:{user['email'].lower()}")[0] == 0


def test_backoff_off_when_not_strict(monkeypatch):
    monkeypatch.setenv("SECURITY_STRICT", "false")
    assert auth_service._backoff(None) is None


def test_forged_avatar_rejected_when_sniffing(run, monkeypatch, tmp_path):
    monkeypatch.setenv("UPLOAD_SNIFF", "true")
    monkeypatch.chdir(tmp_path)
    clinic = run.clinic("up")
    user = run.user(clinic, "photo")
    token = run.login("login", user)["access_token"]
    forged = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)/>").decode()
    run.call("forged", "POST", "/profile", user=user, token=token, json={"avatar": forged})
    assert run.log[-1][1] == 400
    real = "data:image/png;base64," + base64.b64encode(PNG).decode()
    run.call("real", "POST", "/profile", user=user, token=token, json={"avatar": real})
    assert run.log[-1][1] == 200


def test_check_known_upload(monkeypatch):
    monkeypatch.setenv("UPLOAD_SNIFF", "true")
    check_known_upload(PNG, "image/png", "a.png")
    check_known_upload(b"plain words", "text/plain", "a.txt")  # not verifiable, left alone
    with pytest.raises(ApiError):
        check_known_upload(b"MZ\x90\x00", "image/png", "a.png")
    with pytest.raises(ApiError):
        check_known_upload(PNG, "application/pdf", "a.pdf")
    monkeypatch.setenv("UPLOAD_SNIFF", "false")
    check_known_upload(b"MZ\x90\x00", "image/png", "a.png")
