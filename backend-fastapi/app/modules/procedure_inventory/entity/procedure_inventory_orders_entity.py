"""Purchase order entities: tables, SELECT list and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "procedure_consumable_purchase_orders"
ITEMS = "procedure_consumable_purchase_order_items"
ENTITY = "procedure_consumable_purchase_order"
_PLAIN = ("code", "status", "subtotal", "gstAmount", "totalAmount", "notes")
_DATES = ("orderDate", "expectedDelivery", "receivedDate")
SELECT = ", ".join(
    ["o.id::text AS id", *(f'o."{k}"' for k in _PLAIN),
     *(f'o."{k}"::text AS "{k}"' for k in (*_DATES, "supplierId")), 'o."createdAt"',
     'o."updatedAt"', 's.name AS "supplierName"', 's.id IS NOT NULL AS "hasSupplier"',
     'o."receivedBy"::text AS "receivedBy"'])
SOURCE = (f'{TABLE} o LEFT JOIN procedure_inventory_suppliers s ON s.id = o."supplierId"'
          ' AND s."deletedAt" IS NULL')
WHERE = ['o."tenantId" = :tenant', 'o."deletedAt" IS NULL']
PAGINATION = Config(
    columns={**{k: f'o."{k}"' for k in (*_PLAIN, "orderDate", "createdAt", "supplierId")},
             "supplier.name": "s.name"},
    sortable=("code", "orderDate", "status", "totalAmount", "createdAt"),
    searchable=("code", "supplier.name"),
    filterable={"status": ("$eq", "$in"), "supplierId": ("$eq", "$in")},
    default_sort=(("createdAt", "DESC"),),
)
