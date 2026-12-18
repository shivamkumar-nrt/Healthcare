"""Patient portal visits entity: constants and shared SQL fragments."""

from zoneinfo import ZoneInfo

AMENDABLE = ("scheduled", "confirmed")
CLINIC_ZONE = ZoneInfo("Asia/Kolkata")
MINE = '"patientId" = :p AND {0}"tenantId" = ANY(CAST(:tenants AS uuid[]))'
DOCTOR = (' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
          ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL')
