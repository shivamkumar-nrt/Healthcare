from typing import Any


def success(data: Any, message: str = "Success", status_code: int = 200) -> dict:
    return {"statusCode": status_code, "message": message, "data": data, "error": None}


def paginated(rows: list, meta: dict, links: dict, message: str) -> dict:
    return {"statusCode": 200, "message": message, "data": rows, "meta": meta,
            "links": links, "error": None}


def iso_utc(value) -> str | None:
    """A database-written UTC timestamp, as JavaScript serialises a Date."""
    return f"{value:%Y-%m-%dT%H:%M:%S}.{value.microsecond // 1000:03d}Z" if value else None
