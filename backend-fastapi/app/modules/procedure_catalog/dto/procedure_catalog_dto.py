"""Request validation schemas for the procedure catalogue."""

from app.core import service_catalogue as catalogue
from app.core.dto import (
    Field,
    boolean,
    integer,
    number,
    object_list,
    one_of,
    string,
    string_list,
    uuid_value,
)
from app.modules.procedure_catalog.entity.procedure_catalog_entity import (ANESTHESIA_TYPES, CATEGORIES, MATERIAL_CATEGORIES,
                                                  MATERIAL_UNITS, SESSION_STATUSES)


def _optional(*rules) -> Field:
    return Field(*rules, optional=True)


MATERIAL = {
    "consumableId": _optional(*uuid_value("consumableId")),
    "name": Field(*string("name", 160, 1)),
    "category": Field(*one_of("category", MATERIAL_CATEGORIES)),
    "quantity": Field(*number("quantity", 0, decimals=None)),
    "unit": Field(*one_of("unit", MATERIAL_UNITS)),
    "unitCost": Field(*number("unitCost", 0, decimals=None)),
    "notes": _optional(*string("notes", 500)),
}
EQUIPMENT = {
    "equipmentId": _optional(*uuid_value("equipmentId")),
    "label": Field(*string("label", 160, 1)),
    "quantity": Field(*integer("quantity", 1)),
    "notes": _optional(*string("notes", 500)),
}
SESSION = {
    "id": _optional(*uuid_value("id")),
    "name": Field(*string("name", 160, 1)),
    "description": _optional(*string("description", 1000)),
    "estimatedDurationMinutes": _optional(*integer("estimatedDurationMinutes", 1, 1440)),
    "recommendedGapDays": _optional(*integer("recommendedGapDays", 0, 365)),
    "status": Field(*one_of("status", SESSION_STATUSES)),
}
# NestJS lists a DTO's own faults before those of the class it extends.
FIELDS = {
    "code": Field(*string("code", 40, 2)),
    "name": Field(*string("name", 160, 2)),
    "category": Field(*one_of("category", CATEGORIES)),
    "departmentId": _optional(*uuid_value("departmentId")),
    "description": _optional(*string("description", 3000)),
    "estimatedDurationMinutes": Field(*integer("estimatedDurationMinutes", 1, 1440)),
    "baseCost": Field(*number("baseCost", 0, decimals=None)),
    "gstPercent": _optional(*number("gstPercent", 0, 100, decimals=None)),
    "taxRateId": _optional(*uuid_value("taxRateId")),
    "anesthesiaRequired": Field(*boolean("anesthesiaRequired")),
    "anesthesiaType": Field(*one_of("anesthesiaType", ANESTHESIA_TYPES)),
    "consentRequired": Field(*boolean("consentRequired")),
    "isActive": _optional(*boolean("isActive")),
    "equipmentRequired": Field(*object_list("equipmentRequired", 100), items=EQUIPMENT),
    "materialsRequired": Field(*object_list("materialsRequired", 200), items=MATERIAL),
    "preOpChecklist": Field(*string_list("preOpChecklist", 100, 255)),
    "postOpInstructions": Field(*string_list("postOpInstructions", 100, 255)),
    "sessions": Field(*object_list("sessions", 50), optional=True, items=SESSION),
    **catalogue.FIELDS,
}
SESSIONS_FIELDS = {"sessions": Field(*object_list("sessions", 50), items=SESSION)}
STATUS_FIELDS = {"isActive": Field(*boolean("isActive"))}
SUGGESTION_FIELDS = {
    "search": _optional(*string("search", 160)),
    "limit": _optional(*integer("limit", 1, 25)),
}
