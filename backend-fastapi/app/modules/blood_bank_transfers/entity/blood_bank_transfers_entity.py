"""Blood bank transfers: tables, pagination config and status constants."""

from app.core.blood_bank import http

TABLE, ITEMS, ENTITY = "blood_bank_transfers", "blood_bank_transfer_items", "blood_bank_transfer"
CONFIG = http.page_config(
    sortable=("createdAt", "status", "transferNumber", "dispatchedAt"),
    searchable=("transferNumber",), default_sort=(("createdAt", "DESC"),), default_limit=20)
# Transfers that already claim their components.
CLAIMING_STATUSES = ("REQUESTED", "APPROVED", "DISPATCHED", "IN_TRANSIT")
# Transfers whose components have physically left the source bank.
IN_FLIGHT_STATUSES = ("DISPATCHED", "IN_TRANSIT")
SAME_BANK = "Source and destination blood banks must be different"
