"""Blood bank facility entity: table, constants and list-query config."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_banks", "blood_bank_facility"
CONFIG = http.page_config(
    sortable=("name", "code", "city", "status", "createdAt"),
    searchable=("name", "code", "city"), filterable={"status": ("$eq", "$in")},
    default_sort=(("name", "ASC"),), default_limit=25)
CLOSED_REQUEST_STATUSES = ("REJECTED", "CANCELLED", "COMPLETED", "FULFILLED")
UPDATABLE = ("name", "branchId", "licenseNumber", "address", "city", "state", "country",
             "contactNumber", "email", "operatingHours", "responsibleOfficer", "configuration")
TEXT = ("licenseNumber", "address", "city", "state", "country", "contactNumber", "email",
        "operatingHours", "responsibleOfficer")
