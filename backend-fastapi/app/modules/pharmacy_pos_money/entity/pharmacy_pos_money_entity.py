"""Pharmacy money entity: table names and constants for bills, payments and cash closures."""

CREDIT_NOTES = "pharmacy_credit_notes"
CREDIT_NOTE_REFUNDS = "pharmacy_credit_note_refunds"
SUPPLIERS = "pharmacy_suppliers"
SUPPLIER_BILLS = "pharmacy_supplier_bills"
SUPPLIER_PAYMENTS = "pharmacy_supplier_payments"
PAYMENT_ALLOCATIONS = "pharmacy_supplier_payment_allocations"
PAYMENT_CREDITS = "pharmacy_supplier_payment_credits"
PURCHASE_RETURNS = "pharmacy_purchase_returns"
CASH_CLOSURES = "pharmacy_cash_closures"

BILL_PARTS = ("cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "freightAmount",
              "otherCharges")
TOLERANCE = 5
ADJUST_AGAINST_DUE = "Adjust against due"
DENOMINATIONS = (500, 200, 100, 50, 20, 10, 5, 2, 1)
STAMPS = ("id", "createdAt", "updatedAt", "deletedAt")
