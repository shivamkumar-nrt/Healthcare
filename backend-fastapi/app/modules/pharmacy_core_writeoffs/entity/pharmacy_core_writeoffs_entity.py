"""Write-off and stock-adjustment entities: tables and constants."""

WRITE_OFFS = "pharmacy_write_offs"
ADJUSTMENTS = "pharmacy_stock_adjustment_requests"

STATUSES = ("Pending", "Approved", "Rejected")
WRITE_OFF_REASONS = ("Expired", "Damaged", "Breakage", "Theft", "Recall", "Other")
VARIANCE_REASONS = ("Damage", "Breakage", "Sampling", "Counting Error", "Theft", "Expiry", "Other")
