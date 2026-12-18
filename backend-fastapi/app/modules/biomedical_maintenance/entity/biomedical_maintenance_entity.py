"""Biomedical maintenance entity: SELECT column lists."""

SCHEDULE_COLUMNS = (
    's.id, s."tenantId", s."branchId", s."equipmentId", s.title, s."intervalDays", s.checklist,'
    ' s."nextDueDate"::text AS "nextDueDate", s."lastDoneDate"::text AS "lastDoneDate",'
    ' s."isActive" FROM bme_pm_schedules s')
