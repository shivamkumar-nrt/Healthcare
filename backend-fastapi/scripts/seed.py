"""Seed a freshly migrated database. Port of RunMigrations.ts --seed / seeders/config.ts.

    python scripts/seed.py                 # permissions, features, users, roles, plans
    python scripts/seed.py --full          # the full dev/demo seed (seeders/config.ts)
    python scripts/seed.py --only role plan

Connection: DATABASE_URL, or DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME (as the app).
Optional: SEED_ADMIN_PASSWORD, SEED_TENANT_USER_PASSWORD (default to NestJS's dev value),
ENTERPRISE_TENANT_SLUGS, DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY/_SECRET_KEY.
"""

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy.engine import URL  # noqa: E402

from app.db import make_engine  # noqa: E402
from app.common.startup_checks import assert_secure_startup  # noqa: E402
from app.seeders import DEFAULT_SEEDERS, FULL_SEEDERS, SEEDERS, run_seeders  # noqa: E402


def database_url() -> str:
    return os.environ.get("DATABASE_URL") or URL.create(
        "postgresql+psycopg2",
        username=os.environ.get("DB_USER", "postgres"),
        password=os.environ.get("DB_PASS", "postgres"),
        host=os.environ.get("DB_HOST", "localhost"),
        port=int(os.environ.get("DB_PORT", "5432")),
        database=os.environ.get("DB_NAME", "klinivate_emr"),
    ).render_as_string(hide_password=False)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--full", action="store_true", help="run every seeder (config.ts order)")
    parser.add_argument("--only", nargs="+", metavar="NAME", choices=sorted(SEEDERS),
                        help="run just these seeders")
    args = parser.parse_args()
    assert_secure_startup(seeding=True)  # production: no default seed passwords
    names = args.only or (FULL_SEEDERS if args.full else DEFAULT_SEEDERS)
    engine = make_engine(database_url())
    print(f"Running {len(names)} seeders...")
    run_seeders(engine, names)
    print("Seeders executed successfully.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
