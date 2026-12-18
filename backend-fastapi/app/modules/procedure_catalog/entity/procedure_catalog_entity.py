"""Procedure catalogue entity: table mapping, column lists, list-query config and constants."""

from app.core import service_catalogue as catalogue
from app.common.pipes.pagination import Config

CATEGORIES = ("Minor", "Major", "Day Care", "Surgical", "Diagnostic", "Consultation")
ANESTHESIA_TYPES = ("None", "Local", "General", "Spinal", "Sedation")
MATERIAL_CATEGORIES = ("Medicine", "Consumable", "Disposable", "Implant", "Instrument", "Suture",
                       "Anesthesia")
MATERIAL_UNITS = ("pcs", "ml", "mg", "strips", "vials", "sets", "pairs", "rolls", "sachets",
                  "ampoules", "units", "g", "kg", "L", "cylinders")
SESSION_STATUSES = ("Planned", "In Progress", "Completed")

SYSTEM_KEY = "aesthetic-consultation"
SYSTEM_DELETE_MESSAGE = (
    "Aesthetic Consultation is a default service and cannot be deleted. Mark it inactive instead."
)

LISTS = ("equipmentRequired", "materialsRequired", "preOpChecklist", "postOpInstructions",
         "sessions")
OWN = ("code", "name", "category", "departmentId", "description", "estimatedDurationMinutes",
       "baseCost", "gstPercent", "taxRateId", "anesthesiaRequired", "anesthesiaType",
       "consentRequired", "isActive")
STORED = (*OWN, *catalogue.KEYS, *LISTS)
ARRAYS = ("branchIds", "eligibleStaffIds")
JSON = ("branchPrices", "incentives", *LISTS)

SELECT = ", ".join(
    [f'p."{c}"::text[] AS "{c}"' if c in ARRAYS else f'p."{c}"'
     for c in ("id", "systemKey", *STORED, "createdAt", "updatedAt")]
) + ', d.name AS "departmentName"'
SOURCE = ('procedure_catalog p LEFT JOIN departments d'
          ' ON d.id = p."departmentId" AND d."deletedAt" IS NULL')
SCOPED = 'p."tenantId" = :tenant AND p."deletedAt" IS NULL'
PAGINATION = Config(
    columns={**{c: f'p."{c}"' for c in (*OWN, "createdAt")}, "department.name": "d.name"},
    sortable=("name", "code", "category", "department.name", "estimatedDurationMinutes",
              "baseCost", "gstPercent", "anesthesiaType", "isActive", "createdAt"),
    searchable=("name", "code", "description", "department.name"),
    filterable={"category": ("$eq", "$in"), "departmentId": ("$eq", "$in"),
                "anesthesiaType": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)

num = catalogue.plain_number
