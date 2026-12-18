"""Request validation schema for the dashboard overview."""

from app.core import dto, iso_dates
from app.core.nest_rules import uuid_value

QUERY = {
    "appointmentDate": dto.Field(*iso_dates.rule("appointmentDate"), optional=True),
    "branchId": dto.Field(*uuid_value("branchId"), optional=True),
}
