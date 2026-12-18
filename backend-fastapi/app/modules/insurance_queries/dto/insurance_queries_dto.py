"""Request validation schemas for insurance queries."""

from app.core.insurance import date_field, in_field, text_field, uuid_field

QUERY = {
    "branchId": uuid_field("branchId"),
    "entityType": in_field(
        "entityType", ("PRE_AUTHORIZATION", "CASHLESS_CLAIM", "REIMBURSEMENT_CLAIM")),
    "entityId": uuid_field("entityId"),
    "queryText": text_field("queryText", 2000, 1),
    "priority": in_field("priority", ("LOW", "MEDIUM", "HIGH", "URGENT"), True),
    "dueDate": date_field("dueDate", True),
}
SYNC = {
    "branchId": uuid_field("branchId", True),
    "entityType": in_field("entityType", ("PRE_AUTHORIZATION", "CASHLESS_CLAIM"), True),
    "entityId": uuid_field("entityId", True),
}
