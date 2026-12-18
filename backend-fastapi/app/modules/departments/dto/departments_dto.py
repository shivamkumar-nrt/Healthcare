"""Request validation schema for departments."""

from app.common.pipes.validation import Boolean, Rule, String
from app.modules.departments.entity.departments_entity import TYPES

DEPARTMENT_BODY = {
    "name": String(120, required=True, min_length=2),
    "code": String(40),
    "type": Rule(
        lambda v: v in TYPES,
        f"Type must be one of: {', '.join(TYPES)}.", required=True,
    ),
    "headDoctorName": String(120),
    "floor": String(120),
    "extension": String(40),
    "description": String(1000),
    "isActive": Boolean(),
}

IMPORT_LIMITS = {"name": 120, "code": 40, "headDoctorName": 120, "floor": 120,
                 "extension": 40, "description": 1000}
