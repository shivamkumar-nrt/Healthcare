"""In-patient pharmacy entity: tables and constants."""

ISSUES_TABLE = "ipd_ward_issues"

ISSUE_SOURCE = "ipd_issue"
CONTROLLED_SCHEDULES = ("H1", "X", "NDPS")
ISSUE_PERMISSION = "tenant:ipd.pharmacy:issue"
