"""The lab's CSV downloads."""

import base64
import re
from datetime import UTC, datetime


def export_query(query: dict) -> dict:
    limit = query["limit"]
    return {**query, "page": 1, "limit": 10000 if limit is None else min(limit, 10000)}


def _cell(value) -> str:
    """String(value), as JavaScript prints numbers."""
    if value is None:
        raw = ""
    elif isinstance(value, bool):
        raw = "true" if value else "false"
    elif isinstance(value, float) and value.is_integer():
        raw = str(int(value))
    else:
        raw = str(value)
    if not re.search('[",\r\n]', raw):
        return raw
    return '"' + raw.replace('"', '""') + '"'


def export(prefix: str, headers: list[str], data: list[list]) -> dict:
    body = "\r\n".join(",".join(_cell(v) for v in row) for row in [headers, *data])
    return {
        "fileName": f"{prefix}-{datetime.now(UTC).date()}.csv", "mimeType": "text/csv",
        "contentBase64": base64.b64encode(body.encode()).decode(),
    }
