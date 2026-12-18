"""ISO dates the way class-validator accepts them and `new Date(string)` reads them."""

import re
from datetime import UTC, datetime, timedelta, timezone

# validator.js isISO8601, the non-strict form @IsDateString uses.
_ISO8601 = re.compile(
    r"^([\+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?|W([0-4]\d|5[0-3])"
    r"(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))([T\s]((([01]\d|2[0-3])((:?)[0-5]\d)?"
    r"|24:?00)([\.,]\d+(?!:))?)?(\17[0-5]\d([\.,]\d+)?)?([zZ]|([\+-])([01]\d|2[0-3]):?([0-5]\d)?)?)?)?$",
    re.ASCII,
)
_DATE = re.compile(r"(\d{4})(?:-(\d\d)(?:-(\d\d))?)?", re.ASCII)
_DATE_TIME = re.compile(
    r"(\d{4})-(\d\d)-(\d\d)[Tt\s](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?([Zz]|[+-]\d\d:?\d\d)?",
    re.ASCII,
)


def is_iso8601(value) -> bool:
    return isinstance(value, str) and bool(_ISO8601.match(value))


def parse(value: str) -> datetime | None:
    """An aware datetime, or None where JavaScript gives Invalid Date."""
    found = _DATE.fullmatch(value)
    if found:  # a bare date is midnight UTC
        year, month, day = int(found[1]), int(found[2] or 1), int(found[3] or 1)
        hour = minute = second = millis = 0
        zone = UTC
    else:
        found = _DATE_TIME.fullmatch(value)
        if not found:
            return None
        year, month, day, hour, minute = (int(found[i]) for i in range(1, 6))
        second = int(found[6] or 0)
        millis = int((found[7] or "").ljust(3, "0")[:3])
        zone = None
        if found[8] in ("Z", "z"):
            zone = UTC
        elif found[8]:
            digits = found[8][1:].replace(":", "")
            offset = timedelta(hours=int(digits[:2]), minutes=int(digits[2:]))
            zone = timezone(offset if found[8][0] == "+" else -offset)
    midnight_next = hour == 24 and not (minute or second or millis)
    if not (1 <= month <= 12 and 1 <= day <= 31 and (hour < 24 or midnight_next)
            and minute < 60 and second < 60 and year >= 1):
        return None
    # V8 rolls 30 February over into March.
    moment = datetime(year, month, 1) + timedelta(
        days=day - 1, hours=hour, minutes=minute, seconds=second, milliseconds=millis)
    return moment.replace(tzinfo=zone) if zone else moment.astimezone()


def to_local(value: datetime) -> datetime:
    """Naive local wall-clock time, as TypeORM stores a `timestamp` column."""
    return value.astimezone().replace(tzinfo=None)
