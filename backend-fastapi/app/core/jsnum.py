"""Numbers and local timestamps written the way the NestJS JSON writes them."""

from datetime import UTC, datetime

from app.common.interceptors.response import iso_utc


def number(value):
    """Number(x): 1200.00 is 1200."""
    result = float(value or 0)
    return int(result) if result.is_integer() else result


def local_iso(value: datetime | None) -> str | None:
    """An app-written `timestamp` column holds local wall-clock time."""
    return iso_utc(value.astimezone(UTC)) if value else None


def to_number(value):
    """JavaScript's Number(), for DTO fields marked @Type(() => Number)."""
    if value is None:
        return None
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return 0
        try:
            value = float(text)
        except ValueError:
            return float("nan")
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value if isinstance(value, (int, float)) else float("nan")
