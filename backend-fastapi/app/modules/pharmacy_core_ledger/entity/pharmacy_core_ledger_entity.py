"""Ledger-seal entity: tables, scopes and the canonical-text separators."""

SEALS = "pharmacy_ledger_seals"
SCOPES = ("StockLedger", "ActivityLog")
NUL, FIELD, ROW = "\x00", "\x1f", "\x1e"
