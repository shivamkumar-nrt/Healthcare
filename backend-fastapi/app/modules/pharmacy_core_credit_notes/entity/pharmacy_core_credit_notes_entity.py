"""Credit note entity: tables, number columns and permissions."""

NOTES_TABLE = "pharmacy_credit_notes"
ITEMS_TABLE = "pharmacy_credit_note_items"
REFUNDS_TABLE = "pharmacy_credit_note_refunds"

PERMISSIONS = ("tenant:nav.pharmacy.sales-records:read",
               "tenant:pharmacy.billing:refund", "tenant:pharmacy.dispensing:issue")

_AMOUNTS = ("taxableValue", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount", "totalAmount")
NOTE_NUMBERS = (*_AMOUNTS, "roundOffAmount", "refundedAmount", "adjustedAgainstDueAmount")
ITEM_NUMBERS = (*_AMOUNTS, "unitPrice", "gstPercent")

# (query key, where clause) in the order the list filter applies them.
FILTERS = (("branchId", '"branchId" = :branchId'), ("saleId", '"saleId" = :saleId'),
           ("dateFrom", '"noteDate" >= CAST(:dateFrom AS date)'),
           ("dateTo", '"noteDate" <= CAST(:dateTo AS date)'))
