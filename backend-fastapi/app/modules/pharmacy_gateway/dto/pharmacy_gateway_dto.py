"""Query validation schemas for the payment gateway screens."""

from app.core.pharmacy_http import choice, text_field, uuid_field, whole
from app.modules.pharmacy_gateway.entity.pharmacy_gateway_entity import EVENT_STATUSES, LINK_STATUSES

PAGING = {"page": whole("page", 1), "limit": whole("limit", 1, 100),
          "sortBy": text_field("sortBy", 60)}
# An own field reports before an inherited one.
LINK_QUERY = {"status": choice("status", LINK_STATUSES, True),
              "subjectType": choice("subjectType", ("sale", "reservation"), True),
              "search": text_field("search", 60), "branchId": uuid_field("branchId", True),
              **PAGING}
EVENT_QUERY = {"status": choice("status", EVENT_STATUSES, True), **PAGING}
