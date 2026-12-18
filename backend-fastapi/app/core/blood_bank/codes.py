"""Port of blood-bank-code.generator.ts and BloodBankCoreService.nextNumber."""

import re
import unicodedata
from collections.abc import Callable, Iterable
from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core.blood_bank import db

_MAX_ATTEMPTS = 25


def next_number(conn: Connection, tenant_id: str, scope: str, prefix: str, *,
                yearly: bool = True, pad: int = 6, now: datetime | None = None) -> str:
    """Next in the tenant's series, e.g. BB-2026-000001. The counter row stays locked
    to the end of the caller's transaction, so the series has no gaps."""
    year = (now or db.now()).astimezone(UTC).year if yearly else 0
    key = {"tenant": tenant_id, "scope": scope, "year": year}
    db.execute(conn, 'INSERT INTO blood_bank_code_counters ("tenantId", scope, year, "lastNumber")'
                     " VALUES (:tenant, :scope, :year, 0) ON CONFLICT DO NOTHING", **key)
    number = db.scalar(conn, 'UPDATE blood_bank_code_counters SET "lastNumber" = "lastNumber" + 1,'
                             ' "updatedAt" = now() WHERE "tenantId" = :tenant AND scope = :scope'
                             ' AND year = :year RETURNING "lastNumber"', **key)
    serial = str(number).zfill(pad)
    return f"{prefix}-{year}-{serial}" if yearly else f"{prefix}-{serial}"


def slugify_code(name: str, max_length: int) -> str:
    """Upper-case A-Z / 0-9 / `_` form of a name; empty when nothing is usable."""
    plain = "".join(c for c in unicodedata.normalize("NFKD", name)
                    if not unicodedata.category(c).startswith("M"))
    slug = re.sub(r"[^A-Z0-9]+", "_", plain.upper()).strip("_")
    return slug[:max_length].rstrip("_")


def first_free_code(candidates: Iterable[str], is_taken: Callable[[str], bool]) -> str:
    for attempt, code in enumerate(candidates):
        if not is_taken(code):
            return code
        if attempt + 1 >= _MAX_ATTEMPTS:
            break
    raise RuntimeError("Could not generate a unique code")


def numbered_codes(mint: Callable[[], str]):
    """Counter-backed codes, drawn lazily from the tenant series."""
    while True:
        yield mint()


def slug_candidates(base: str, max_length: int):
    """NAME, then NAME_2, NAME_3 ... each within `max_length`."""
    yield base
    number = 2
    while True:
        suffix = f"_{number}"
        yield f"{base[:max_length - len(suffix)]}{suffix}"
        number += 1
