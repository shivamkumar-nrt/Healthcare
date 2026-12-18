"""pharmacy.report-scheduling.ts: when a scheduled report next runs and which dates it covers."""

from datetime import date, datetime, timedelta, timezone

from app.common.filters.errors import bad_request

IST_OFFSET_MINUTES = 330


def add_days(iso: str, days: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=days)).isoformat()


def local_date(now: datetime, offset: int = IST_OFFSET_MINUTES) -> str:
    return (now.astimezone(timezone.utc) + timedelta(minutes=offset)).date().isoformat()


def local_hour_to_instant(iso: str, hour: int, offset: int = IST_OFFSET_MINUTES) -> datetime:
    start = datetime.fromisoformat(iso).replace(tzinfo=timezone.utc)
    return start + timedelta(hours=hour) - timedelta(minutes=offset)


def _matches(timing: dict, iso: str) -> bool:
    day = date.fromisoformat(iso)
    if timing["frequency"] == "daily":
        return True
    if timing["frequency"] == "weekly":
        weekday = (day.weekday() + 1) % 7  # JavaScript's 0 = Sunday
        wanted = timing.get("dayOfWeek")
        return weekday == (1 if wanted is None else wanted)
    wanted = timing.get("dayOfMonth")
    return day.day == (1 if wanted is None else wanted)


def next_run_at(timing: dict, after: datetime, offset: int = IST_OFFSET_MINUTES) -> datetime:
    """The first run strictly after `after`."""
    today = local_date(after, offset)
    for step in range(63):
        candidate = add_days(today, step)
        if not _matches(timing, candidate):
            continue
        instant = local_hour_to_instant(candidate, timing["hour"], offset)
        if instant > after:
            return instant
    raise bad_request("The schedule has no valid run time.")


def resolve_range(preset: str, run_date: str) -> dict:
    """The dates a run covers, from the clinic-local date it runs on."""
    yesterday = add_days(run_date, -1)
    if preset == "yesterday":
        return {"from": yesterday, "to": yesterday}
    if preset == "last7":
        return {"from": add_days(run_date, -7), "to": yesterday}
    if preset == "lastMonth":
        last = add_days(f"{run_date[:7]}-01", -1)
        return {"from": f"{last[:7]}-01", "to": last}
    return {"from": f"{yesterday[:7]}-01", "to": yesterday}
