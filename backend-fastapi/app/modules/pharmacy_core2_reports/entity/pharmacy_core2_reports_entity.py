"""Report entities: groupings and the shared SQL fragments of the sales and closing-stock reports."""

GROUPINGS = ("item", "category", "operator", "tender", "doctor", "patient", "day", "month",
             "branch", "department", "manufacturer")

SALE_LINES = '''
SELECT s.id "saleId", s.kind::text, s."createdAt", s."prescriptionId", s."createdBy",
       s."paymentMethod"::text tender, s."patientId", s."customerName", s."branchId",
       s."totalAmount" "saleTotal", br.name "branchName", i.id "itemId", i."medicineId",
       i."medicineName", i.qty, i.subtotal, i."discountAmount", i."taxableValue", i."gstAmount",
       i."totalAmount", m.category::text, m.manufacturer, m."salesUnitLabel",
       m."purchaseUnitLabel", m."unitsPerPurchaseUnit",
       COALESCE(b."purchasePrice", m."purchasePrice", 0) "unitCost"
  FROM pharmacy_pos_sales s
  LEFT JOIN pharmacy_pos_sale_items i ON i."saleId" = s.id AND i."deletedAt" IS NULL
  LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId" AND m."deletedAt" IS NULL
  LEFT JOIN pharmacy_medicine_batches b ON b.id = i."batchId" AND b."deletedAt" IS NULL
  LEFT JOIN branches br ON br.id = s."branchId" AND br."deletedAt" IS NULL
 WHERE s."tenantId" = :t AND s."deletedAt" IS NULL
   AND DATE(s."createdAt") BETWEEN :from AND :to'''


AT_BRANCH = '''(x."pharmacyId" IN (SELECT id FROM pharmacy_locations WHERE "tenantId" = :t
        AND "branchId" = :b AND "deletedAt" IS NULL)
  OR (x."pharmacyId" IS NULL AND x."departmentStoreId" IN (SELECT id FROM pharmacy_department_stores
        WHERE "tenantId" = :t AND "branchId" = :b))
  OR (x."pharmacyId" IS NULL AND x."departmentStoreId" IS NULL AND (x."warehouseBranchId" = :b
        OR x."warehouseId" IN (SELECT id FROM pharmacy_warehouses WHERE "tenantId" = :t
                               AND "branchId" = :b))))'''
