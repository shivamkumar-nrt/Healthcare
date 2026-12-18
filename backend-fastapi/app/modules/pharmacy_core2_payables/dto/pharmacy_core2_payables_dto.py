"""Request validation schemas for the payables queries."""

from app.core.pharmacy_http import choice, date_field, flag, uuid_field, whole
from app.modules.pharmacy_core2_payables.entity.pharmacy_core2_payables_entity import STATUSES

BILLS = {"supplierId": uuid_field("supplierId", True),
         "status": choice("status", STATUSES, True),
         "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True),
         "outstandingOnly": flag("outstandingOnly")}
DUE = {"asOfDate": date_field("asOfDate", True), "withinDays": whole("withinDays", 1, 365),
       "supplierId": uuid_field("supplierId", True)}
AGEING = {"asOfDate": date_field("asOfDate", True), "supplierId": uuid_field("supplierId", True)}
STATEMENT = {"dateFrom": date_field("dateFrom"), "dateTo": date_field("dateTo")}
