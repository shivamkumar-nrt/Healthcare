"""Procedure packages: table, columns, SELECT lists and pagination config."""

from app.common.pipes.pagination import Config

STORED = ("branchId", "departmentId", "code", "name", "description", "procedures", "roomCharges",
          "packagePrice", "gstPercent", "taxRateId", "validityDays", "isActive")
SELECT = ", ".join(f'k."{c}"' for c in ("id", *STORED, "createdAt", "updatedAt")) + (
    ', d.name AS "departmentName", b.name AS "branchName"')
SOURCE = ('procedure_packages k'
          ' LEFT JOIN departments d ON d.id = k."departmentId" AND d."deletedAt" IS NULL'
          ' LEFT JOIN branches b ON b.id = k."branchId" AND b."deletedAt" IS NULL')
SCOPED = 'k."tenantId" = :tenant AND k."deletedAt" IS NULL'
PAGINATION = Config(
    columns={**{c: f'k."{c}"' for c in (*STORED, "createdAt")}, "department.name": "d.name"},
    sortable=("name", "code", "department.name", "packagePrice", "isActive", "createdAt"),
    searchable=("name", "code", "description", "department.name"),
    filterable={"departmentId": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
