"""Request validation schema for pharmacy auto-posting."""

from app.core.pharmacy_http import date_field, flag

PERIOD = {"from": date_field("from", True), "to": date_field("to", True)}
RUN = {"dryRun": flag("dryRun"), **PERIOD}
