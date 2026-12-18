"""Pharmacy auto-posting: source catalogue and limits."""

SOURCES = (("POS Sale", "POS bills"), ("POS Payment", "POS tenders"),
           ("Credit Note", "Sales returns"), ("Supplier Bill", "Supplier bills"),
           ("Supplier Payment", "Supplier payments"), ("Purchase Return", "Purchase returns"),
           ("Stock Write-off", "Stock write-offs"), ("COD Remittance", "Courier COD remittances"),
           ("Cash Closure", "Cash closure variances"))
RUN_DOCUMENT_LIMIT = 500
FAILURE_REPORT_LIMIT = 50

SALE_DATE = 'COALESCE(s."invoiceDate", CAST(s."createdAt" AS date))'
TENDER_DATE = 'COALESCE(p."collectedOn", s."invoiceDate", CAST(s."createdAt" AS date))'
OWN_TENDER = 'p."codRemittanceId" IS NULL'

# source: document table alias, FROM, WHERE, posted test
SIMPLE = {
    "Credit Note": ("n", "pharmacy_credit_notes n", 'n."noteDate"', "", "created"),
    "Supplier Bill": ("b", "pharmacy_supplier_bills b", 'b."billDate"',
                      " AND b.status <> 'Cancelled'", "created"),
    "Supplier Payment": ("y", "pharmacy_supplier_payments y", 'y."paymentDate"', "", "created"),
    "Purchase Return": ("r", "pharmacy_purchase_returns r", 'r."noteDate"',
                        " AND r.status <> 'Cancelled'", "created"),
    "Stock Write-off": ("w", "pharmacy_write_offs w", 'CAST(w."approvedAt" AS date)',
                        " AND w.status = 'Approved'", "approved"),
    "COD Remittance": ("r", "pharmacy_cod_remittances r", 'r."remittedOn"', " AND r.amount > 0",
                       "created"),
    "Cash Closure": ("c", "pharmacy_cash_closures c", 'c."businessDate"',
                     ' AND c."varianceAmount" <> 0', "created"),
}
