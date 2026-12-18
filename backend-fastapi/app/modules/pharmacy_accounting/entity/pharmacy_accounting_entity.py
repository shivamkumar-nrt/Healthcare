"""Pharmacy accounting entities: chart groups, system ledgers, voucher types and SELECT lists.
Copied from pharmacy.accounting.constants.ts."""

# group, nature, statement, normal balance, sort order
GROUPS = (
    ('Cash-in-Hand', 'Asset', 'BalanceSheet', 'Dr', 10),
    ('Bank Accounts', 'Asset', 'BalanceSheet', 'Dr', 20),
    ('Sundry Debtors', 'Asset', 'BalanceSheet', 'Dr', 30),
    ('Stock-in-Hand', 'Asset', 'BalanceSheet', 'Dr', 40),
    ('Loans & Advances (Asset)', 'Asset', 'BalanceSheet', 'Dr', 50),
    ('Deposits (Asset)', 'Asset', 'BalanceSheet', 'Dr', 60),
    ('Fixed Assets', 'Asset', 'BalanceSheet', 'Dr', 70),
    ('Investments', 'Asset', 'BalanceSheet', 'Dr', 80),
    ('Capital Account', 'Liability', 'BalanceSheet', 'Cr', 110),
    ('Reserves & Surplus', 'Liability', 'BalanceSheet', 'Cr', 120),
    ('Loans (Liability)', 'Liability', 'BalanceSheet', 'Cr', 130),
    ('Sundry Creditors', 'Liability', 'BalanceSheet', 'Cr', 140),
    ('Duties & Taxes', 'Liability', 'BalanceSheet', 'Cr', 150),
    ('Provisions', 'Liability', 'BalanceSheet', 'Cr', 160),
    ('Current Liabilities', 'Liability', 'BalanceSheet', 'Cr', 170),
    ('Sales Accounts', 'Income', 'Trading', 'Cr', 210),
    ('Direct Incomes', 'Income', 'Trading', 'Cr', 220),
    ('Indirect Incomes', 'Income', 'ProfitAndLoss', 'Cr', 230),
    ('Purchase Accounts', 'Expense', 'Trading', 'Dr', 310),
    ('Direct Expenses', 'Expense', 'Trading', 'Dr', 320),
    ('Indirect Expenses', 'Expense', 'ProfitAndLoss', 'Dr', 330),
    ('Suspense', 'Liability', 'BalanceSheet', 'Cr', 900),
)

# system key, name, group, description
SYSTEM_LEDGERS = (
    ('CASH', 'Cash in Hand', 'Cash-in-Hand',
     'The counter drawer. Where every cash sale and payout lands.'),
    ('CARD_SETTLEMENT', 'Card / UPI Settlement', 'Bank Accounts',
     'Card and UPI takings posted before card and UPI got a ledger each. New tenders go to Card Settlement or UPI Settlement.'),
    ('CAPITAL', 'Capital Account', 'Capital Account',
     'The owner’s stake, and where the period result closes.'),
    ('SALES', 'Pharmacy Sales', 'Sales Accounts',
     'Counter and prescription sales, net of tax.'),
    ('SALES_RETURN', 'Sales Returns', 'Sales Accounts',
     'Goods taken back from customers. Inside Sales so the trading account shows sales net, rather than as an expense.'),
    ('PURCHASE', 'Pharmacy Purchases', 'Purchase Accounts',
     'Stock bought in, net of tax.'),
    ('PURCHASE_RETURN', 'Purchase Returns', 'Purchase Accounts',
     'Stock sent back to suppliers. Inside Purchases so cost of goods reads net.'),
    ('STOCK', 'Closing Stock', 'Stock-in-Hand',
     'The stock ledger. Reports take the real figure from batch valuation; this carries the last posted journal.'),
    ('CGST_OUTPUT', 'Output CGST', 'Duties & Taxes',
     'CGST collected on sales, owed to the government.'),
    ('SGST_OUTPUT', 'Output SGST', 'Duties & Taxes',
     'SGST collected on sales, owed to the government.'),
    ('IGST_OUTPUT', 'Output IGST', 'Duties & Taxes',
     'IGST collected on inter-state sales.'),
    ('CGST_INPUT', 'Input CGST', 'Duties & Taxes',
     'CGST paid on purchases, claimable as credit.'),
    ('SGST_INPUT', 'Input SGST', 'Duties & Taxes',
     'SGST paid on purchases, claimable as credit.'),
    ('IGST_INPUT', 'Input IGST', 'Duties & Taxes',
     'IGST paid on inter-state purchases.'),
    ('DISCOUNT_ALLOWED', 'Discount Allowed', 'Indirect Expenses',
     'Discount given at the counter.'),
    ('DISCOUNT_RECEIVED', 'Discount Received', 'Indirect Incomes',
     'Trade and settlement discount received from suppliers.'),
    ('ROUND_OFF', 'Round Off', 'Indirect Expenses',
     'The paisa a rounded bill total leaves behind. Small, and the reason a trial balance ties.'),
    ('CASH_VARIANCE', 'Cash Shortage / Overage', 'Indirect Expenses',
     'Where a counted drawer that did not balance is booked.'),
    ('STOCK_WRITE_OFF', 'Stock Write-off', 'Indirect Expenses',
     'Expired, damaged and lost stock, once approved.'),
    ('SUSPENSE', 'Suspense', 'Suspense',
     'The holding account for an entry nobody has classified. Visible in every report so it cannot be forgotten.'),
    ('BANK', 'Bank Account', 'Bank Accounts',
     'The clinic’s main bank account. Supplier payments by cheque, NEFT, RTGS or UPI leave from here.'),
    ('PAYMENT_GATEWAY', 'Payment Gateway', 'Bank Accounts',
     'Online (payment link) collections the gateway has not settled to the bank yet.'),
    ('COUNTER_CUSTOMER', 'Counter Customer', 'Sundry Debtors',
     'The single party every walk-in and fully paid bill is posted against, so the books do not fill with one-off debtors.'),
    ('PATIENT_ADVANCE', 'Advance from Patients', 'Current Liabilities',
     'Patient wallet money: redeemed on a bill, or credited back by a return refunded to the wallet.'),
    ('CESS_OUTPUT', 'Output Cess', 'Duties & Taxes',
     'Compensation cess collected on sales.'),
    ('CESS_INPUT', 'Input Cess', 'Duties & Taxes',
     'Compensation cess paid on purchases.'),
    ('DELIVERY_INCOME', 'Delivery Charges', 'Indirect Incomes',
     'Home-delivery charges billed to customers: added after tax, no GST. Not goods, so not a sales ledger.'),
    ('FREIGHT_INWARD', 'Freight Inward', 'Direct Expenses',
     'Freight charged on supplier bills.'),
    ('PURCHASE_CHARGES', 'Other Purchase Charges', 'Direct Expenses',
     'Other charges on supplier bills (packing, handling).'),
    ('CARD_CLEARING', 'Card Settlement', 'Bank Accounts',
     'Money taken by card that the acquirer has not paid over yet. Separate from the bank because the two clear days apart.'),
    ('UPI_CLEARING', 'UPI Settlement', 'Bank Accounts',
     'Money taken by UPI that has not reached the bank yet. Separate from card because the two settle on different days.'),
)

# voucher type: book, number prefix, counter scope
VOUCHER_TYPES = {
    'Receipt': ('Receipt Book', 'RCP', 'VCH-RCP'),
    'Payment': ('Payment Book', 'PMT', 'VCH-PMT'),
    'Contra': ('Contra Book', 'CTR', 'VCH-CTR'),
    'Journal': ('Journal Book', 'JRN', 'VCH-JRN'),
    'Sales': ('Sale Register', 'SLS', 'VCH-SLS'),
    'Purchase': ('Purchase Register', 'PUR', 'VCH-PUR'),
    'Debit Note': ('Debit Note Register', 'DBN', 'VCH-DBN'),
    'Credit Note': ('Credit Note Register', 'CRN', 'VCH-CRN'),
}
STATUSES = ("Draft", "Posted", "Cancelled")
INSTRUMENTS = ("Cash", "Cheque", "DD", "NEFT", "RTGS", "IMPS", "UPI", "Card", "Adjustment")


LEDGER_COLUMNS = (
    "name", "code", "group", "openingBalance", "openingBalanceType", "openingAsOn", "supplierId",
    "patientId", "gstin", "pan", "address", "state", "stateCode", "phone", "email", "bankIfsc",
    "bankAccountNumber", "creditLimitAmount", "creditDays", "budgetAmount", "budgetPeriod",
    "isActive", "notes",
)
MONEY_COLUMNS = ("openingBalance", "creditLimitAmount", "budgetAmount")

LEDGER_SELECT = (
    'SELECT l.*, l."group"::text AS "group", s.name AS "supplierName"'
    ' FROM pharmacy_ledger_accounts l LEFT JOIN pharmacy_suppliers s ON s.id = l."supplierId"'
    ' AND s."deletedAt" IS NULL WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL'
)

VOUCHER_SELECT = ('SELECT v.*, v."voucherType"::text AS "voucherType", v.status::text AS status,'
                  ' v.instrument::text AS instrument, v."sourceType"::text AS "sourceType"'
                  ' FROM pharmacy_vouchers v WHERE v."tenantId" = :tenant AND v."deletedAt" IS NULL')
