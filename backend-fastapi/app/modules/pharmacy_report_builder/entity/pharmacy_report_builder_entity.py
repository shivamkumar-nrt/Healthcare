"""Report builder entity: tables, pagination configs and shared SQL fragments."""

from app.common.pipes.pagination import Config

DEFINITIONS_TABLE = "pharmacy_report_definitions"
SCHEDULES_TABLE = "pharmacy_report_schedules"
RUNS_TABLE = "pharmacy_report_runs"

STATEMENT_TIMEOUT_SQL = "SET LOCAL statement_timeout = '15s'"

DEFINITIONS = Config(
    columns={"name": 'd."name"', "dataset": 'd."dataset"', "updatedAt": 'd."updatedAt"',
             "createdAt": 'd."createdAt"', "tenantId": 'd."tenantId"',
             "visibility": 'd."visibility"'},
    sortable=("name", "dataset", "updatedAt", "createdAt"), searchable=("name",),
    filterable={"tenantId": ("$eq",), "dataset": ("$eq",), "visibility": ("$eq",)},
    default_sort=(("updatedAt", "DESC"),), default_limit=10)
SCHEDULES = Config(
    columns={"nextRunAt": 's."nextRunAt"', "lastRunAt": 's."lastRunAt"',
             "createdAt": 's."createdAt"', "updatedAt": 's."updatedAt"',
             "tenantId": 's."tenantId"', "enabled": 's."enabled"',
             "reportDefinitionId": 's."reportDefinitionId"'},
    sortable=("nextRunAt", "lastRunAt", "createdAt", "updatedAt"), searchable=(),
    filterable={"tenantId": ("$eq",), "enabled": ("$eq",), "reportDefinitionId": ("$eq",)},
    default_sort=(("createdAt", "DESC"),), default_limit=10)
RUNS = Config(
    columns={"startedAt": 'r."startedAt"', "createdAt": 'r."createdAt"',
             "updatedAt": 'r."updatedAt"', "tenantId": 'r."tenantId"', "status": 'r."status"'},
    sortable=("startedAt", "createdAt", "updatedAt"), searchable=(),
    filterable={"tenantId": ("$eq",), "status": ("$eq", "$in")},
    default_sort=(("startedAt", "DESC"),), default_limit=10)

SCHEDULE_SOURCE = ('pharmacy_report_schedules s LEFT JOIN pharmacy_report_definitions d'
                   ' ON d.id = s."reportDefinitionId" AND d."deletedAt" IS NULL')
