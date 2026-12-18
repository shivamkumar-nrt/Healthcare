"""Notification entity: column lists, list-query config and constants."""

from app.common.pipes.pagination import Config

TABLE = "notifications"
SELECT = ('id, title, message, type, "entityType", "entityId", "actionLabel", "actionUrl",'
          ' "readAt", "createdAt", "updatedAt"')
_SORTABLE = ("title", "type", "readAt", "createdAt", "updatedAt")
PAGINATION = Config(
    columns={**{c: f'"{c}"' for c in _SORTABLE}, "message": "message", "tenantId": '"tenantId"'},
    sortable=_SORTABLE,
    searchable=("title", "message"),
    default_sort=(("createdAt", "DESC"),),
    filterable={"tenantId": ("$eq",), "type": ("$eq",), "readAt": ("$null", "$not")},
    default_limit=20,
)
OWN = '"tenantId" = :tenant AND "userId" = :user AND "deletedAt" IS NULL'

DOCTOR_PATTERNS = ["%doctor%", "%dermatolog%", "%aesthetic consultant%"]
DISPENSE = "tenant:pharmacy.dispensing:issue"
STOCK_EVENTS = {"Out of Stock": "pharmacy_out_of_stock", "Near Expiry": "pharmacy_near_expiry",
                "Expired": "pharmacy_expired"}
