"""Supply entities: tables, status rules, relations and the SQL fragments shared by queries."""

LIST_LIMIT = 200
STOCK_PERMISSION = "tenant:pharmacy.inventory:stock"
SUPPLY_URL = "/pharmacy/supply"
NONE = "00000000-0000-0000-0000-000000000000"

REQUISITION_STATUSES = ("Draft", "Submitted", "Approved", "Partially Dispatched", "Fulfilled",
                        "Cancelled")
DISPATCH_STATUSES = ("In Transit", "Received", "Cancelled")
KINDS = ("received", "back", "adjusted", "sent", "writeoff", "note")

ALLOWED_FROM = {
    "edit": (("Draft",), "edited"),
    "submit": (("Draft",), "submitted"),
    "approve": (("Submitted",), "approved"),
    "dispatch": (("Approved", "Partially Dispatched"), "dispatched against"),
    "cancel": (("Draft", "Submitted", "Approved", "Partially Dispatched"), "cancelled"),
}
ITEM_TABLES = {"req": ("pharmacy_requisition_items", "requisitionId"),
               "note": ("pharmacy_dispatch_note_items", "dispatchNoteId")}
RECORD_TABLES = {"req": "pharmacy_requisitions", "note": "pharmacy_dispatch_notes"}

REQ_RELATIONS = {
    "pharmacy": ("pharmacy_locations", "pharmacyId"),
    "sourceWarehouse": ("pharmacy_warehouses", "sourceWarehouseId"),
    "sourcePharmacy": ("pharmacy_locations", "sourcePharmacyId"),
}
NOTE_RELATIONS = {
    "sourceWarehouse": ("pharmacy_warehouses", "sourceWarehouseId"),
    "sourcePharmacy": ("pharmacy_locations", "sourcePharmacyId"),
    "destinationWarehouse": ("pharmacy_warehouses", "destinationWarehouseId"),
    "destinationPharmacy": ("pharmacy_locations", "destinationPharmacyId"),
    "requisition": ("pharmacy_requisitions", "requisitionId"),
}

NOTE_JOINS = (
    ' LEFT JOIN pharmacy_warehouses sw ON sw.id = n."sourceWarehouseId" AND sw."deletedAt" IS NULL'
    ' LEFT JOIN pharmacy_locations sp ON sp.id = n."sourcePharmacyId" AND sp."deletedAt" IS NULL'
    ' LEFT JOIN pharmacy_warehouses dw ON dw.id = n."destinationWarehouseId"'
    ' AND dw."deletedAt" IS NULL'
    ' LEFT JOIN pharmacy_locations dp ON dp.id = n."destinationPharmacyId"'
    ' AND dp."deletedAt" IS NULL')

KIND_SQL = """CASE
    WHEN t."newStock" = t."previousStock" THEN 'note'
    WHEN t."type" = 'Adjustment' THEN 'adjusted'
    WHEN t."newStock" > t."previousStock" THEN
      CASE WHEN t."type" = 'Returned' OR t."referenceCode" LIKE 'DSP-%'
             OR t."referenceCode" LIKE 'PST-%' THEN 'back' ELSE 'received' END
    WHEN t."type" IN ('Write Off', 'Expired Removal') THEN 'writeoff'
    ELSE 'sent'
    END"""
MOVES = (f'SELECT t.*, {KIND_SQL} AS kind, t."newStock" - t."previousStock" AS delta'
         ' FROM pharmacy_stock_transactions t WHERE t."tenantId" = :tenant'
         ' AND t."warehouseId" = :warehouse AND t."pharmacyId" IS NULL AND t."batchId" = :batch'
         ' AND t."deletedAt" IS NULL')
