"""Call center: table, columns, SELECT list, pagination config and constants."""

from app.common.pipes.pagination import Config

STATUSES = ("queued", "ringing", "completed", "missed", "failed")
DIRECTIONS = ("inbound", "outbound")

FIELDS = (
    "id", "callNumber", "direction", "status", "contactName", "contactPhone", "patientId",
    "patientNumber", "agentUserId", "agentName", "startedAt", "endedAt", "durationSeconds",
    "outcome", "notes", "recordingUrl", "transcript", "metadata", "createdAt", "updatedAt",
)
COLUMNS = {name: f'"{name}"' for name in (*FIELDS, "tenantId")}
CONFIG = Config(
    columns=COLUMNS,
    sortable=("callNumber", "direction", "status", "contactName", "contactPhone", "agentName",
              "startedAt", "durationSeconds", "createdAt", "updatedAt"),
    searchable=("callNumber", "contactName", "contactPhone", "patientNumber", "agentName",
                "outcome", "notes"),
    default_sort=(("startedAt", "DESC"),),
    filterable={name: ("$eq",) for name in ("direction", "status", "agentUserId", "tenantId")},
)
SELECT = ", ".join(COLUMNS[name] for name in FIELDS)
SOURCE = "call_center_call_logs"
SCOPE = ['"tenantId" = :tenant', '"deletedAt" IS NULL']
