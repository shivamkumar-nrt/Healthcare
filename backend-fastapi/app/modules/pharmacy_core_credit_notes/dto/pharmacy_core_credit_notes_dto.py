"""Credit note list query schema."""

from app.core.pharmacy_http import date_field, uuid_field

QUERY = {"saleId": uuid_field("saleId", True), "branchId": uuid_field("branchId", True),
         "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
