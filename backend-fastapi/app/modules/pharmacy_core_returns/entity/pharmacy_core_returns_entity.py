"""Purchase returns entity: tables and constants."""

NOTES = "pharmacy_purchase_returns"
ITEMS = "pharmacy_purchase_return_items"
REASONS = ("Damaged", "Expired", "Near Expiry", "Rate Mismatch", "Wrong Item", "Other")
STATUSES = ("Draft", "Sent", "Settled", "Cancelled")
AMOUNTS = ("taxableValue", "cgstAmount", "sgstAmount", "igstAmount", "totalAmount")
NOTE_NUMBERS = (*AMOUNTS, "settledAmount")
ITEM_NUMBERS = ("unitPrice", "gstPercent", *AMOUNTS)
SUPPLIER_NUMBERS = ("defaultDiscountPercent", "rating", "creditLimit")
