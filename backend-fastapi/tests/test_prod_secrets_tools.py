"""gen_secrets / check_prod_env against the app's own production startup checks. No database."""

import importlib.util
import os
from pathlib import Path

from app.common.startup_checks import production_problems

SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"


def _load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen, check = _load("gen_secrets"), _load("check_prod_env")


def _parse(block):
    return dict(l.split("=", 1) for l in block.splitlines() if l and not l.startswith(("#", " ")))


def test_generated_values_pass_production_checks():
    env = _parse(gen.build_block())
    assert len(env["JWT_SECRET"]) >= 48
    assert production_problems(env, seeding=True) == []
    assert env["SEED_ADMIN_PASSWORD"] != env["SEED_TENANT_USER_PASSWORD"]


def test_generated_values_are_unique():
    assert gen.build_block() != gen.build_block()


def test_weak_values_fail():
    weak = {"JWT_SECRET": "short", "CORS_ORIGINS": "*"}
    problems = production_problems(weak, seeding=True)
    assert len(problems) == 5
    rows = {n: ok for n, ok, _ in check.evaluate(weak)}
    assert not any(rows[k] for k in ("JWT_SECRET", "TOTP_ENCRYPTION_KEY", "CORS_ORIGINS",
                                     "SEED_ADMIN_PASSWORD", "NODE_ENV=production"))


def test_check_tool_never_prints_values(tmp_path, capsys):
    env = _parse(gen.build_block())
    path = tmp_path / "prod.env"
    path.write_text("\n".join(f"{k}={v}" for k, v in env.items()), encoding="utf-8")
    code = check.main([str(path)])
    out = capsys.readouterr().out
    assert env["JWT_SECRET"] not in out and env["SEED_ADMIN_PASSWORD"] not in out
    assert code == 1  # RSA_PRIVATE_KEY not provided -> only that one fails
    assert [l for l in out.splitlines() if l.startswith("FAIL")] == [
        "FAIL  RSA_PRIVATE_KEY  - PEM private key not set"]


def test_out_file_is_not_overwritten(tmp_path):
    target = tmp_path / "s.env"
    assert gen.main(["--out", str(target)]) == 0
    first = target.read_text()
    assert gen.main(["--out", str(target)]) == 1
    assert target.read_text() == first
