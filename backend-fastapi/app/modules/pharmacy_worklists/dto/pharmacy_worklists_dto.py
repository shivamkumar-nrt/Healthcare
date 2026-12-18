"""Request validation schemas for the pharmacy worklists."""

from app.core.pharmacy_http import date_field, text_field, uuid_field, whole

WORKLIST = {"remindDaysBefore": whole("remindDaysBefore", 0, 60), "asOf": date_field("asOf", True),
            "branchId": uuid_field("branchId", True)}
RECALL_BODY = {"batchNo": text_field("batchNo", 60), "batchId": uuid_field("batchId", True)}
