"""Blood bank component entity: tables, list config and constants.
The QR token is deliberately not returned: only the label endpoint reveals it."""

from app.core.blood_bank import http

TABLE = "blood_bank_components"
UNITS_TABLE = "blood_bank_units"
TESTS_TABLE = "blood_bank_tests"
LOCATIONS_TABLE = "blood_bank_storage_locations"

MAX_COMPONENTS_PER_UNIT = 10

CONFIG = http.page_config(
    sortable=("processedAt", "expiresAt", "componentNumber", "status", "createdAt"),
    searchable=("componentNumber",), default_sort=(("processedAt", "DESC"),))

COPIED = ("id", "componentNumber", "unitId", "componentCode", "bloodBankId",
          "storageLocationId", "bloodGroup", "volumeMl", "status")
TIMES = ("collectedAt", "processedAt", "expiresAt", "createdAt", "updatedAt")
FILTER_KEYS = ("bloodBankId", "unitId", "componentCode", "bloodGroup", "status")
