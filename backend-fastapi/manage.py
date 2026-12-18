"""Project CLI, like `nest` for NestJS.

    python manage.py g module invoices            generate a CRUD module (aliases: generate, g)
    python manage.py g module lab_tests --table lab_test_items
    python manage.py g module invoices --dry-run  show what would be written
    python manage.py dev [--db] [--port 3011]     local run (creates .env, optional disposable Postgres)
    python manage.py seed [--full]                seed a migrated database
    python manage.py check                        architecture rules (SQL only in repository, folders)
    python manage.py test [pytest args]           run tests
    python manage.py secrets [--out prod.env]     generate production secrets
    python manage.py check-env [prod.env]         verify production settings (no values printed)
"""

import runpy
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def script(name: str, args: list[str]) -> None:
    sys.argv = [name, *args]
    runpy.run_path(str(ROOT / "scripts" / name), run_name="__main__")


def main() -> int:
    argv = sys.argv[1:]
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(__doc__)
        return 0
    command, rest = argv[0], argv[1:]
    if command in ("g", "generate"):
        if not rest or rest[0] != "module" or len(rest) < 2:
            print("usage: python manage.py g module <name> [--table T] [--dry-run]")
            return 2
        script("new_module.py", rest[1:])
    elif command == "dev":
        script("dev.py", rest)
    elif command == "seed":
        script("seed.py", rest)
    elif command == "check":
        script("check_architecture.py", ["--strict", "--folders", *rest])
    elif command == "secrets":
        script("gen_secrets.py", rest)
    elif command == "check-env":
        script("check_prod_env.py", rest)
    elif command == "test":
        return subprocess.call([sys.executable, "-m", "pytest", "-q", *rest], cwd=ROOT)
    else:
        print(f"unknown command: {command}\n{__doc__}")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
