"""Support ticket entity: attachment limits, column lists, views and list-query configs."""

from app.common.pipes.pagination import Config

EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif", "pdf", "txt", "doc", "docx", "xlsx", "csv"}
MIME_TYPES = {
    "image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv",
    "application/vnd.ms-excel", "application/octet-stream",
}
PATIENT_STATUS_WORDS = {"open": "reopened", "in_progress": "being worked on",
                        "resolved": "resolved", "closed": "closed"}

COLUMNS = (
    'id, "ticketNumber", subject, description, status, priority, category, "tenantId",'
    ' "requesterUserId", "requesterName", "requesterEmail", "requesterType",'
    ' "requesterPatientId", "assignedToUserId", "lastMessageAt", "createdAt", "updatedAt"'
)
SELECT = ", ".join(f"t.{c.strip()}" for c in COLUMNS.split(","))
ASSIGNEE = (' LEFT JOIN users au ON au.id = t."assignedToUserId" AND au."deletedAt" IS NULL')
CLINIC = ' LEFT JOIN tenants tn ON tn.id = t."tenantId" AND tn."deletedAt" IS NULL'
# What each route's TypeORM query loads besides the ticket itself.
STAFF_VIEW = (f'{SELECT}, au.email AS "assigneeEmail", NULL AS "clinicName"',
              f"support_tickets t{ASSIGNEE}")
ADMIN_VIEW = (f'{SELECT}, au.email AS "assigneeEmail", tn.name AS "clinicName"',
              f"support_tickets t{ASSIGNEE}{CLINIC}")
PATIENT_VIEW = (f'{SELECT}, NULL AS "assigneeEmail", tn.name AS "clinicName"',
                f"support_tickets t{CLINIC}")

SORTABLE = ("ticketNumber", "subject", "status", "priority", "category", "lastMessageAt",
             "updatedAt", "createdAt")
FILTERS = ("status", "priority", "category", "tenantId", "assignedToUserId", "requesterType")
PAGINATION = Config(
    columns={c: f't."{c}"' for c in (*SORTABLE, *FILTERS, "description", "requesterName",
                                     "requesterEmail")},
    sortable=SORTABLE,
    searchable=("ticketNumber", "subject", "description", "requesterName", "requesterEmail"),
    default_sort=(("updatedAt", "DESC"),),
    filterable={c: ("$eq",) for c in FILTERS},
)
PATIENT_PAGINATION = Config(
    columns={c: f't."{c}"' for c in ("lastMessageAt", "updatedAt", "createdAt", "status",
                                     "ticketNumber", "subject")},
    sortable=("lastMessageAt", "updatedAt", "createdAt", "status"),
    searchable=("ticketNumber", "subject"),
    default_sort=(("updatedAt", "DESC"),),
    filterable={"status": ("$eq",)},
    max_limit=50,
)
