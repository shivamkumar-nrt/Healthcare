"""IPD nursing constants."""

from datetime import timedelta

CLOSED = "Admission is no longer active"
HOUR = timedelta(hours=1)
IO_BACKDATE_LIMIT = 12 * HOUR
IO_WINDOW = 72 * HOUR
IO_LIST_LIMIT = 500
DUE_SOON = HOUR

INTAKE_TYPES = ("Oral", "IV fluid", "Blood product", "Tube feed", "Other")
OUTPUT_TYPES = ("Urine", "Drain", "Vomit", "Stool", "Blood loss", "Other")
SHIFTS = ("Morning", "Evening", "Night")

INTAKE_OUTPUT = "ipd_intake_output"
CARE_PLANS = "ipd_care_plans"
HANDOVERS = "ipd_handovers"
NURSING_NOTES = "ipd_nursing_notes"
NURSE_SHIFTS = "ipd_nurse_shifts"
