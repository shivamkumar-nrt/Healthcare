"""Equipment entities: tables, SELECT lists and list-query configs."""

from app.common.pipes.pagination import Config

TABLE = "procedure_equipment_assets"
ENTITY = "procedure_equipment_asset"
_PLAIN = ("code", "name", "category", "locationLabel", "manufacturer", "modelNumber",
          "serialNumber", "status", "maintenanceNotes", "isActive")
RELATIONS = ("departmentId", "branchId", "supplierId")
SELECT = ", ".join(
    ['e.id::text AS id', *(f'e."{c}"' for c in _PLAIN),
     *(f'e."{c}"::text AS "{c}"' for c in (*RELATIONS, "purchaseDate", "warrantyExpiryDate")),
     'e."createdAt"', 'e."updatedAt"', 'd.name AS "departmentName"', 'b.name AS "branchName"',
     's.name AS "supplierName"', 'd.id IS NOT NULL AS "hasDepartment"',
     'b.id IS NOT NULL AS "hasBranch"', 's.id IS NOT NULL AS "hasSupplier"'])
SOURCE = (
    f'{TABLE} e LEFT JOIN departments d ON d.id = e."departmentId" AND d."deletedAt" IS NULL'
    ' LEFT JOIN branches b ON b.id = e."branchId" AND b."deletedAt" IS NULL'
    ' LEFT JOIN procedure_inventory_suppliers s ON s.id = e."supplierId"'
    ' AND s."deletedAt" IS NULL')
WHERE = ['e."tenantId" = :tenant', 'e."deletedAt" IS NULL']
PAGINATION = Config(
    columns={**{c: f'e."{c}"' for c in (*_PLAIN, *RELATIONS, "createdAt", "updatedAt")},
             "department.name": "d.name", "branch.name": "b.name"},
    sortable=("name", "code", "category", "status", "department.name", "branch.name",
              "createdAt", "updatedAt"),
    searchable=("name", "code", "category", "manufacturer", "modelNumber", "serialNumber",
                "locationLabel", "department.name", "branch.name"),
    filterable={"status": ("$eq", "$in"), "departmentId": ("$eq", "$in"),
                "branchId": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)

LOG_TABLE = "procedure_equipment_maintenance_logs"
LOG_COLUMNS = ('id::text AS id, "serviceDate"::text AS "serviceDate", "vendorName",'
               ' "engineerName", notes, "nextDueDate"::text AS "nextDueDate",'
               ' "statusBefore", "statusAfter", "createdAt"')
