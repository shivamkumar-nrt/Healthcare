"""Screening entity: table, audit entity name, list-query config and upload limits."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_donor_screenings", "blood_bank_donor_screening"
CONFIG = http.page_config(
    sortable=("screenedAt", "screeningNumber", "resultStatus"),
    searchable=("screeningNumber", "donorNumberRef", "sampleId"),
    filterable={"donorId": ("$eq",), "bloodBankId": ("$eq",), "testType": ("$eq", "$in"),
                "resultStatus": ("$eq", "$in"), "screenedAt": ("$gte", "$lte", "$btw")},
    default_sort=(("screenedAt", "DESC"),), default_limit=25)
REPORT_MAX_BYTES = 10 * 1024 * 1024
REPORT_EXTENSIONS = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg"}
