"""Pharmacy automation entity: the unattended jobs and the hour each one is due."""

JOBS = ("expiry-quarantine", "near-expiry-digest", "refill-reminders", "course-nudges",
        "cold-chain-check", "stock-watch", "owner-digest", "dues-watch", "transit-watch")
HOURS = {"expiry-quarantine": 6, "near-expiry-digest": 9, "refill-reminders": 10,
         "course-nudges": 11, "cold-chain-check": 9, "stock-watch": 15, "owner-digest": 21,
         "dues-watch": 10, "transit-watch": 9}

JOB_RUNS_TABLE = "pharmacy_job_runs"

# Activity-log rows for work nobody triggered.
#
# NestJS passes userId null here, but activity_logs."actorUserId" is NOT NULL with no foreign key,
# so that insert would roll the quarantine back. The nil UUID says "the system did this" without
# putting a real person's name against a change they never approved.
SYSTEM_ACTOR = "00000000-0000-0000-0000-000000000000"
REQUEST_ID = "pharmacy-scheduler"
