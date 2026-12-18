"""IPD discharge entity: tables and constants."""

SUMMARY_TABLE = "ipd_discharge_summaries"
ADDENDA_TABLE = "ipd_discharge_addenda"
ORDER_TABLE = "ipd_orders"
AI_DRAFT_TABLE = "ipd_ai_drafts"

OUTCOMES = ("Discharged", "LAMA", "Transferred", "Expired")
CONDITIONS = ("Improved", "Stable", "Unchanged", "Critical", "Expired")

FREQUENCY_LABELS = {
    "STAT": "Immediately (STAT)", "ONCE": "Once", "OD": "Once a day", "BD": "Twice a day",
    "TDS": "Three times a day", "QID": "Four times a day", "HS": "At bedtime",
    "Q4H": "Every 4 hours", "Q6H": "Every 6 hours", "Q8H": "Every 8 hours",
    "Q12H": "Every 12 hours", "PRN": "Only when needed (PRN)",
}
TOLERANCE = 0.005
TEXT_FIELDS = ("finalDiagnosis", "hospitalCourse", "proceduresDone", "followUp", "instructions",
               "redFlags")
MEDICINE_FIELDS = ("name", "dose", "route", "frequency", "duration", "instructions")
