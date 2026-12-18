"""Pharmacy storage stock entity: table names and SELECT column lists."""

NODES = "pharmacy_storage_locations"
MEDICINE_COLUMNS = ('m.id AS "medicineId", m.name, m.code, m.strength, m."storageLocationId",'
                    ' m."rackLocation", m."salesUnitLabel", m."purchaseUnitLabel",'
                    ' m."unitsPerPurchaseUnit"')
HAS_PLACEMENTS = ('EXISTS (SELECT 1 FROM pharmacy_medicine_placements p WHERE p."tenantId" = :t'
                  ' AND p."medicineId" = m.id) AS "hasPlacements"')
