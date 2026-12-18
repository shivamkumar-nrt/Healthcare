"""Feature entity: table, column list and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "features"
CONFIG = Config(
    columns={"title": "title", "category": "category", "createdAt": '"createdAt"',
             "isActive": '"isActive"', "slug": "slug", "description": "description"},
    sortable=("title", "category", "createdAt", "isActive", "slug"),
    searchable=("title", "description", "slug"),
    filterable={"category": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("category", "ASC"), ("title", "ASC")),
)
COLUMNS = 'id, "featureId", slug, title, description, category, "isActive", "createdAt", "updatedAt"'
