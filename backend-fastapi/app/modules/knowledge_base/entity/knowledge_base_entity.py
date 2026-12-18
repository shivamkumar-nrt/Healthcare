"""Knowledge base article entity: table, column list, scoping and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "knowledge_base_articles"
CATEGORIES = ("getting_started", "user_management", "billing", "technical", "security",
              "troubleshooting")
STATUSES = ("draft", "published", "archived")

SELECT = (
    'a.id, a."articleNumber", a.title, a.excerpt, a.content, a.category, a.status, a.tags,'
    ' a."authorUserId", a."authorNameSnapshot", a."viewsCount", a."helpfulCount",'
    ' a."notHelpfulCount", a."createdAt", a."updatedAt"'
)
_SORTABLE = ("articleNumber", "title", "category", "status", "viewsCount", "helpfulCount",
             "notHelpfulCount", "updatedAt", "createdAt")
PAGINATION = Config(
    columns={c: f'a."{c}"' for c in (*_SORTABLE, "excerpt", "authorNameSnapshot", "tenantId")},
    sortable=_SORTABLE,
    searchable=("articleNumber", "title", "excerpt", "authorNameSnapshot"),
    default_sort=(("updatedAt", "DESC"),),
    filterable={"tenantId": ("$eq",), "status": ("$eq", "$in"), "category": ("$eq", "$in")},
)
PUBLISHED = (
    "a.status = 'published'",
    '(a."tenantId" = :tenant OR EXISTS (SELECT 1 FROM users u WHERE u.id = a."authorUserId"'
    ' AND u."deletedAt" IS NULL AND u."userType" = \'ADMIN\'))',
)
EDITABLE = ("title", "excerpt", "content", "category", "status", "tags")
