"""Request validation schemas for roles."""

from app.core import dto

_SLUGS = (
    (lambda v: all(isinstance(x, str) for x in (v if isinstance(v, list) else [v])),
     "each value in permissionSlugs must be a string"),
    (lambda v: isinstance(v, list), "permissionSlugs must be an array"),
)
CREATE = {
    "name": dto.Field(*dto.string("name", 80, 2)),
    "description": dto.Field(*dto.string("description", 500), optional=True),
    "permissionSlugs": dto.Field(*_SLUGS),
}
UPDATE = {
    "name": dto.Field(*dto.string("name", 80, 2), optional=True),
    "description": dto.Field(*dto.string("description", 500), optional=True),
    "permissionSlugs": dto.Field(*_SLUGS, optional=True),
}
