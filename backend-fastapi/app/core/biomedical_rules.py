"""BRD 6.21 biomedical equipment: fixed values and pure rules. Port of biomedical.rules.ts."""

import math
import re
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

EQUIPMENT_STATUSES = ("In Service", "Under Maintenance", "Breakdown", "Out of Service", "Condemned")
MANUAL_STATUSES = ("In Service", "Under Maintenance", "Out of Service")
CRITICALITIES = ("Critical", "High", "Normal")
CONTRACT_TYPES = ("Warranty", "AMC", "CMC")
CONTRACT_FILTERS = ("Active", "Expiring", "Expired", "Renewal", "Cancelled")
RESULTS = ("Pass", "Fail")
TICKET_PRIORITIES = ("Low", "Medium", "High", "Critical")
TICKET_STATUSES = ("Open", "Assigned", "In Progress", "Resolved", "Closed", "Cancelled")
TICKET_NEXT = {
    "Open": ("Assigned", "In Progress", "Resolved", "Cancelled"),
    "Assigned": ("Assigned", "In Progress", "Resolved", "Cancelled"),
    "In Progress": ("Assigned", "Resolved", "Cancelled"),
    "Resolved": ("Closed", "In Progress"),
    "Closed": (),
    "Cancelled": (),
}
OPEN_TICKET_STATUSES = ("Open", "Assigned", "In Progress")
DEFAULT_SETTINGS = {"expiryAlertDays": 30, "pmDueSoonDays": 7}
DEFAULT_CATEGORIES = (
    ("Patient Monitor", 180, 365),
    ("Ventilator", 90, 365),
    ("Defibrillator", 90, 365),
    ("Infusion / Syringe Pump", 180, 365),
    ("ECG Machine", 180, 365),
    ("Anaesthesia Workstation", 90, 365),
    ("Imaging (X-Ray / C-Arm / USG)", 90, 365),
    ("Laboratory Analyser", 90, 180),
    ("Sterilizer / Autoclave", 90, 365),
    ("Suction Machine", 180, None),
    ("OT Light / OT Table", 180, None),
    ("Other", None, None),
)
DAILY_CHECK_MINUTES = 7 * 60 + 15

_PLAIN_DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)


def half_up(value: float) -> int:
    """Math.round."""
    return math.floor(value + 0.5)


def _day(date: str) -> datetime:
    """Date.parse(`${date}T00:00:00Z`): only a plain day parses; anything else is NaN."""
    if not _PLAIN_DATE.fullmatch(date):
        raise ValueError("Invalid time value")
    return datetime.fromisoformat(date).replace(tzinfo=UTC)


def add_days(date: str, days: int) -> str:
    """Raises (a 500, as RangeError does) for a value that is not a plain day."""
    return (_day(date) + timedelta(days=days)).date().isoformat()


def days_between(start: str, end: str):
    """Whole days from `start` to `end`; NaN (not an error) for a value that is not a plain day."""
    try:
        return half_up((_day(end) - _day(start)).total_seconds() / 86400)
    except ValueError:
        return math.nan


def is_daily_check_due(local_minutes: int) -> bool:
    return DAILY_CHECK_MINUTES <= local_minutes < DAILY_CHECK_MINUTES + 15


def pm_due_state(next_due: str, today: str, due_soon_days: int) -> str:
    days = days_between(today, next_due)
    if days < 0:
        return "Overdue"
    return "Due soon" if days <= due_soon_days else "Scheduled"


def ranges_overlap(a: tuple[str, str], b: tuple[str, str]) -> bool:
    return a[0] <= b[1] and b[0] <= a[1]


def downtime_minutes(reported_at: datetime, resolved_at: datetime) -> int:
    return max(0, half_up((resolved_at - reported_at) / timedelta(milliseconds=1) / 60000))


def percent(part: int, whole: int):
    if not whole or whole <= 0:
        return None
    return half_up(part / whole * 1000) / 10


def uptime_percent(period_minutes: int, down_minutes: int):
    if period_minutes <= 0:
        return None
    down = min(period_minutes, max(0, down_minutes))
    return half_up((period_minutes - down) / period_minutes * 1000) / 10


def format_number(prefix: str, value: int) -> str:
    return f"{prefix}-{value:06d}"


def utc_timestamp(moment: datetime) -> str:
    """Zoneless `timestamp` text for raw SQL, from a naive UTC instant (toISOString, no T or Z)."""
    return f"{moment:%Y-%m-%d %H:%M:%S}.{moment.microsecond // 1000:03d}"


def zone_offset_minutes(zone: str, at: datetime) -> int:
    """Minutes a time zone is ahead of UTC at a naive UTC instant; 0 for an unknown zone."""
    try:
        offset = at.replace(tzinfo=UTC).astimezone(ZoneInfo(zone)).utcoffset()
    except Exception:  # an unknown zone name: Intl throws and the rule says 0
        return 0
    return int(offset.total_seconds() // 60) if offset else 0


def clinic_day_start(date: str, zone: str) -> datetime:
    """The naive UTC instant a clinic-local day starts."""
    midnight = _day(date).replace(tzinfo=None)
    return midnight - timedelta(minutes=zone_offset_minutes(zone, midnight))


def overlap_minutes(start: datetime, end: datetime, low: datetime, high: datetime) -> int:
    s, e = max(start, low), min(end, high)
    return half_up((e - s) / timedelta(milliseconds=1) / 60000) if e > s else 0
