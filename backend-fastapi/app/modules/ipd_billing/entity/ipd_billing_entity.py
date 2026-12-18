"""IPD billing constants."""

MAX_MONEY = 10_000_000
METHODS = ("Cash", "Card", "UPI", "Bank transfer", "Cheque")
NUMERIC = ("qty", "rate", "gstPercent", "amount", "discountAmount", "ratePerDay")

AUTO_SOURCE = "ipd_auto"

TOLERANCE = 0.004
COVERABLE = ("Bed", "DoctorVisit", "Nursing", "Procedure", "Lab", "Radiology", "Pharmacy",
             "Consumable", "Other")
PACKAGE_SOURCE = "ipd_package"
