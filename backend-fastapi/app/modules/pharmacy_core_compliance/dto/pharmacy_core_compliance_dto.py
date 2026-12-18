"""Request and query validation schemas for compliance."""

from app.core.dto import Field, boolean, number, string, uuid_value
from app.core.iso8601 import date_string

H1_QUERY = {
    "medicineId": Field(*uuid_value("medicineId"), optional=True),
    "dateFrom": Field(*date_string("dateFrom"), optional=True),
    "dateTo": Field(*date_string("dateTo"), optional=True),
}
POLICY = {
    "roleName": Field(*string("roleName", 120)),
    "maxDiscountPercent": Field(*number("maxDiscountPercent", 0, 100, decimals=None)),
    "requiresApprovalAbovePercent": Field(
        *number("requiresApprovalAbovePercent", 0, 100, decimals=None), optional=True),
    "isActive": Field(*boolean("isActive"), optional=True),
}
