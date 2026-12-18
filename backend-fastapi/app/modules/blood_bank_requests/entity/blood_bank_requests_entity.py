"""Blood request entity: table mapping, column lists and list-query config."""

from datetime import timedelta

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_requests", "blood_bank_request"
CONFIG = http.page_config(
    sortable=("createdAt", "requiredAt", "requestNumber", "status", "priority"),
    searchable=("requestNumber",), default_sort=(("createdAt", "DESC"),), default_limit=20)
# A request may be written up to this long after its required time (clock skew, late entry).
REQUIRED_AT_GRACE = timedelta(hours=24)
FILTERS = ("status", "patientId", "componentCode", "bloodGroup", "priority", "departmentId",
           "doctorUserId", "bloodBankId")
# The optional columns of a new request, and what a draft edit may change (in this order).
OPTIONAL = ("bloodBankId", "encounterType", "encounterId", "departmentId", "wardName", "bedLabel",
            "doctorUserId", "clinicalIndication", "notes")
EDITABLE = ("bloodBankId", "encounterType", "encounterId", "departmentId", "wardName", "bedLabel",
            "doctorUserId", "componentCode", "bloodGroup", "quantity", "priority", "requiredAt",
            "clinicalIndication", "notes")
RESPONSE_KEYS = ("id", "requestNumber", "bloodBankId", "patientId", "encounterType", "encounterId",
                 "departmentId", "wardName", "bedLabel", "doctorUserId", "componentCode",
                 "bloodGroup", "quantity", "fulfilledQuantity", "priority", "clinicalIndication",
                 "status", "requestedByUserId", "approvedByUserId", "decisionReason", "notes")
RESPONSE_TIMES = ("requiredAt", "approvedAt", "createdAt", "updatedAt")
