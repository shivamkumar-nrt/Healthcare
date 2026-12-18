"""Reconciliation constants: windows, caps, tenders, entry types and match statuses."""

DEFAULT_WINDOW_DAYS = 30
SUMMARY_ROW_CAP = 50000
DOCUMENT_CAP = 1000
METHODS = ("Cash", "Card", "UPI", "Online")

RETURN_REFUND = "Return refund"
ENTRY_TYPES = ("Sale", "Collection", "Refund", RETURN_REFUND)
UNKNOWN_OPERATOR = "Unknown operator"

STATUSES = ("matched", "unbilled", "overBilled", "underBilled", "billWithoutReceipt",
            "partiallyReceived", "noInvoiceNo")
DEFAULT_PERCENT = 0.5
DEFAULT_AMOUNT = 1
