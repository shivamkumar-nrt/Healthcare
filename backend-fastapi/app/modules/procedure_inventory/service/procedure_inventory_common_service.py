"""Shared by the four procedure-inventory services."""

import logging
from datetime import UTC, datetime

from app.core import tabular
from app.core.activity import log_activity
from app.common.filters.errors import ApiError, bad_request
from app.core.tabular import row_error_message
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number

logger = logging.getLogger("klinivate")


def number(value):
    return None if value is None else plain_number(value)


def local_time(value):
    """Zoneless columns NestJS writes and reads as server-local time."""
    return iso_utc(value.astimezone(UTC)) if value else None


def as_text(value):
    return None if value is None else str(value)


def today_utc() -> str:
    return datetime.now(UTC).date().isoformat()


def trimmed(body: dict, key: str) -> str | None:
    return (body.get(key) or "").strip() or None


def coalesce(body: dict, key: str, otherwise):
    value = body.get(key)
    return otherwise if value is None else value


def log(conn, request, user, action, entity_type, entity_id, old, new):
    def journal(data):
        # NestJS journals a Date object as {}.
        if data is None:
            return None
        return {k: {} if v is not None and k in ("lastRestocked", "transactionDate") else v
                for k, v in data.items()}

    log_activity(conn, request, user, action, entity_type, entity_id, journal(old), journal(new))


def csv_export(prefix: str, header: list[str], rows: list[list]) -> dict:
    def cell(value) -> str:
        value = tabular.text_of(value)
        if any(c in value for c in ',"\n'):
            return '"' + value.replace('"', '""') + '"'
        return value

    content = "\n".join([",".join(header), *(",".join(cell(v) for v in row) for row in rows)])
    return {
        "fileName": f"{prefix}-{today_utc()}.csv",
        "contentType": "text/csv",
        "base64": __import__("base64").b64encode(content.encode()).decode(),
    }


# ── Import cells ─────────────────────────────────────────────────────────────

def cell(row: dict, key: str) -> str:
    return tabular.text_of(row.get(tabular.header_key(key), ""))


def optional_string(row, key):
    return cell(row, key).strip() or None


def optional_boolean(row, key):
    value = cell(row, key).strip().lower()
    return value in ("true", "1", "yes", "y", "active") if value else None


def optional_number(row, key):
    value = cell(row, key).strip()
    if not value:
        return None
    try:
        parsed = float(value)
    except ValueError:
        parsed = None
    if parsed is None or parsed != parsed or parsed in (float("inf"), float("-inf")):
        raise bad_request("Numeric import values must be valid numbers.")
    return plain_number(parsed)


def optional_integer(row, key):
    value = optional_number(row, key)
    return None if value is None else int(value)


def optional_date(row, key):
    value = cell(row, key).strip()
    return value[:10] if value[:4].isdigit() and value[4:5] == "-" else (value or None)


def run_import(filename: str, data: bytes, required: tuple, one_row) -> dict:
    """`one_row(row)` returns "createdCount" or "updatedCount"."""
    result = {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
              "rowErrors": []}
    for index, row in enumerate(tabular.parse_rows(filename, data, required)):
        try:
            result[one_row(row)] += 1
            result["successCount"] += 1
        except Exception as error:  # one bad row must not stop the file
            if not isinstance(error, ApiError):
                logger.error("Procedure inventory import row failed", exc_info=error)
            result["failureCount"] += 1
            result["rowErrors"].append({
                "row": index + 2,
                "message": row_error_message(error),
            })
    return result
