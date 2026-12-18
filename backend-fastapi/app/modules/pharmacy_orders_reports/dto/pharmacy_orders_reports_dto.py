"""Query validation schemas for the pharmacy reports."""

from app.core.pharmacy_http import date_field, money, uuid_field

DAY_END = {"date": date_field("date", True), "branchId": uuid_field("branchId", True),
           "pharmacyId": uuid_field("pharmacyId", True)}
CREDIT = {"asOf": date_field("asOf", True), "branchId": uuid_field("branchId", True),
          "minOutstanding": money("minOutstanding", decimals=None)}
KPIS = {"branchId": uuid_field("branchId", True), "dateFrom": date_field("dateFrom", True),
        "dateTo": date_field("dateTo", True)}
