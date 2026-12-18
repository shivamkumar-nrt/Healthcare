"""scripts/dev.py helpers (never starts a server)."""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "dev", Path(__file__).resolve().parent.parent / "scripts" / "dev.py")
dev = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dev)


def test_ensure_env_generates_secret(tmp_path, monkeypatch):
    example = tmp_path / ".env.example"
    example.write_text("DB_HOST=x\nJWT_SECRET=\n")
    monkeypatch.setattr(dev, "ENV", tmp_path / ".env")
    monkeypatch.setattr(dev, "EXAMPLE", example)
    assert dev.ensure_env() is True
    secret = dev.read_env(tmp_path / ".env")["JWT_SECRET"]
    assert len(secret) >= 32
    assert dev.ensure_env() is False  # never overwrites
    assert dev.read_env(tmp_path / ".env")["JWT_SECRET"] == secret
