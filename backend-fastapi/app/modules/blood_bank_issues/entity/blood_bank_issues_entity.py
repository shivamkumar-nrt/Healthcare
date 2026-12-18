"""Blood bank issue entity: table, list-query config and constants."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_issues", "blood_bank_issue"
CONFIG = http.page_config(
    sortable=("issuedAt", "issueNumber", "status"), searchable=("issueNumber",),
    default_sort=(("issuedAt", "DESC"),), default_limit=20)
FILTERS = ("status", "requestId", "componentId", "patientId")
APPROVE_PERMISSION = "tenant:blood_bank.issue:approve"
# Mirrors the rule in the return service: once transfused, no return.
RETURNABLE = ('NOT EXISTS (SELECT 1 FROM blood_bank_transfusions x WHERE x."issueId" = t.id'
              ' AND x."tenantId" = t."tenantId" AND x.status <> \'STOPPED\''
              ' AND x."deletedAt" IS NULL)')
