"""Blood bank collection entity: table, list-query config and constants."""

from datetime import timedelta

from app.core.blood_bank import http

TABLE = "blood_bank_collections"
FUTURE_TOLERANCE = timedelta(minutes=5)

CONFIG = http.page_config(
    sortable=("collectedAt", "createdAt", "collectionNumber", "status"), searchable=(),
    default_sort=(("collectedAt", "DESC"),))

COPIED = ("id", "collectionNumber", "donorId", "bloodBankId", "assessmentId", "bloodGroup",
          "volumeMl", "collectionType", "donationType", "collectorUserId",
          "equipmentReference", "notes", "status", "abortReason")
