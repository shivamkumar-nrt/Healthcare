"""Credit note entity: constants, status words and the figure columns."""

ADJUST_AGAINST_DUE = "Adjust against due"
HOLD_SUFFIX = "-RTN"
CONDITIONS = ("Saleable", "Damaged", "Expired", "Quarantine")
REMAINDER = ("Cash", "Card", "UPI", "Wallet")
AMOUNTS = ("taxableValue", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "totalAmount")
NOTE_NUMBERS = (*AMOUNTS, "roundOffAmount", "refundedAmount", "adjustedAgainstDueAmount")
ITEM_NUMBERS = (*AMOUNTS, "unitPrice", "gstPercent")
