"""Query validation for IPD reports."""

import re

from app.common.filters.errors import bad_request
from app.modules.ipd_reports.entity.ipd_reports_entity import MAX_WINDOW_DAYS


def window_days(value: str | None) -> int:
    if not value:
        return 30
    if not re.fullmatch(r"\d{1,3}", value, re.ASCII):
        raise bad_request("Give the window as a whole number of days")
    if not 1 <= int(value) <= MAX_WINDOW_DAYS:
        raise bad_request(f"The window is between 1 and {MAX_WINDOW_DAYS} days")
    return int(value)
