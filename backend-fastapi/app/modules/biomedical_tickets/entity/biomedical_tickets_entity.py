"""Biomedical ticket entity: SELECT list and the columns a status move may write."""

TICKET_COLUMNS = (
    't.id, t."tenantId", t."branchId", t."ticketNumber", t."equipmentId", t."wardId", t.problem,'
    ' t.priority, t.status, t."equipmentDown", t."reportedByUserId", t."reportedAt",'
    ' t."assignedToUserId", t."vendorId", t."startedAt", t."resolvedAt", t."closedAt",'
    ' t."rootCause", t."actionTaken", t."downtimeMinutes", t."cancelReason", t."updatedAt"'
    ' FROM bme_tickets t')
# The columns a status move may write; the names come from this file, never from a request.
PATCHABLE = ("assignedToUserId", "vendorId", "startedAt", "resolvedAt", "closedAt", "rootCause",
             "actionTaken", "downtimeMinutes", "cancelReason")
