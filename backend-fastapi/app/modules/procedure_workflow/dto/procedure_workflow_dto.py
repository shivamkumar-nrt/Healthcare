"""The procedure-workflow DTOs. A DTO's own fields come before inherited ones."""

from app.core import dto
from app.core.iso8601 import date_string
from app.modules.procedure_rooms.dto.procedure_rooms_s_dto import with_numbers

STATUSES = ("Scheduled", "Pre-Op", "Engaged", "Cancelled", "Not Available", "Checked Out")
USAGE_STATUSES = ("Used", "Partially Used", "Not Used", "Wasted")
ANESTHESIA_TYPES = ("None", "Local", "General", "Spinal", "Sedation")
CONSENT = ("Pending", "Signed", "Waived")
CATEGORIES = ("Medicine", "Consumable", "Disposable", "Implant", "Instrument", "Suture",
              "Anesthesia")
UNITS = ("pcs", "ml", "mg", "strips", "vials", "sets", "pairs", "rolls", "sachets", "ampoules",
         "units", "g", "kg", "L", "cylinders")
F = dto.Field


def _text(key, maximum=None, optional=False):
    rules = (dto.string(key, maximum) if maximum
             else ((lambda v: isinstance(v, str), f"{key} must be a string"),))
    return F(*rules, optional=optional)


def _uuid(key, optional=False):
    return F(*dto.uuid_value(key), optional=optional)


def _amount(key):
    return F(*dto.number(key, 0, None, None))


def _list(key, items, optional=True, maximum=None):
    rules = [(lambda v: isinstance(v, list), f"{key} must be an array"),
             (lambda v: v is None or isinstance(v, (list, dict)),
              f"each value in nested property {key} must be either object or array")]
    if maximum:
        rules.insert(0, (lambda v: isinstance(v, list) and len(v) <= maximum,
                         f"{key} must contain no more than {maximum} elements"))
    return F(*rules, optional=optional, items=items)


PLANNED_EQUIPMENT = {
    "equipmentId": _uuid("equipmentId", optional=True),
    "label": _text("label", 160),
    "quantity": F(*dto.integer("quantity", 1)),
    "notes": _text("notes", 500, optional=True),
}
_CONSUMABLE = {
    "consumableId": _uuid("consumableId", optional=True),
    "name": _text("name", 160),
    "category": F(*dto.one_of("category", CATEGORIES)),
}
PLANNED_CONSUMABLE = {
    **_CONSUMABLE,
    "quantity": _amount("quantity"),
    "unit": F(*dto.one_of("unit", UNITS)),
    "unitCost": _amount("unitCost"),
    "notes": _text("notes", 500, optional=True),
}
ACTUAL_CONSUMABLE = {
    **_CONSUMABLE,
    "plannedQty": _amount("plannedQty"),
    "actualQty": _amount("actualQty"),
    "unit": F(*dto.one_of("unit", UNITS)),
    "unitCost": _amount("unitCost"),
    "status": F(*dto.one_of("status", USAGE_STATUSES)),
    "notes": _text("notes", 500, optional=True),
}
SERVICE_LINE = {
    "procedureCatalogId": _uuid("procedureCatalogId", optional=True),
    "name": _text("name", 200, optional=True),
    "quantity": F(*dto.integer("quantity", 1, 999), optional=True),
    "unitPrice": F(*dto.number("unitPrice", 0, 99999999, 2), optional=True),
}
_OPTIONAL_TEXTS = {
    "anesthesiaType": F(*dto.one_of("anesthesiaType", ANESTHESIA_TYPES), optional=True),
    "anesthesiologist": _text("anesthesiologist", 255, optional=True),
    "specialInstructions": _text("specialInstructions", optional=True),
}

CREATE_CASE = {
    "patientId": _uuid("patientId"),
    "procedureId": _uuid("procedureId"),
    "doctorId": _uuid("doctorId"),
    "branchId": _uuid("branchId"),
    "roomLabel": _text("roomLabel", 120, optional=True),
    "roomId": _uuid("roomId", optional=True),
    "scheduledDate": F(*date_string("scheduledDate")),
    "scheduledTime": _text("scheduledTime", 10),
    "status": F(*dto.one_of("status", STATUSES), optional=True),
    "consentStatus": _text("consentStatus", 40, optional=True),
    **_OPTIONAL_TEXTS,
    "plannedEquipment": _list("plannedEquipment", PLANNED_EQUIPMENT),
    "plannedConsumables": _list("plannedConsumables", PLANNED_CONSUMABLE),
}
UPDATE_CASE = {
    "additionalServices": _list("additionalServices", SERVICE_LINE, maximum=50),
    **CREATE_CASE,
}
CREATE_BOOKING = {
    "patientId": _uuid("patientId"),
    "doctorId": _uuid("doctorId"),
    "branchId": _uuid("branchId"),
    "appointmentDate": F(*date_string("appointmentDate")),
    "startTime": _text("startTime", 10),
    "bookingType": F(*dto.enum_of("bookingType", ("catalog", "package"))),
    "procedureId": _uuid("procedureId", optional=True),
    "packageId": _uuid("packageId", optional=True),
    "roomLabel": _text("roomLabel", 120, optional=True),
    "roomId": _uuid("roomId", optional=True),
    "consentStatus": F(*dto.one_of("consentStatus", CONSENT), optional=True),
    **_OPTIONAL_TEXTS,
    "paymentState": F(*dto.one_of("paymentState", ("pending", "paid")), optional=True),
    "paymentMethod": _text("paymentMethod", 80, optional=True),
}
RESCHEDULE = {
    "scheduledDate": F(*date_string("scheduledDate")),
    "scheduledTime": _text("scheduledTime", 10),
    "roomId": _uuid("roomId", optional=True),
    "roomLabel": _text("roomLabel", 120, optional=True),
}
STATUS = {
    "status": F(*dto.one_of("status", STATUSES)),
    "consentStatus": F(*dto.one_of("consentStatus", CONSENT), optional=True),
}


def _all_v4(value) -> bool:
    values = value if isinstance(value, list) else [value]
    return all(isinstance(v, str) and dto.is_uuid(v) and v[14] == "4" and v[19] in "89abAB"
               for v in values)


EQUIPMENT = {
    "equipmentIds": F((_all_v4, "each value in equipmentIds must be a UUID"),
                      (lambda v: isinstance(v, list), "equipmentIds must be an array")),
}
USAGE = {
    "actualConsumables": _list("actualConsumables", ACTUAL_CONSUMABLE, optional=False),
    "actualDurationMinutes": F(*dto.integer("actualDurationMinutes", 0), optional=True),
    "procedureNotes": _text("procedureNotes", optional=True),
    "complications": _text("complications", optional=True),
    "outcome": _text("outcome", 120, optional=True),
    "postOpNotes": _text("postOpNotes", optional=True),
}


def update_case(body) -> dict:
    """additionalServices' numbers are @Type(() => Number)."""
    if isinstance(body, dict) and isinstance(body.get("additionalServices"), list):
        body = {**body, "additionalServices": [
            with_numbers(line, "quantity", "unitPrice") if isinstance(line, dict) else line
            for line in body["additionalServices"]]}
    return dto.check(body, UPDATE_CASE)


