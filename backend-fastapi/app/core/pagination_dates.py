"""nestjs-paginate filters on a date column, which need the value converted first.

An ISO date-time becomes a Date in NestJS and is bound to the zoneless column as
server-local wall-clock; anything else reaches PostgreSQL as typed. The column is
left out of `Config.filterable`, so `meta` and `links` still echo what was sent.
"""

import re

from app.core import iso_dates
from app.common.pipes.pagination import _condition, _token

_ISO = re.compile(r"\d{4}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d(:[0-5]\d(\.\d+)?)?([+-][0-2]\d:[0-5]\d|Z)")


def _convert(match) -> str:
    try:
        return str(iso_dates.local_naive(iso_dates.parse(match[0])))
    except ValueError:
        return match[0]


def date_filter(query: dict, name: str, column: str, operators: tuple, params: dict) -> list[str]:
    """The WHERE terms (none or one) for `filter.<name>`; adds its values to `params`."""
    raw = (query["filter"] or {}).get(name)
    if raw is None:
        return []
    parts = []
    for index, item in enumerate(raw if isinstance(raw, list) else [raw]):
        comparator, suffix, operator, value = _token(item)
        if (operator != "$eq" and operator not in operators) or suffix:
            continue
        value = ",".join(_ISO.sub(_convert, v) for v in value.split(","))
        parts.append((comparator, _condition(column, operator, value, f"d_{name}{index}", params)))
    if not parts:
        return []
    joined = parts[0][1]
    for comparator, sql in parts[1:]:
        joined += f" {'OR' if comparator == '$or' else 'AND'} {sql}"
    return [f"({joined})"]
