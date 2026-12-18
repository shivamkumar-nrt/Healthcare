"""Request validation schemas for the file manager."""

from app.core.dto import Field, string, uuid_value

LIST_FIELDS = {
    "folderId": Field(*uuid_value("folderId"), optional=True),
    "includeAll": Field((lambda v: True, ""), optional=True),
}
FOLDER_FIELDS = {
    "name": Field(
        (lambda v: isinstance(v, str) and len(v) <= 120,
         "name must be shorter than or equal to 120 characters"),
        (lambda v: v not in (None, ""), "name should not be empty"),
        (lambda v: isinstance(v, str), "name must be a string"),
    ),
    "parentId": Field(*uuid_value("parentId"), optional=True),
    "description": Field(*string("description", 1000), optional=True),
}
META_FIELDS = {
    key: Field(*string(key, limit), optional=True)
    for key, limit in (("title", 255), ("alt", 1000), ("caption", 2000), ("description", 4000))
}
