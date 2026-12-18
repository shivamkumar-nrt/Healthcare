"""Request validation schemas for consultation services."""

from app.core import service_catalogue as catalogue
from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.modules.consultation_services.entity.consultation_services_entity import VISIT_TYPES

# NestJS lists a DTO's own faults before those of the class it extends.
FIELDS = {
    "name": Field(*string("name", 160, 2)),
    "visitType": Field(*one_of("visitType", VISIT_TYPES), optional=True),
    "code": Field(*string("code", 40), optional=True),
    "price": Field(*number("price", 0, 99999999)),
    "gstPercent": Field(*number("gstPercent", 0, 100), optional=True),
    "taxRateId": Field(*uuid_value("taxRateId"), optional=True),
    "durationMinutes": Field(*integer("durationMinutes", 1, 1440), optional=True),
    "notes": Field(*string("notes", 2000), optional=True),
    "departmentId": Field(*uuid_value("departmentId"), optional=True),
    "description": Field(*string("description", 2000), optional=True),
    "isActive": Field(*boolean("isActive"), optional=True),
    **catalogue.FIELDS,
}
STATUS_FIELDS = {"isActive": Field(*boolean("isActive"))}
