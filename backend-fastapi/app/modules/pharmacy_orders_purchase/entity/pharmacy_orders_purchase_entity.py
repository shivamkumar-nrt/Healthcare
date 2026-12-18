"""Purchase order entity: tables, constants and list-query config."""

from app.common.pipes.pagination import Config

ORDERS = "pharmacy_purchase_orders"
ITEMS = "pharmacy_purchase_order_items"
URL = "/pharmacy/purchase/orders"

STATUSES = ("Draft", "Ordered", "Partially Received", "Received", "Cancelled")

CONFIG = Config(
    columns={name: f'po."{name}"' for name in (
        "code", "orderDate", "expectedDelivery", "receivedDate", "status", "totalAmount",
        "createdAt", "updatedAt", "notes", "supplierId")},
    sortable=("code", "orderDate", "expectedDelivery", "receivedDate", "status", "totalAmount",
              "createdAt", "updatedAt"),
    searchable=("code", "notes"),
    filterable={"supplierId": ("$eq",), "status": ("$eq", "$in"), "orderDate": ("$gte", "$lte"),
                "expectedDelivery": ("$gte", "$lte")},
    default_sort=(("createdAt", "DESC"),),
)
