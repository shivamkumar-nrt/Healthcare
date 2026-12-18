"""Plan entity: money columns, entitlement limits, list-query config and field rules."""

import re

from app.common.pipes.pagination import Config

TABLE = "plans"
DECIMALS = ("basePrice", "aiCreditsIncluded", "totalRevenue")
LIMITS = ("usersLimit", "branchesLimit", "storageLimitGb", "aiCreditsIncluded")

HEX = re.compile(r"#?([0-9A-F]{3}|[0-9A-F]{4}|[0-9A-F]{6}|[0-9A-F]{8})", re.IGNORECASE)
STORAGE = "Storage limit cannot be 0. Use -1 for unlimited."

PAGINATION = Config(
    columns={c: f'p."{c}"' for c in ("name", "description", "type", "isActive", "tenantId",
                                     "createdAt", "basePrice")},
    sortable=("name", "type", "isActive", "createdAt", "basePrice"),
    searchable=("name", "description", "type"),
    filterable={"type": ("$eq", "$in"), "isActive": ("$eq",), "tenantId": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
