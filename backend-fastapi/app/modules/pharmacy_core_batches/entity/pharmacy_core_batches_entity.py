"""Batch entity: tables and constants."""

BUCKETS = ("expired", "within30", "within60", "within90", "within180", "healthy")
BATCHES = "pharmacy_medicine_batches"
MEDICINES = "pharmacy_medicines"
STATUSES = ("Active", "Quarantined", "WrittenOff")
PERMISSION_PREFIX = "tenant:pharmacy"
