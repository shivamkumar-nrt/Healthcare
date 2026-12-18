"""Blood bank expiry entity: tables, list configs and constants."""

from app.core.blood_bank import http

# Stock that is still in the bank's hands.
NEAR_EXPIRY_STATUSES = ("AVAILABLE", "QUARANTINE", "RESERVED")
# Upper bound per tick and per phase; the next tick picks up the remainder.
BATCH_LIMIT = 1000

COMPONENTS = "blood_bank_components"
EVENTS = "blood_bank_expiry_events"
RESERVATIONS = "blood_bank_reservations"
DISPOSALS = "blood_bank_disposals"
REQUESTS = "blood_bank_requests"
COMPONENT_CONFIG = http.page_config(
    sortable=("expiresAt", "componentNumber", "status", "createdAt"),
    searchable=("componentNumber",), default_sort=(("expiresAt", "ASC"),), default_limit=20)
EVENT_CONFIG = http.page_config(
    sortable=("occurredAt", "expiresAt", "eventType"), searchable=(),
    default_sort=(("occurredAt", "DESC"),), default_limit=20)
COMPONENT_FILTERS = ("bloodBankId", "bloodGroup", "componentCode")
EVENT_FILTERS = ("eventType", "bloodBankId")
COMPONENT_KEYS = ("id", "componentNumber", "componentCode", "unitId", "bloodBankId",
                  "bloodGroup", "status", "volumeMl")
EVENT_KEYS = ("id", "componentId", "unitId", "bloodBankId", "eventType", "previousStatus",
              "newStatus")
