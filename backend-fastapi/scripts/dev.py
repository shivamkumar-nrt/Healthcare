"""One-command local setup and run. Safe: it never touches real data.

    python scripts/dev.py              check venv, make .env if missing, run uvicorn with reload
    python scripts/dev.py --db         also start a DISPOSABLE local Postgres (scripts/test_db.py)
                                       and point DATABASE_URL at it (empty: run migrations yourself)
    python scripts/dev.py --check      only do the checks/setup, do not start the server
    python scripts/dev.py --port 3011

Without --db the app uses DATABASE_URL, or DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME from .env.
Point those at a local or throwaway database only, never at production.
"""

import argparse
import os
import secrets
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV, EXAMPLE = ROOT / ".env", ROOT / ".env.example"
PG_DIR = Path.home() / ".klinivate-dev-pg"  # outside the repo, disposable


def in_venv() -> bool:
    return sys.prefix != getattr(sys, "base_prefix", sys.prefix)


def read_env(path: Path) -> dict:
    values = {}
    for line in path.read_text("utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def ensure_env() -> bool:
    """Create .env from .env.example with a fresh JWT_SECRET. Returns True if created."""
    if ENV.exists():
        if not read_env(ENV).get("JWT_SECRET"):
            print("WARNING: .env has an empty JWT_SECRET; the app will refuse to start.")
        return False
    lines = []
    for line in EXAMPLE.read_text("utf-8").splitlines():
        if line.startswith("JWT_SECRET="):
            line = f"JWT_SECRET={secrets.token_urlsafe(48)}"
        lines.append(line)
    ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Created .env from .env.example with a generated JWT_SECRET.")
    print("Fill DB_USER / DB_PASS / DB_NAME (or DATABASE_URL) for your LOCAL database.")
    return True


def start_disposable_db() -> str:
    if PG_DIR.exists() and any(PG_DIR.iterdir()):
        print(f"Reusing disposable Postgres data dir {PG_DIR}")
    PG_DIR.mkdir(parents=True, exist_ok=True)
    result = subprocess.run([sys.executable, str(ROOT / "scripts" / "test_db.py"), str(PG_DIR)],
                            capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit("Could not start the disposable Postgres (pip install -r requirements-dev.txt):\n"
                 + result.stderr[-800:])
    url = result.stdout.strip().splitlines()[-1]
    print(f"Disposable Postgres running at {url} (stop: python scripts/test_db.py {PG_DIR} --stop)")
    print("It is EMPTY: apply your migrations to it before calling database-backed endpoints.")
    return url


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--db", action="store_true", help="start a disposable local Postgres")
    parser.add_argument("--check", action="store_true", help="setup and checks only")
    parser.add_argument("--port", type=int, default=3011)
    args = parser.parse_args(argv)

    if not in_venv():
        print("WARNING: not running inside a virtualenv. Recommended:\n"
              "  python -m venv .venv && .venv\\Scripts\\activate (Windows) / source .venv/bin/activate\n"
              "  pip install -r requirements.txt -r requirements-dev.txt")
    try:
        import fastapi, uvicorn  # noqa: F401,E401
    except ImportError:
        print("Dependencies missing: pip install -r requirements.txt")
        return 1

    ensure_env()
    env = {**os.environ, **{k: v for k, v in read_env(ENV).items() if v}}
    if args.db:
        env["DATABASE_URL"] = start_disposable_db()
    if not env.get("JWT_SECRET"):
        print("JWT_SECRET is empty in .env. Set it (any long random string) and re-run.")
        return 1
    if args.check:
        print("Setup OK.")
        return 0
    print(f"Starting http://127.0.0.1:{args.port} with reload (Ctrl+C to stop).")
    command = [sys.executable, "-m", "uvicorn", "--factory", "app.main:create_app",
               "--reload", "--port", str(args.port)]
    try:
        return subprocess.call(command, cwd=ROOT, env=env)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
