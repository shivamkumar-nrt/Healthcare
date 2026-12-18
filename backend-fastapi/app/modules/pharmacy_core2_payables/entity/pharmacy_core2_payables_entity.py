"""Payables entity: ageing buckets and statement ordering."""

UNKNOWN = "Unknown supplier"
STATUSES = ("Unpaid", "Partially Paid", "Paid", "Cancelled")

BUCKETS = (("notDue", "Not yet due"), ("days1To30", "1–30 days overdue"),
           ("days31To60", "31–60 days overdue"), ("days61To90", "61–90 days overdue"),
           ("over90", "Over 90 days overdue"))

KIND_ORDER = {"Bill": 1, "Debit Note": 2, "Payment": 3}
