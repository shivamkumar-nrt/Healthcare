"""Role entity: column lists, list-query config and permission constants."""

from app.common.pipes.pagination import Config

ADMIN_ONLY = frozenset((
    "tenant:branches:create", "tenant:branches:delete", "tenant:branches:import",
    "tenant:settings.payment-gateway:read", "tenant:settings.payment-gateway:update",
))
HIDDEN_IN_BRANCH = ("tenant:branches:", "tenant:cms_page:", "tenant:settings.payment-gateway:")

SELECT = ('r.id, r.name, r.description, r."isPrimary", r.scope, r."tenantId", r."createdAt",'
          ' r."updatedAt", (SELECT count(*) FROM users u WHERE u."roleId" = r.id'
          ' AND u."deletedAt" IS NULL) AS "userCount"')
COLUMNS = {name: f'r."{name}"' for name in
           ("name", "description", "isPrimary", "createdAt", "updatedAt")}
PAGINATION = Config(
    columns=COLUMNS,
    sortable=("name", "isPrimary", "createdAt", "updatedAt"),
    searchable=("name", "description"),
    filterable={"isPrimary": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
ROLE_SCOPED = 'r."tenantId" = :tenant AND r."deletedAt" IS NULL'
