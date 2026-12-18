"""Blood-bank master entity: table, audit entity name and list-query config."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_masters", "blood_bank_master"
CONFIG = http.page_config(
    sortable=("type", "code", "name", "sortOrder", "createdAt"), searchable=("code", "name"),
    filterable={"type": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("type", "ASC"), ("sortOrder", "ASC"), ("code", "ASC")), default_limit=50)
MAX_CONFIG_BYTES = 4000
MAX_CODE_LENGTH = 60
