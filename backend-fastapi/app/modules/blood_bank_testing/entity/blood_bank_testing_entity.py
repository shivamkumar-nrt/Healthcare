"""Blood test entity: table, list-query config and the unit/component status rules."""

from app.core.blood_bank import http

TABLE = "blood_bank_tests"
TESTABLE_UNIT_STATUSES = ("COLLECTED", "TESTING", "QUARANTINE")
# Components in these states are out of the bank's hands and must be resolved first.
COMPONENT_BLOCKS_REJECTION = ("RESERVED", "ISSUED", "TRANSFERRED", "RETURNED")
COMPONENT_REJECTABLE = ("QUARANTINE", "AVAILABLE")
ADVERSE_STATUSES = ("REACTIVE", "REJECTED")

CONFIG = http.page_config(
    sortable=("createdAt", "performedAt", "testType", "resultStatus"), searchable=(),
    default_sort=(("createdAt", "DESC"),))

COPIED = ("id", "unitId", "testType", "result", "resultStatus", "performedByUserId",
          "verifiedByUserId", "labReference", "remarks")
TIMES = ("performedAt", "verifiedAt", "createdAt", "updatedAt")
