"""Blood bank eligibility: tables and pagination config."""

from app.core.blood_bank import http

TABLE = "blood_bank_donor_assessments"
DONORS = "blood_bank_donors"
CONFIG = http.page_config(
    sortable=("assessedAt", "status"), searchable=(),
    filterable={"donorId": ("$eq",), "bloodBankId": ("$eq",), "status": ("$eq", "$in"),
                "assessedAt": ("$gte", "$lte", "$btw")},
    default_sort=(("assessedAt", "DESC"),), default_limit=25)
