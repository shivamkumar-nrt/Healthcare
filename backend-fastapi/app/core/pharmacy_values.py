"""JavaScript number, date and class-transformer rules the pharmacy modules share."""

import math
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import clock
from app.core.dto import Field
from app.core.jsdate import is_iso8601
from app.core.jsnum import to_number
from app.common.interceptors.response import iso_utc

EPSILON = 2.220446049250313e-16
MISSING = object()


def num(value) -> float:
    """`Number(value ?? 0)` for database values."""
    return float(value or 0)


def js_round(value: float) -> float:
    return math.floor(value + 0.5) if math.isfinite(value) else value


def round2(value) -> float:
    """pharmacy.gst.ts round2."""
    n = float(value or 0)
    return js_round((n + EPSILON) * 100) / 100 if math.isfinite(n) else 0.0


def plain(value):
    """A response value as JSON.stringify writes it: 5.0 is 5, ids and dates are text."""
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items() if v is not MISSING}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    if isinstance(value, bool) or value is None or isinstance(value, (str, int)):
        return value
    if isinstance(value, Decimal):
        value = float(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        return int(value) if value.is_integer() else value
    if isinstance(value, datetime):
        return clock.iso(value)
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def stamp_utc(value) -> str | None:
    """createdAt / updatedAt / deletedAt."""
    return iso_utc(value)


def utc_today() -> str:
    return datetime.now(UTC).date().isoformat()


def convert(body, **kinds) -> dict:
    """class-transformer's @Type over the fields that carry one."""
    if not isinstance(body, dict):
        return {}
    casts = {"number": to_number,
             "boolean": lambda v: v if v is None else (True if isinstance(v, (dict, list))
                                                       else bool(v) and v == v)}

    def cast(kind, value):
        if isinstance(value, list):
            return [cast(kind, v) for v in value]
        return casts[kind](value)

    out = dict(body)
    for kind, names in kinds.items():
        for name in names.split():
            if name in out:
                out[name] = cast(kind, out[name])
    return out


def date_value(key: str) -> tuple:
    """@IsDateString()."""
    return ((is_iso8601, f"{key} must be a valid ISO 8601 date string"),)


def date_field(key: str, optional: bool = False) -> Field:
    return Field(*date_value(key), optional=optional)


_DAY = re.compile(r"(\d{4})(?:-(\d\d)(?:-(\d\d))?)?", re.ASCII)


def day(value: str) -> date:
    """`new Date(value + 'T00:00:00Z')`; raises (a 500, as in NestJS) for anything else."""
    found = _DAY.fullmatch(value)
    if not found:
        raise ValueError("Invalid date")
    year, month, dd = int(found[1]), int(found[2] or 1), int(found[3] or 1)
    if not (1 <= month <= 12 and 1 <= dd <= 31):
        raise ValueError("Invalid date")
    return date(year, month, 1) + timedelta(days=dd - 1)


def locale_key(value) -> tuple:
    """Close to String.localeCompare: punctuation, digits, then letters; case last."""
    text_ = str(value)
    return ([(2 if c.isalpha() else 1 if c.isdigit() else 0, c.lower()) for c in text_],
            text_.swapcase())


def next_code(conn: Connection, tenant: str, scope: str, branch_id=None,
              financial_year=None) -> int:
    """The gap-free series counter (pharmacy_code_counters), locked for the transaction."""
    found = conn.execute(
        text('SELECT id, "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :tenant'
             ' AND scope = :scope AND "branchId" IS NOT DISTINCT FROM CAST(:branch AS uuid)'
             ' AND "financialYear" IS NOT DISTINCT FROM CAST(:year AS varchar)'
             ' AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE'),
        {"tenant": tenant, "scope": scope, "branch": branch_id, "year": financial_year}).first()
    number = (found.lastNumber if found else 0) + 1
    if found:
        conn.execute(text('UPDATE pharmacy_code_counters SET "lastNumber" = :n, "updatedAt" = now()'
                          ' WHERE id = :id'), {"n": number, "id": found.id})
    else:
        conn.execute(text('INSERT INTO pharmacy_code_counters ("tenantId", scope, "branchId",'
                          ' "financialYear", "lastNumber") VALUES (:tenant, :scope, :branch,'
                          ' :year, :n)'),
                     {"tenant": tenant, "scope": scope, "branch": branch_id,
                      "year": financial_year, "n": number})
    return number
