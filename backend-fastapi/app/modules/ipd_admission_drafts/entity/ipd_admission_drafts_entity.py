"""Admission draft entity: table, expiry rules and SQL fragments."""

from datetime import timedelta

TABLE = "ipd_admission_drafts"

TTL = timedelta(hours=72)
MAX_PER_USER = 10
NOT_FOUND = "Draft not found or it has expired"
# Stored timestamps are UTC wall-clock, so compare against UTC now.
EXPIRED = """"expiresAt" < (now() AT TIME ZONE 'UTC')"""
OWN = '"tenantId" = :t AND "userId" = :u'
ADMITTABLE = ("checked_in", "in_consultation", "completed")
PREFILL_STEP = 1
