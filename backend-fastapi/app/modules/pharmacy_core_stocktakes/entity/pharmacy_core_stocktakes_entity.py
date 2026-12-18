"""Pharmacy stock takes entity: tables and constants."""

TAKES = "pharmacy_stock_takes"
LINES = "pharmacy_stock_take_lines"
VARIANCE_REASONS = ("Damage", "Breakage", "Sampling", "Counting Error", "Theft", "Expiry", "Other")
STATUSES = ("Counting", "Submitted", "Approved", "Cancelled")
