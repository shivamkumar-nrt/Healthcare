"""Request validation schema for features."""

from app.core.dto import Field, string

FIELDS = {
    "title": Field(*string("title", 120, 2), optional=True),
    "description": Field(*string("description", 1000, 2), optional=True),
}
