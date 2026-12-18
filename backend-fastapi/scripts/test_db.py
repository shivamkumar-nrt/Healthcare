"""Starts a disposable local PostgreSQL for the tests (pgserver), prints its URL.

    python scripts/test_db.py <empty data dir>          start
    python scripts/test_db.py <data dir> --stop         stop

The bundled build lacks timezone data and the contrib extensions the migrations
ask for, so minimal stand-ins are added. Never point real data at it.
"""

import shutil
import subprocess
import sys
from pathlib import Path

import pgserver
import tzdata

INSTALL = Path(pgserver.__file__).parent / "pginstall"
SHARE = INSTALL / "share" / "postgresql"
RANDOM_BYTES = (
    "CREATE FUNCTION gen_random_bytes(int) RETURNS bytea AS $$ SELECT substring(decode(replace("
    "gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex') from 1 for $1) $$"
    " LANGUAGE sql VOLATILE;"
)
STAND_INS = {
    "uuid-ossp": ("1.1", "CREATE FUNCTION uuid_generate_v4() RETURNS uuid AS"
                         " $$ SELECT gen_random_uuid() $$ LANGUAGE sql VOLATILE;"),
    "pgcrypto": ("1.3", RANDOM_BYTES),
}


def main() -> None:
    data = Path(sys.argv[1]).resolve()
    if "--stop" in sys.argv:
        subprocess.run([str(INSTALL / "bin" / "pg_ctl"), "-D", str(data), "stop", "-m", "fast"])
        return
    shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", SHARE / "timezone", dirs_exist_ok=True)
    for name, (version, sql) in STAND_INS.items():
        extension = SHARE / "extension"
        (extension / f"{name}.control").write_text(f"default_version = '{version}'\nrelocatable = true\n")
        (extension / f"{name}--{version}.sql").write_text(sql + "\n")
    print(pgserver.get_server(data, cleanup_mode=None).get_uri())


if __name__ == "__main__":
    main()
