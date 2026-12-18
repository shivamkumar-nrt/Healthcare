"""Clinic holiday entity: table mapping, column lists, constants and list-query config."""

from app.common.pipes.pagination import Config

ACTIVE_BOOKING_STATUSES = ("scheduled", "confirmed", "checked_in", "in_consultation")
APPOINTMENT_DATE = 'a."appointmentDate"'
HOLIDAY_TYPES = ("Public Holiday", "Festival", "Maintenance", "Emergency Closure", "Other")

PAGINATION = Config(
    columns={
        "name": "h.name", "startDate": 'h."startDate"', "endDate": 'h."endDate"',
        "holidayType": 'h."holidayType"', "isActive": 'h."isActive"',
        "createdAt": 'h."createdAt"', "updatedAt": 'h."updatedAt"',
        "description": "h.description",
    },
    sortable=("name", "startDate", "endDate", "holidayType", "isActive", "createdAt", "updatedAt"),
    searchable=("name", "description", "holidayType"),
    filterable={"holidayType": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("startDate", "DESC"),),
)

SELECT = (
    'h.id, h.name, h."startDate"::text AS "startDate", h."endDate"::text AS "endDate",'
    ' h."holidayType"::text AS "holidayType", h."repeatsAnnually", h.description,'
    ' h."isActive", h."branchId", b.name AS "branchName", h."createdAt", h."updatedAt"'
)
SOURCE = 'clinic_holidays h LEFT JOIN branches b ON b.id = h."branchId" AND b."deletedAt" IS NULL'
