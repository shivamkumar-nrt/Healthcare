"""@IsISO8601 (validator.js, non-strict) and `new Date(value)` for what it accepts."""

import datetime as dt
import re

_ISO8601 = re.compile(
    r"([+-]?[0-9]{4}(?![0-9]{2}\b))"
    r"((?P<dash>-?)((0[1-9]|1[0-2])((?P=dash)([12][0-9]|0[1-9]|3[01]))?"
    r"|W([0-4][0-9]|5[0-3])(-?[1-7])?"
    r"|(00[1-9]|0[1-9][0-9]|[12][0-9]{2}|3([0-5][0-9]|6[1-6])))"
    r"([T\s]((([01][0-9]|2[0-3])((?P<colon>:?)[0-5][0-9])?|24:?00)([.,][0-9]+(?!:))?)?"
    r"((?(colon)(?P=colon))[0-5][0-9]([.,][0-9]+)?)?"
    r"([zZ]|([+-])([01][0-9]|2[0-3]):?([0-5][0-9])?)?)?)?")


def rule(key: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(_ISO8601.fullmatch(v)),
             f"{key} must be a valid ISO 8601 date string"),)


def parse(value: str) -> dt.datetime:
    """The instant, timezone-aware. A date alone is UTC midnight and a time without a
    zone is local, as in JavaScript. Raises ValueError where NestJS would fail to save."""
    found = dt.datetime.fromisoformat(value)
    if found.tzinfo is None:
        if len(value) <= 10:
            return found.replace(tzinfo=dt.UTC)
        return found.astimezone()
    return found


def local_naive(value: dt.datetime) -> dt.datetime:
    """How node-postgres stores a Date in a `timestamp` column."""
    return value.astimezone().replace(tzinfo=None)
