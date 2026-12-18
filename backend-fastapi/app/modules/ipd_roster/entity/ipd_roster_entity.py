"""Nurse roster constants."""

TABLE = "ipd_nurse_shifts"
SHIFTS = ("Morning", "Evening", "Night")
DUTY_ROLES = ("Incharge", "Staff")
# Shift hours on the clinic's clock: Morning 07-14, Evening 14-21, Night 21-07.
MORNING_FROM, EVENING_FROM, NIGHT_FROM = 7, 14, 21
MAX_ROSTER_DAYS = 62
