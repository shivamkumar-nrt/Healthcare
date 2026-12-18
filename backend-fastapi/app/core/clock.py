"""Timestamps the way the NestJS app reads and writes them.

The database session is UTC. `createdAt`, `updatedAt` and `deletedAt` hold UTC
wall-clock and are read as UTC (use `response.iso_utc` for them). Every other
`timestamp` (without zone) column holds the server's local wall-clock, which
node-pg reads back as local time; that half is kept here.
"""

from datetime import UTC, datetime


def now_local() -> datetime:
    """What `new Date()` puts in a `timestamp` column."""
    return datetime.now()


def now_utc() -> datetime:
    """For `timestamptz` columns."""
    return datetime.now(UTC)


def iso(value: datetime | None) -> str | None:
    """`Date.toJSON()` of a column value; a naive value is local time."""
    if value is None:
        return None
    value = value.astimezone(UTC)
    return f"{value:%Y-%m-%dT%H:%M:%S}.{value.microsecond // 1000:03d}Z"
