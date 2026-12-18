"""Request validation schemas for medicine shelf placements."""

from app.core.pharmacy_http import flag, list_of, uuid_field

QUERY = {"branchId": uuid_field("branchId", True)}
REPLACE = {"branchId": uuid_field("branchId"),
           "locations": list_of("locations", {"storageLocationId": uuid_field("storageLocationId"),
                                              "isPrimary": flag("isPrimary")}, 0, 20)}
