"""Blood bank reservation entity: table, list-query config and constants."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_reservations", "blood_bank_reservation"
CROSS_MATCH_TABLE = "blood_bank_cross_matches"
CONFIG = http.page_config(
    sortable=("reservedAt", "expiresAt", "reservationNumber", "status"),
    searchable=("reservationNumber",), default_sort=(("reservedAt", "DESC"),), default_limit=20)
FILTERS = ("status", "requestId", "componentId", "patientId")
ALREADY_RESERVED = "Unit is already reserved"

RESPONSE_KEYS = ("id", "reservationNumber", "requestId", "patientId", "componentId",
                 "crossMatchId", "reservedByUserId", "status", "releasedByUserId",
                 "releaseReason")
