"""Transfusion entity: table, audit entity name, list-query config and limits."""

from datetime import timedelta

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_transfusions", "blood_bank_transfusion"
ISSUES_TABLE = "blood_bank_issues"
CONFIG = http.page_config(
    sortable=("startedAt", "endedAt", "transfusionNumber", "status"),
    searchable=("transfusionNumber",), default_sort=(("startedAt", "DESC"),), default_limit=20)
MAX_MONITORING_ENTRIES = 200
MAX_OBSERVATION_JSON_LENGTH = 8000
FUTURE_TOLERANCE = timedelta(minutes=5)
DUPLICATE = "A transfusion already exists for this issue"
