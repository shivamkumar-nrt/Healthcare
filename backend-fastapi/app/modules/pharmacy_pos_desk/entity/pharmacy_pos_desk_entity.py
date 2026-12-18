"""Pharmacy POS desk entity: tables, defaults and constants."""

HELD_BILLS = "pharmacy_pos_held_bills"
HELD_ITEMS = "pharmacy_pos_held_bill_items"
REORDER_REQUESTS = "prescription_reorder_requests"
COMMUNICATIONS = "patient_communications"
LIST_CAP = 200

LINE_MONEY = ("unitPrice", "grossAmount", "discountAmount", "taxableValue", "ratePercent",
              "cgst", "sgst", "igst", "cessAmount", "taxAmount", "lineTotal")

DEFAULT_ALERTS = {
    "customerDues": {"enabled": True, "minOutstanding": 500, "minAgeDays": 30},
    "supplierDues": {"enabled": True, "dueWithinDays": 3, "includeOverdue": True},
    "transitOverdue": {"enabled": True, "olderThanDays": 3},
    "nearExpiry": {"enabled": True}, "stockWatch": {"enabled": True},
    "coldChain": {"enabled": True}, "ownerDigest": {"enabled": True},
}
ALERT_BOUNDS = {"minOutstanding": (0, 10_000_000, False), "minAgeDays": (0, 365, True),
                "dueWithinDays": (0, 90, True), "olderThanDays": (1, 90, True)}
