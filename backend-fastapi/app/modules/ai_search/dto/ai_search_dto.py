"""Request validation schema for AI search."""

from app.core.dto import Field, string

FIELDS = {"query": Field(*string("query", 500, 2))}
