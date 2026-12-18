"""Report day ranges (ipd-reports.ts) and the start of a clinic day."""

import re
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.common.filters.errors import bad_request

MAX_REPORT_DAYS = 366


def _day_number(value: str) -> int:
    """Date.UTC(y, m - 1, d) as days: an impossible month or day rolls over."""
    year, month, day = (int(part) for part in value.split("-"))
    year, month = year + (month - 1) // 12, (month - 1) % 12 + 1
    return date(year, month, 1).toordinal() + day - 1


def day_range(start: str | None, end: str | None, today: str) -> tuple[str, str, int]:
    """(from, to, days), the last 30 days ending today unless said otherwise; else 400."""
    end = today if end is None else end
    # An unreadable `to` with no `from` is a server error in NestJS too.
    start = date.fromordinal(_day_number(end) - 29).isoformat() if start is None else start
    for value in (start, end):
        found = re.fullmatch(r"(\d{4})-(\d\d)-(\d\d)", value, re.ASCII)
        if not found or not (1 <= int(found[2]) <= 12 and 1 <= int(found[3]) <= 31):
            raise bad_request("Use dates as YYYY-MM-DD")
        try:
            date(int(found[1]), int(found[2]), int(found[3]))
        except ValueError:
            raise bad_request("That date does not exist") from None
    days = _day_number(end) - _day_number(start) + 1
    if days < 1:
        raise bad_request("The end date is before the start date")
    if days > MAX_REPORT_DAYS:
        raise bad_request(f"A report covers at most {MAX_REPORT_DAYS} days")
    return start, end, days


def shift(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def day_start(day: str, zone: str) -> datetime:
    """The naive UTC instant at which the clinic's wall clock reads `day` 00:00."""
    try:
        clinic = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        clinic = ZoneInfo("Asia/Kolkata")
    wall = datetime.fromisoformat(day).replace(tzinfo=UTC)

    def offset(instant):
        return instant.astimezone(clinic).utcoffset()

    return (wall - offset(wall - offset(wall))).replace(tzinfo=None)
