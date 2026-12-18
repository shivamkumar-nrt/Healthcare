"""Blood bank audit entity: tables, constants and list-query config."""

from app.core.blood_bank import http

TABLE = "activity_logs"
UNITS_TABLE = "blood_bank_units"
EVENTS_TABLE = "blood_bank_unit_events"
TIMELINE_EVENT_CAP = 2000
TIMELINE_ORDER = '"occurredAt" ASC, "createdAt" ASC, id ASC'
PAGINATION = http.page_config(
    sortable=("createdAt", "action", "entityType"),
    searchable=("entityType", "entityId", "action"), default_sort=(("createdAt", "DESC"),))
