"""Consultation service entity: table mapping, column lists and list-query config."""

from app.core import service_catalogue as catalogue
from app.common.pipes.pagination import Config

TABLE = "consultation_services"
VISIT_TYPES = ("New Visit", "Follow-up", "Walk-in", "Emergency", "Teleconsult")
OWN = ("code", "name", "visitType", "price", "gstPercent", "taxRateId", "durationMinutes",
       "notes", "description", "departmentId", "isActive")
STORED = (*OWN, *catalogue.KEYS)
ARRAYS = ("branchIds", "eligibleStaffIds")
JSON_COLUMNS = ("branchPrices", "incentives")

SELECT = ", ".join(
    [f's."{c}"::text[] AS "{c}"' if c in ARRAYS else f's."{c}"'
     for c in ("id", *STORED, "createdAt", "updatedAt")]
) + ', d.name AS "departmentName"'
SOURCE = ('consultation_services s LEFT JOIN departments d'
          ' ON d.id = s."departmentId" AND d."deletedAt" IS NULL')
SCOPED = 's."tenantId" = :tenant AND s."deletedAt" IS NULL'
PAGINATION = Config(
    columns={c: f's."{c}"' for c in (*STORED, "createdAt", "updatedAt")},
    sortable=("code", "name", "visitType", "price", "isActive", "createdAt", "updatedAt"),
    searchable=("code", "name", "visitType"),
    filterable={"isActive": ("$eq",), "departmentId": ("$eq",), "visitType": ("$eq", "$in")},
    default_sort=(("name", "ASC"),),
    max_limit=200,
)
