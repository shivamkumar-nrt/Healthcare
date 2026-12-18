"""Blood bank return entity: tables, list config and constants."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_returns", "blood_bank_return"
ISSUES_TABLE = "blood_bank_issues"
REQUESTS_TABLE = "blood_bank_requests"
TRANSFUSIONS_TABLE = "blood_bank_transfusions"
UNITS_TABLE = "blood_bank_units"
TESTS_TABLE = "blood_bank_tests"
CONFIG = http.page_config(
    sortable=("returnedAt", "returnNumber", "status", "evaluatedAt"),
    searchable=("returnNumber",), default_sort=(("returnedAt", "DESC"),), default_limit=20)
# A unit with one of these results must never go back on the shelf.
BLOCKING_TEST_RESULTS = ("REACTIVE", "REJECTED")
RESPONSE_KEYS = ("id", "returnNumber", "issueId", "requestId", "patientId",
                 "componentId", "returnedByUserId", "reason", "condition",
                 "status", "evaluation", "evaluatedByUserId", "finalOutcome",
                 "remarks")
