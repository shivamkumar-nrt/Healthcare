"""Medicine entity: table names, column lists, list-query config and constants."""

from app.common.pipes.pagination import Config

TABLE = "pharmacy_medicines"

COLUMNS = ("name", "code", "category", "manufacturer", "batchNo", "stockQty", "mrp", "status",
           "expiryDate", "rackLocation", "createdAt", "updatedAt", "genericName", "composition",
           "barcode", "schedule", "isActive", "supplierId", "isNarcotic", "itemCategory")
EQ = ("$eq",)
IN = ("$eq", "$in")
CONFIG = Config(
    columns={c: f'medicine."{c}"' for c in COLUMNS},
    sortable=("name", "code", "category", "manufacturer", "batchNo", "stockQty", "mrp", "status",
              "expiryDate", "rackLocation", "createdAt", "updatedAt"),
    searchable=("name", "code", "genericName", "composition", "manufacturer", "batchNo", "barcode"),
    filterable={"category": IN, "schedule": IN, "status": IN, "isActive": EQ,
                "supplierId": EQ, "manufacturer": IN, "isNarcotic": EQ, "itemCategory": IN,
                "rackLocation": ("$eq", "$ilike")},
    default_sort=(("createdAt", "DESC"),),
)
WITH_SUPPLIER = ('medicine.*, supplier.name AS "supplierName"',
                 'pharmacy_medicines medicine LEFT JOIN pharmacy_suppliers supplier'
                 ' ON supplier.id = medicine."supplierId" AND supplier."deletedAt" IS NULL')

STATUS_KEYS = {"In Stock": "inStock", "Low Stock": "lowStock", "Out of Stock": "outOfStock",
               "Near Expiry": "nearExpiry", "Expired": "expired"}

BATCH_KEYS = ("batchNo", "expiryDate", "mfgDate", "mrp", "purchasePrice", "sellingPrice",
              "supplierId")

SAMPLE = {
    "name": "Paracetamol 500mg", "genericName": "Paracetamol", "category": "Tablet",
    "manufacturer": "Cipla Ltd", "batchNo": "CP-2026-A1001", "hsnCode": "3004", "schedule": "OTC",
    "composition": "Paracetamol 500mg", "strength": "500mg", "packSize": "1*10",
    "purchaseUnitLabel": "strip", "salesUnitLabel": "tablet", "unitsPerPurchaseUnit": 10,
    "mrp": 35, "purchasePrice": 18, "sellingPrice": 35, "gstPercent": 12, "stockQty": 10,
    "warehouseId": "", "minStockLevel": 50, "maxStockLevel": 500, "reorderLevel": 80,
    "expiryDate": "2027-12-31", "mfgDate": "2026-01-01", "rackLocation": "A1-S3", "supplierId": "",
    "isActive": True, "barcode": "8901234567001", "prescriptionRequired": False,
    "storageCondition": "Store below 30C, protect from moisture", "sideEffects": "Nausea",
    "contraindications": "Known hypersensitivity",
}
