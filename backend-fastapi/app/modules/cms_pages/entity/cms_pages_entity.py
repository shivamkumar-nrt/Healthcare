"""CMS pages: table, columns, SELECT list, pagination config and constants."""

import re

from app.common.pipes.pagination import Config

SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
STATUSES = ("draft", "published")
OG_TYPES = ("website", "article", "blog")
TWITTER_CARDS = ("summary", "summary_large_image")

NULLABLE = ("metaTitle", "metaDescription", "featuredImage", "ogTitle", "ogDescription",
            "ogImage", "twitterTitle", "twitterDescription", "twitterImage")
INPUT = ("title", "slug", "content", "status", "ogType", "twitterCard", *NULLABLE)
STORED = (*INPUT, "updatedByUserId", "updatedByNameSnapshot", "wordCount")
SELECT = ", ".join(f'c."{c}"' for c in ("id", *STORED, "viewsCount", "createdAt", "updatedAt"))
SCOPED = 'c."tenantId" = :tenant AND c."deletedAt" IS NULL'
SOURCE = "cms_pages c"
PAGINATION = Config(
    columns={c: f'c."{c}"' for c in (*STORED, "tenantId", "viewsCount", "createdAt", "updatedAt")},
    sortable=("title", "slug", "status", "wordCount", "viewsCount", "updatedAt", "createdAt"),
    searchable=("title", "slug", "metaTitle", "metaDescription"),
    filterable={"tenantId": ("$eq",), "status": ("$eq", "$in")},
    default_sort=(("updatedAt", "DESC"),),
)
