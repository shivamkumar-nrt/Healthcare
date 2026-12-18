"""Consumable entities: tables, SELECT lists and list-query configs."""

from app.common.pipes.pagination import Config

TABLE = "procedure_consumables"
TX_TABLE = "procedure_consumable_stock_transactions"
ENTITY = "procedure_consumable"
NEAR_EXPIRY_DAYS = 90
_COLUMNS = ("code", "name", "category", "unit", "manufacturer", "batchNo", "stockQty",
            "minStockLevel", "maxStockLevel", "reorderLevel", "purchasePrice", "issuePrice",
            "locationLabel", "status", "usageType", "isActive", "lastRestocked")
SELECT = ", ".join(
    ["c.id::text AS id", *(f'c."{k}"' for k in _COLUMNS),
     'c."expiryDate"::text AS "expiryDate"', 'c."supplierId"::text AS "supplierId"',
     'c."createdAt"', 'c."updatedAt"', 's.name AS "supplierName"',
     's.id IS NOT NULL AS "hasSupplier"'])
SOURCE = (f'{TABLE} c LEFT JOIN procedure_inventory_suppliers s ON s.id = c."supplierId"'
          ' AND s."deletedAt" IS NULL')
WHERE = ['c."tenantId" = :tenant', 'c."deletedAt" IS NULL']
PAGINATION = Config(
    columns={k: f'c."{k}"' for k in (*_COLUMNS, "expiryDate", "supplierId", "createdAt",
                                     "updatedAt")},
    sortable=("name", "code", "category", "stockQty", "issuePrice", "purchasePrice",
              "expiryDate", "status", "createdAt", "updatedAt"),
    searchable=("name", "code", "category", "manufacturer", "batchNo", "locationLabel"),
    filterable={"category": ("$eq", "$in"), "status": ("$eq", "$in"),
                "supplierId": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
TX_SELECT = ", ".join(
    ["t.id::text AS id", *(f't."{k}"' for k in (
        "code", "type", "quantity", "previousStock", "newStock", "unitPrice", "amount",
        "referenceType", "referenceId", "referenceCode", "reason", "notes", "transactionDate",
        "createdAt")),
     't."consumableId"::text AS "consumableId"', 'c.name AS "consumableName"'])
TX_PAGINATION = Config(
    columns={**{k: f't."{k}"' for k in (
        "transactionDate", "type", "quantity", "createdAt", "code", "referenceCode", "reason",
        "referenceType", "consumableId")}, "consumable.name": "c.name"},
    sortable=("transactionDate", "type", "quantity", "createdAt"),
    searchable=("code", "referenceCode", "reason", "consumable.name"),
    filterable={"type": ("$eq", "$in"), "referenceType": ("$eq", "$in"),
                "consumableId": ("$eq", "$in")},
    default_sort=(("createdAt", "DESC"),),
)
