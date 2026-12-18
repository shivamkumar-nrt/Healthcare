"""Booking entity: shared SQL fragments and constants."""

LIVE = '"deletedAt" IS NULL'
PACKAGE_COLUMNS = (
    'id, "tenantId", "patientId", "packageId", "packageName", "sittingsPurchased",'
    ' "sittingsCompleted", "gapDays", "lastSittingDate", "expiryDate", price,'
    ' "assignedDoctorId", "assignedDoctorName"')
DEFAULT_VALIDITY_DAYS = 30
