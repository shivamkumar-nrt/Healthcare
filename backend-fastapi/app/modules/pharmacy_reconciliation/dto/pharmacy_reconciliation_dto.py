"""Request validation schemas for the payments register and the purchase match."""

from app.core.pharmacy_http import choice, date_field, money, uuid_field, whole
from app.modules.pharmacy_reconciliation.entity.pharmacy_reconciliation_entity import ENTRY_TYPES, METHODS, STATUSES

# An own field reports before an inherited one.
FILTER = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True),
          "method": choice("method", METHODS, True),
          "entryType": choice("entryType", ENTRY_TYPES, True),
          "operatorId": uuid_field("operatorId", True), "branchId": uuid_field("branchId", True),
          "pharmacyId": uuid_field("pharmacyId", True)}
LIST_QUERY = {"sortBy": choice("sortBy", ("date", "amount"), True),
              "sortOrder": choice("sortOrder", ("ASC", "DESC"), True),
              "limit": whole("limit", 1, 500), **FILTER}
PURCHASE_QUERY = {"supplierId": uuid_field("supplierId", True),
                  "status": choice("status", STATUSES, True),
                  "tolerancePercent": money("tolerancePercent", True, 0, 10, None),
                  "toleranceAmount": money("toleranceAmount", True, 0, 1000, None),
                  "limit": whole("limit", 1, 500),
                  "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
NUMBERS = "limit tolerancePercent toleranceAmount"
