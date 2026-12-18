"""Request validation schema for the storage stock query."""

from app.core.pharmacy_http import flag, uuid_field

QUERY = {"branchId": uuid_field("branchId", True), "storageLocationId": uuid_field(
    "storageLocationId", True), "includeUnplaced": flag("includeUnplaced"),
    "withStockOnly": flag("withStockOnly")}
