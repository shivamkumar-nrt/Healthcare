"""File manager entity: tables, column lists and constants."""

MAX_FILE_BYTES = 10 * 1024 * 1024
FOLDER_COLUMNS = 'id, name, "parentId", description, slug, "createdAt"'
FILE_COLUMNS = ('id, "folderId", name, "storagePath", "mimeType", size, "createdAt", title, alt,'
                " caption, description")
LIVE = '"tenantId" = :tenant AND "deletedAt" IS NULL'
PERMISSIONS = {
    "read": (("read", "create"), ("read", "create")),
    "create": (("create",), ("create",)),
    "update": (("update", "edit", "create"), ("update", "create")),
    "delete": (("delete", "create"), ("delete", "create")),
}
META_KEYS = ("title", "alt", "caption", "description")
