"""Blood bank disposal entity: table, list-query config, select list and constants."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_disposals", "blood_bank_disposal"
# The number search spans the joined unit, so it is applied by the service and not by paginate.
CONFIG = http.page_config(
    sortable=("requestedAt", "disposedAt", "status", "disposalNumber", "createdAt"),
    searchable=(), default_sort=(("requestedAt", "DESC"),), default_limit=20)
SELECT = 't.*, u."unitNumber", c."componentNumber", c."componentCode"'
SOURCE = (f'{TABLE} t LEFT JOIN blood_bank_units u ON u.id = t."unitId"'
          ' AND u."deletedAt" IS NULL LEFT JOIN blood_bank_components c'
          ' ON c.id = t."componentId" AND c."deletedAt" IS NULL')
# Statuses from which stock may be sent for disposal.
DISPOSABLE = ("AVAILABLE", "QUARANTINE", "EXPIRED", "REJECTED", "RETURNED")
OPEN = ("PENDING", "UNDER_REVIEW", "APPROVED")
ALREADY = "Disposal already requested"
