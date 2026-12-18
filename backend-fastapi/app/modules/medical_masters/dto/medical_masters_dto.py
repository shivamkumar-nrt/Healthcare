"""Medical masters request validation schemas."""

from app.core import dto
from app.common.guards.auth import is_uuid

DIAGNOSIS_FIELDS = {
    "code": dto.Field(*dto.string("code", 20, 1)),
    "description": dto.Field(*dto.string("description", 255, 2)),
    "isActive": dto.Field(*dto.boolean("isActive"), optional=True),
}
NAMED_FIELDS = {
    "name": dto.Field(*dto.string("name", 255, 2)),
    "description": dto.Field(*dto.string("description", 1000), optional=True),
    "isActive": dto.Field(*dto.boolean("isActive"), optional=True),
}
LOOKUP_QUERY = {
    "search": dto.Field(*dto.string("search", 100), optional=True),
    "limit": dto.Field(*dto.integer("limit", 1, 50), optional=True),
}


def _values(value) -> list:
    return value if isinstance(value, list) else [value]


DEFAULT_ICD_FIELDS = {"systemDiagnosisIds": dto.Field(
    (lambda v: all(isinstance(x, str) and is_uuid(x) for x in _values(v)),
     "each value in systemDiagnosisIds must be a UUID"),
    (lambda v: isinstance(v, list) and all(x not in v[:i] for i, x in enumerate(v)),
     "All systemDiagnosisIds's elements must be unique"),
    (lambda v: isinstance(v, list) and len(v) > 0, "systemDiagnosisIds should not be empty"),
    (lambda v: isinstance(v, list), "systemDiagnosisIds must be an array"),
)}
