"""Blood bank cross match entity: table, constants and list-query config."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_cross_matches", "blood_bank_cross_match"
CONFIG = http.page_config(
    sortable=("createdAt", "crossMatchNumber", "status", "performedAt"),
    searchable=("crossMatchNumber", "sampleReference"), default_sort=(("createdAt", "DESC"),),
    default_limit=20)
FILTERS = ("status", "requestId", "componentId", "patientId")
OPEN_STATUSES = ("PENDING", "COMPATIBLE")
