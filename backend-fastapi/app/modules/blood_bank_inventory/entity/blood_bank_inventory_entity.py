"""Blood-bank inventory entity: table, list-query config and status groups."""

from app.core.blood_bank import http

TABLE = "blood_bank_components"
CONFIG = http.page_config(
    sortable=("expiresAt", "processedAt", "componentNumber", "status", "bloodGroup",
              "componentCode"),
    searchable=(), default_sort=(("expiresAt", "ASC"),), default_limit=25)

# Statuses in which a component physically sits in a bank and may be re-shelved.
RELOCATABLE_STATUSES = ("QUARANTINE", "AVAILABLE", "RESERVED", "RETURNED")
# Statuses a near-expiry window is meaningful for.
NEAR_EXPIRY_STATUSES = ("QUARANTINE", "AVAILABLE", "RESERVED")
