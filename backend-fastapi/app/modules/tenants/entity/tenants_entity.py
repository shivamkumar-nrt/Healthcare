"""Tenant entity: slug rules, constants and list-query config."""

from app.common.pipes.pagination import Config

RESERVED_SLUGS = ("admin", "www")
SLUG_TAKEN = "Tenant slug already exists."
SLUG_MESSAGE = "Slug must contain only lowercase letters, numbers, and hyphens."
SETUP_TTL_HOURS = 72
SNAPSHOT_LIMITS = ("usersLimit", "branchesLimit", "storageLimitGb", "aiCreditsIncluded")

PAGINATION = Config(
    columns={**{c: f't."{c}"' for c in ("id", "name", "slug", "status", "planId",
                                        "createdAt", "updatedAt")},
             **{f"profile.{c}": f'p."{c}"' for c in ("billingEmail", "industry", "country")}},
    sortable=("name", "slug", "status", "createdAt", "updatedAt"),
    searchable=("name", "slug", "profile.billingEmail"),
    filterable={"status": ("$eq", "$in"), "planId": ("$eq",),
                "profile.industry": ("$eq", "$in"), "profile.country": ("$eq", "$in")},
    default_sort=(("createdAt", "DESC"),),
)
LISTED = "lower(t.slug) <> 'admin' AND lower(t.type) <> 'admin' AND t.\"hostTenantId\" IS NULL"
