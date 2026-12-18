"""Request validation schemas for biomedical tickets."""

from app.core import biomedical as bme
from app.core.biomedical_rules import TICKET_PRIORITIES, TICKET_STATUSES
from app.core.dto import Field, boolean, integer, one_of, string, uuid_value
from app.core.jsnum import to_number


def _id(key: str) -> Field:
    return Field(*uuid_value(key), optional=True)


LIST_QUERY = {
    "branchId": _id("branchId"), "equipmentId": _id("equipmentId"),
    "status": Field(*one_of("status", ("open", "all", *TICKET_STATUSES)), optional=True),
    "priority": Field(*one_of("priority", TICKET_PRIORITIES), optional=True),
    "mine": Field(*boolean("mine"), optional=True),
    "page": Field(*integer("page", 1), optional=True),
    "limit": Field(*integer("limit", 1, 100), optional=True),
}
LIST_CHANGES = {"branchId": bme.empty_to_undefined, "equipmentId": bme.empty_to_undefined,
                "status": bme.empty_to_undefined, "priority": bme.empty_to_undefined,
                "mine": bme.to_bool, "page": to_number, "limit": to_number}
CREATE = {
    "equipmentId": Field(*uuid_value("equipmentId")),
    "problem": Field(*string("problem", 1000, 5)),
    "priority": Field(*one_of("priority", TICKET_PRIORITIES)),
    "equipmentDown": Field(*boolean("equipmentDown")),
}
CREATE_CHANGES = {"problem": bme.trim}
ASSIGN = {
    "assignedToUserId": _id("assignedToUserId"), "vendorId": _id("vendorId"),
    "note": Field(*string("note", 1000), optional=True),
}
ASSIGN_CHANGES = {"assignedToUserId": bme.empty_to_null, "vendorId": bme.empty_to_null,
                  "note": bme.empty_to_null}
NOTE = {"note": Field(*string("note", 1000), optional=True)}
NOTE_CHANGES = {"note": bme.empty_to_null}
RESOLVE = {
    "actionTaken": Field(*string("actionTaken", 1000, 3)),
    "rootCause": Field(*string("rootCause", 1000), optional=True),
}
RESOLVE_CHANGES = {"actionTaken": bme.trim, "rootCause": bme.empty_to_null}
CANCEL = {"reason": Field(*string("reason", 500, 3))}
CANCEL_CHANGES = {"reason": bme.trim}
