"""Request validation schemas for the pharmacy reports."""

from app.core.pharmacy_http import choice, date_field, text_field, uuid_field
from app.modules.pharmacy_core2_reports.entity.pharmacy_core2_reports_entity import GROUPINGS

RANGE = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
AGEING = {"warehouseId": uuid_field("warehouseId", True), **RANGE}
MARGIN = {"branchId": uuid_field("branchId", True), **RANGE}

PERIOD = {"dateFrom": date_field("dateFrom"), "dateTo": date_field("dateTo"),
          "branchId": uuid_field("branchId", True)}
SALES = {"groupBy": choice("groupBy", GROUPINGS, True),
         "manufacturer": text_field("manufacturer", 160), **PERIOD}
CLOSING = {"asOfDate": date_field("asOfDate"), "branchId": uuid_field("branchId", True)}
