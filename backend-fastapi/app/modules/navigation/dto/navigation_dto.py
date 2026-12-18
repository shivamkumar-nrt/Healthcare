"""Request validation schemas for navigation."""

from app.core.dto import Field, string, string_list

REPLACE = {"bookmarks": Field(*string_list("bookmarks", 100, 200))}
TOGGLE = {"routeId": Field(*string("routeId", 200))}
UPSERT = {"term": Field(*string("term", 200))}
DELETE = {"term": Field(*string("term", 200), optional=True)}
