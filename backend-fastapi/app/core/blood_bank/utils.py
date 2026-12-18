"""The small helpers of blood-bank-{masters,logistics,stock}.util.ts."""

import re
from datetime import UTC, date, datetime, timedelta

from app.core import jsdate
from app.core.blood_bank import db


def today_utc(now: datetime | None = None) -> str:
    """UTC calendar day; the module evaluates all date rules in UTC."""
    return (now.astimezone(UTC) if now else datetime.now(UTC)).date().isoformat()


def is_valid_date_only(value: str) -> bool:
    """A real calendar date written YYYY-MM-DD."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value, re.ASCII):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def parse_date(value: str | None) -> datetime | None:
    """`new Date(string)` of a validated ISO value, aware. A bare date is UTC midnight."""
    return jsdate.parse(value) if value else None


def escape_like(value: str) -> str:
    """Backslash-escapes LIKE wildcards (Postgres's default escape character)."""
    return re.sub(r"[\\%_]", lambda m: "\\" + m[0], value)


def like_pattern(term: str) -> str:
    return f"%{escape_like(term.strip())}%"


def to_timestamp_range(start: str | None, end: str | None) -> tuple:
    """(from, exclusive to), aware or None. A date-only `to` covers that whole day."""
    upper = None
    if end:
        step = timedelta(days=1) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", end, re.ASCII) \
            else timedelta(milliseconds=1)
        upper = parse_date(end) + step
    return parse_date(start), upper


def date_range(column: str, key: str, start: str | None, end: str | None,
               where: list, params: dict) -> None:
    """applyDateRange: appends inclusive bounds on `column` (SQL, e.g. 't."requiredAt"')."""
    for suffix, operator, value in (("from", ">=", start), ("to", "<=", end)):
        if value:
            where.append(f"{column} {operator} :{key}_{suffix}")
            params[f"{key}_{suffix}"] = db.to_local(parse_date(value))


def hours_from_now(now: datetime, hours: float) -> datetime:
    return now + timedelta(hours=hours)


def apply_defined(dto: dict, keys: tuple) -> dict:
    """Only the keys the caller sent (absent = leave unchanged), as changes for db.update."""
    return {key: dto[key] for key in keys if key in dto}
