"""Request validation schemas for the GST returns and the Tally export."""

from app.core import dto
from app.core.pharmacy_http import choice, date_field, text_field, uuid_field

DATES = {"dateFrom": date_field("dateFrom"), "dateTo": date_field("dateTo")}
PERIOD = {**DATES, "branchId": uuid_field("branchId", True)}
EXPORT_QUERY = {"mode": choice("mode", ("summary", "invoice"), True),
                "companyName": text_field("companyName", 255), **PERIOD}
LEDGER_MAP = {"map": dto.Field((lambda v: isinstance(v, dict), "map must be an object"))}
