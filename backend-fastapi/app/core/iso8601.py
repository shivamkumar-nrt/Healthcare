"""class-validator's @IsDateString (validator.js isISO8601, not strict)."""

import re

_ISO8601 = re.compile(
    r"([+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?"
    r"|W([0-4]\d|5[0-3])(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))"
    r"([T\s]((([01]\d|2[0-3])((:?)[0-5]\d)?|24:?00)([.,]\d+(?!:))?)?(\17[0-5]\d([.,]\d+)?)?"
    r"([zZ]|([+-])([01]\d|2[0-3]):?([0-5]\d)?)?)?)?", re.ASCII)


def date_string(key: str) -> tuple:
    """For a `dto.Field`."""
    return ((lambda v: isinstance(v, str) and bool(_ISO8601.fullmatch(v)),
             f"{key} must be a valid ISO 8601 date string"),)
