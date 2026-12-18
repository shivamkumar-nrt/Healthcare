"""Stock ledger and transfer entities: tables, relations, select lists and list-query config."""

from app.common.pipes.pagination import Config

TRANSFERS = "pharmacy_stock_transfers"
URL = "/pharmacy/transfers"
RELATIONS = {
    "medicine": ("medicineId", "pharmacy_medicines"),
    "batch": ("batchId", "pharmacy_medicine_batches"),
    "sourcePharmacy": ("sourcePharmacyId", "pharmacy_locations"),
    "destinationPharmacy": ("destinationPharmacyId", "pharmacy_locations"),
    "sourceWarehouse": ("sourceWarehouseId", "pharmacy_warehouses"),
}

LEDGER_COSTS = ("unitPrice", "amount")

CONFIG = Config(
    columns={**{name: f'tx."{name}"' for name in (
        "transactionDate", "createdAt", "type", "quantity", "newStock", "updatedAt", "code",
        "reason", "referenceCode", "referenceId", "referenceType", "medicineId", "batchId",
        "warehouseId", "pharmacyId", "sourcePharmacyId", "destinationPharmacyId",
        "previousStock")}, "medicine.name": "m.name", "medicine.code": "m.code"},
    sortable=("transactionDate", "createdAt", "type", "quantity", "newStock", "updatedAt"),
    searchable=("code", "reason", "referenceCode", "referenceId", "medicine.name",
                "medicine.code"),
    filterable={
        "type": ("$eq", "$in"), "referenceType": ("$eq", "$in"), "medicineId": ("$eq",),
        "batchId": ("$eq",), "warehouseId": ("$eq",), "pharmacyId": ("$eq", "$null"),
        "sourcePharmacyId": ("$eq",), "destinationPharmacyId": ("$eq",),
        "transactionDate": ("$gte", "$lte"), "previousStock": ("$gte",), "newStock": ("$lt",)},
    default_sort=(("transactionDate", "DESC"),),
)

SELECT = ('tx.*, m.name AS "medicineName", m."salesUnitLabel" AS "salesLabel",'
           ' m."purchaseUnitLabel" AS "purchaseLabel", m."unitsPerPurchaseUnit" AS pack,'
           ' p.name AS "pharmacyName", w.name AS "warehouseName"')
SOURCE = ('pharmacy_stock_transactions tx'
           ' LEFT JOIN pharmacy_medicines m ON m.id = tx."medicineId" AND m."deletedAt" IS NULL'
           ' LEFT JOIN pharmacy_locations p ON p.id = tx."pharmacyId" AND p."deletedAt" IS NULL'
           ' LEFT JOIN pharmacy_warehouses w ON w.id = tx."warehouseId" AND w."deletedAt" IS NULL')
