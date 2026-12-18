"""Request and query validation schemas for batch corrections."""

from app.core.dto import Field, boolean, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.pharmacy_core_corrections.entity.pharmacy_core_corrections_entity import REASONS, STATUSES


def _opt(rules) -> Field:
    return Field(*rules, optional=True)


REQUEST = {
    "batchId": Field(*uuid_value("batchId")), "batchNo": _opt(string("batchNo", 120)),
    "expiryDate": _opt(date_string("expiryDate")), "mfgDate": _opt(date_string("mfgDate")),
    "reasonCode": Field(*one_of("reasonCode", REASONS)), "notes": _opt(string("notes", 500)),
    "approveNow": _opt(boolean("approveNow")),
}
QUERY = {"status": _opt(one_of("status", STATUSES)),
         "batchId": _opt(uuid_value("batchId")), "medicineId": _opt(uuid_value("medicineId"))}
DECIDE = {"approve": Field(*boolean("approve")), "reason": _opt(string("reason", 500))}
