"""Run the production startup checks against an environment WITHOUT starting the app.

    python scripts/check_prod_env.py [path/to/.env]

Prints PASS/FAIL per variable; secret values are never printed. Exit code 1 on any FAIL.
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.common.startup_checks import production_problems  # noqa: E402

CHECKS = [  # (label, substring that identifies its problem message)
    ("JWT_SECRET", "JWT_SECRET"),
    ("TOTP_ENCRYPTION_KEY", "TOTP_ENCRYPTION_KEY"),
    ("CORS_ORIGINS", "CORS_ORIGINS"),
    ("SEED_ADMIN_PASSWORD", "SEED_ADMIN_PASSWORD"),
    ("SEED_TENANT_USER_PASSWORD", "SEED_TENANT_USER_PASSWORD"),
]


def load_env_file(path: str) -> dict:
    values = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip("'\"")
    return values


def evaluate(env: dict) -> list[tuple[str, bool, str]]:
    """[(name, passed, detail)] using the app's own production_problems (seeding included)."""
    problems = production_problems(env, seeding=True)
    rows = []
    for label, needle in CHECKS:
        found = [p for p in problems if p.startswith(needle)]
        rows.append((label, not found, found[0] if found else "ok"))
    node_ok = env.get("NODE_ENV", "").strip().lower() == "production"
    rows.append(("NODE_ENV=production", node_ok, "ok" if node_ok else "must be 'production'"))
    strict_ok = env.get("SECURITY_STRICT", "true").strip().lower() != "false"
    rows.append(("SECURITY_STRICT", strict_ok, "ok" if strict_ok else "must not be 'false'"))
    otp_ok = not env.get("ALLOW_FALLBACK_OTP", "").strip()
    rows.append(("ALLOW_FALLBACK_OTP unset", otp_ok, "ok" if otp_ok else "must be unset in production"))
    rsa_ok = "BEGIN" in env.get("RSA_PRIVATE_KEY", "")
    rows.append(("RSA_PRIVATE_KEY", rsa_ok, "ok" if rsa_ok else "PEM private key not set"))
    return rows


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    env = dict(os.environ)
    if argv:
        if not Path(argv[0]).is_file():
            print(f"No such file: {argv[0]}", file=sys.stderr)
            return 2
        env = load_env_file(argv[0])
    failed = 0
    for name, passed, detail in evaluate(env):
        failed += not passed
        print(f"{'PASS' if passed else 'FAIL'}  {name}" + ("" if passed else f"  - {detail}"))
    print("\nAll checks passed." if not failed else f"\n{failed} check(s) failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
