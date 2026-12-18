"""Request validation schemas for knowledge base articles."""

from app.core.dto import Field, boolean, enum_of, string
from app.modules.knowledge_base.entity.knowledge_base_entity import CATEGORIES, STATUSES


def _each(test):
    return lambda value: all(test(v) for v in (value if isinstance(value, list) else [value]))


FIELDS = {
    "title": Field(*string("title", 200, 2)),
    "excerpt": Field(*string("excerpt", 500, 2)),
    "content": Field(
        (lambda v: isinstance(v, str) and len(v) >= 2,
         "content must be longer than or equal to 2 characters"),
        (lambda v: isinstance(v, str), "content must be a string"),
    ),
    "category": Field(*enum_of("category", CATEGORIES)),
    "status": Field(*enum_of("status", STATUSES), optional=True),
    "tags": Field(
        (_each(lambda v: isinstance(v, str) and len(v) <= 60),
         "each value in tags must be shorter than or equal to 60 characters"),
        (_each(lambda v: isinstance(v, str)), "each value in tags must be a string"),
        (lambda v: isinstance(v, list), "tags must be an array"),
        optional=True,
    ),
}
FEEDBACK = {"helpful": Field(*boolean("helpful"))}
