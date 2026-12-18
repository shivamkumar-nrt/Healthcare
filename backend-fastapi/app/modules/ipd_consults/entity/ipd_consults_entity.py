"""IPD consult request constants."""

OPEN = ("Pending", "Accepted")
URGENCIES = ("Routine", "Urgent", "Emergency")
STATUSES = ("Pending", "Accepted", "Completed", "Declined", "Cancelled")
# Straight to Completed is allowed: a signed note answers, whether or not anyone pressed Accept.
TRANSITIONS = {"Pending": ("Accepted", "Completed", "Declined", "Cancelled"),
               "Accepted": ("Completed", "Declined", "Cancelled")}
VERB = {"Accepted": "accepted", "Completed": "completed", "Declined": "declined",
        "Cancelled": "withdrawn"}
ANSWER_VERB = {"Accepted": "accepted", "Completed": "answered", "Declined": "declined"}
RESPONSE_MINUTES = {"Emergency": 30, "Urgent": 4 * 60, "Routine": 24 * 60}
RANK = {"Emergency": 0, "Urgent": 1, "Routine": 2}
MAX_RECIPIENTS = 50
