"""Patient notification entity: tables, column lists and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "patient_notifications"
CHANGED = "patient-notification.changed"
CONNECTED = "patient-notification.connected"

SELECT = ('n.id::text AS id, n.title, n.message, n.type::text AS type, t.name AS "clinicName",'
          ' n."entityType", n."entityId"::text AS "entityId", n."actionLabel", n."actionUrl",'
          ' n."readAt", n."createdAt", n."updatedAt", n."tenantId"::text AS "tenantId"')
SOURCE = ('patient_notifications n LEFT JOIN tenants t ON t.id = n."tenantId"'
          ' AND t."deletedAt" IS NULL')
MINE = ('n."patientId" = :p AND n."tenantId" = ANY(CAST(:tenants AS uuid[]))'
        ' AND n."deletedAt" IS NULL')
PAGINATION = Config(
    columns={"title": "n.title", "message": "n.message", "type": "n.type",
             "readAt": 'n."readAt"', "createdAt": 'n."createdAt"',
             "updatedAt": 'n."updatedAt"'},
    sortable=("title", "type", "readAt", "createdAt", "updatedAt"),
    searchable=("title", "message"),
    filterable={"type": ("$eq",), "readAt": ("$null",)},
    default_sort=(("createdAt", "DESC"),),
    default_limit=20,
)
