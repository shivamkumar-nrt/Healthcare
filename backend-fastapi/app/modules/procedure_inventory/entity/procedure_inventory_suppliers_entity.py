"""Supplier entities: table, SELECT list and list-query config."""

from app.common.pipes.pagination import Config
from app.modules.procedure_inventory.entity.procedure_inventory_entity import LIVE

TABLE = "procedure_inventory_suppliers"
ENTITY = "procedure_inventory_supplier"
_COLUMNS = ("code", "name", "contactPerson", "phone", "email", "address", "gstin",
            "licenseNumber", "status", "rating", "totalOrders", "paymentTerms", "isActive")
SELECT = ", ".join(["id::text AS id", *(f'"{c}"' for c in _COLUMNS),
                    '"lastOrderDate"::text AS "lastOrderDate"', '"createdAt"', '"updatedAt"'])
WHERE = ['"tenantId" = :tenant', LIVE]
PAGINATION = Config(
    columns={c: f'"{c}"' for c in (*_COLUMNS, "lastOrderDate", "createdAt")},
    sortable=("name", "code", "status", "totalOrders", "lastOrderDate", "createdAt"),
    searchable=("name", "code", "contactPerson", "phone", "email", "gstin", "licenseNumber"),
    filterable={"status": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
