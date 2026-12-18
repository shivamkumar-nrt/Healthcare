/**
 * The Accounts and GST & Compliance screens' calls, typed to the backend's
 * own response shapes.
 *
 * Kept beside `pharmacyApi.ts` rather than inside it: `financeApi` there
 * returns loosely-typed records and swallows failures into an empty answer,
 * which is right for a dashboard panel and wrong for a book of account - an
 * empty cash book and a cash book that failed to load must not look the same.
 * So every read here throws, and the screen shows the failure.
 *
 * Every query below sends exactly the keys its DTO declares. The API runs
 * with `forbidNonWhitelisted`, so an extra key (a `branchId` the endpoint
 * does not take, say) is a 400, not an ignored parameter.
 */

import { apiGet, apiPost, toQueryString } from '../http';

const P = '/pharmacy';
const AC = `${P}/accounting`;

// ---------------------------------------------------------------------------
// Vocabulary (mirrors backend/src/entities/pharmacy.accounting.constants.ts)
// ---------------------------------------------------------------------------

export const VOUCHER_TYPES = [
  'Receipt',
  'Payment',
  'Contra',
  'Journal',
  'Sales',
  'Purchase',
  'Debit Note',
  'Credit Note',
] as const;
export type VoucherType = (typeof VOUCHER_TYPES)[number];

export const VOUCHER_STATUSES = ['Draft', 'Posted', 'Cancelled'] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export const VOUCHER_INSTRUMENTS = [
  'Cash',
  'Cheque',
  'DD',
  'NEFT',
  'RTGS',
  'IMPS',
  'UPI',
  'Card',
  'Adjustment',
] as const;
export type VoucherInstrument = (typeof VOUCHER_INSTRUMENTS)[number];

/** The two groups that hold actual money. */
export const CASH_GROUP = 'Cash-in-Hand';
export const BANK_GROUP = 'Bank Accounts';

export const PURCHASE_RETURN_STATUSES = ['Draft', 'Sent', 'Settled', 'Cancelled'] as const;

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

/** `presentLedger` in pharmacy.accounting.service.ts. */
export interface AccountLedger {
  id: string;
  name: string;
  code: string | null;
  group: string;
  nature: string | null;
  openingBalance: number;
  openingBalanceType: 'Dr' | 'Cr';
  supplierId: string | null;
  supplierName: string | null;
  patientId: string | null;
  gstin: string | null;
  bankAccountNumber: string | null;
  isSystem: boolean;
  isActive: boolean;
}

export interface VoucherLine {
  id: string;
  lineNo: number;
  ledgerAccountId: string;
  ledgerName: string | null;
  ledgerGroup: string | null;
  debit: number;
  credit: number;
  narration: string | null;
  againstReference: string | null;
  instrumentNo: string | null;
  clearedDate: string | null;
  matchStatus: string | null;
}

/** `presentVoucher` in pharmacy.accounting.service.ts. */
export interface Voucher {
  id: string;
  voucherType: VoucherType;
  voucherNo: string | null;
  voucherDate: string;
  financialYear: string;
  status: VoucherStatus;
  narration: string | null;
  referenceNo: string | null;
  referenceDate: string | null;
  instrument: string | null;
  totalDebit: number;
  totalCredit: number;
  sourceType: string;
  /** Which event of the source document posted it (`created`, `refund:20.00`…); null when typed. */
  sourceEvent?: string | null;
  /** Posted by an operational document: not editable or cancellable here. */
  isAuto?: boolean;
  bookName: string;
  postedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  verifiedAt: string | null;
  verificationNotes: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
  lines: VoucherLine[];
}

export interface VoucherListQuery {
  from?: string;
  to?: string;
  voucherType?: VoucherType;
  status?: VoucherStatus;
  ledgerAccountId?: string;
  search?: string;
  /** The API's ceiling is 2000; the default is 500. */
  limit?: number;
  /** Only vouchers entered against this clinic branch. */
  branchId?: string;
}

export interface VoucherInput {
  voucherType: VoucherType;
  voucherDate: string;
  lines: Array<{ ledgerAccountId: string; debit: number; credit: number; narration?: string }>;
  narration?: string;
  referenceNo?: string;
  referenceDate?: string;
  instrument?: VoucherInstrument;
  branchId?: string;
  post?: boolean;
}

export interface DayBook {
  from: string;
  to: string;
  rows: Voucher[];
  voucherCount: number;
  debit: number;
  credit: number;
}

/** One row of `buildLedgerStatement`. */
export interface LedgerStatementRow {
  voucherId: string;
  voucherNo: string | null;
  voucherType: string;
  date: string;
  narration: string | null;
  referenceNo: string | null;
  againstReference: string | null;
  debit: number;
  credit: number;
  runningNetDebit: number;
  runningBalance: number;
  runningSide: 'Dr' | 'Cr';
}

export interface CashBankAccount {
  ledgerId: string;
  name: string;
  group: string;
  openingDebit: number;
  openingCredit: number;
  /** Debits to the money ledger: money in. */
  receipts: number;
  /** Credits to the money ledger: money out. */
  payments: number;
  closingDebit: number;
  closingCredit: number;
  rows: LedgerStatementRow[];
}

export interface CashBankBook {
  from: string;
  to: string;
  accounts: CashBankAccount[];
  totalReceipts: number;
  totalPayments: number;
  closingBalance: number;
}

/** `LedgerBalance` in pharmacy.accounting.ts. */
export interface LedgerBalanceRow {
  ledgerAccountId: string;
  name: string;
  code: string | null;
  group: string;
  nature: string;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingNetDebit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface DutiesAndTaxes {
  from: string;
  to: string;
  rows: LedgerBalanceRow[];
  outputTax: number;
  inputCredit: number;
  /** Positive is payable; negative is credit carried forward. */
  netPayable: number;
}

// ---------------------------------------------------------------------------
// Bank reconciliation
// ---------------------------------------------------------------------------

export type BankMatchStatus = 'Unmatched' | 'Matched' | 'Ignored';

export interface BankStatementRowInput {
  statementDate: string;
  description: string;
  referenceNo?: string;
  withdrawal?: number;
  deposit?: number;
  runningBalance?: number;
}

export interface BankImportResult {
  importBatchId: string;
  submitted: number;
  imported: number;
  skippedAsDuplicate: number;
}

export interface BankStatementLine {
  id: string;
  statementDate: string;
  description: string;
  referenceNo: string | null;
  withdrawal: number;
  deposit: number;
  runningBalance: number | null;
  matchStatus: BankMatchStatus;
  matchedVoucherLineId: string | null;
  ignoreReason: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

export interface ReconcilableBookLine {
  voucherLineId: string;
  voucherNo: string | null;
  voucherDate: string;
  narration: string | null;
  instrumentNo: string | null;
  /** Money into the bank in the books. */
  debit: number;
  /** Money out of the bank in the books. */
  credit: number;
  clearedDate: string | null;
  matchStatus: string;
}

export interface BankMatchSuggestion {
  statementLineId: string;
  voucherLineId: string;
  confidence: 'exact' | 'likely';
  reason: string;
}

export interface ReconciliationSummary {
  balanceAsPerBooks: number;
  balanceAsPerBank: number | null;
  unclearedPayments: number;
  unclearedReceipts: number;
  reconciledBalance: number;
  unmatchedStatementLines: number;
  unmatchedVoucherLines: number;
  /** `null` when no bank balance is known - not the same as tying. */
  difference: number | null;
}

export interface BankReconciliation {
  ledger: AccountLedger;
  from: string;
  to: string;
  bookLines: ReconcilableBookLine[];
  statementLines: BankStatementLine[];
  suggestions: BankMatchSuggestion[];
  summary: ReconciliationSummary;
}

// ---------------------------------------------------------------------------
// Payables
// ---------------------------------------------------------------------------

export interface SupplierOption {
  id: string;
  name: string;
  code?: string | null;
}

export interface SupplierStatementRow {
  date: string;
  kind: 'Opening' | 'Bill' | 'Payment' | 'Debit Note';
  reference: string;
  narration: string | null;
  /** Increases what is owed. */
  credit: number;
  /** Reduces what is owed. */
  debit: number;
  balance: number;
}

export interface SupplierStatement {
  supplierId: string;
  supplierName: string;
  period: { from: string; to: string };
  openingBalance: number;
  discountNotInCost: { amount: number; percent: number; note: string };
  rows: SupplierStatementRow[];
  closingBalance: number;
  totalCredit: number;
  totalDebit: number;
}

export interface AgeingBucketRow {
  bucket: string;
  label: string;
  billCount: number;
  outstanding: number;
}

export interface SupplierAgeing {
  supplierId: string;
  supplierName: string;
  outstanding: number;
  buckets: AgeingBucketRow[];
  oldestOverdueDays: number;
}

export interface PayablesAgeing {
  asOfDate: string;
  pendingReturnCredits: Array<{ supplierId: string; supplierName: string; claimedAmount: number }>;
  pendingReturnTotal: number;
  pendingReturnNote: string;
  suppliers: SupplierAgeing[];
  totals: AgeingBucketRow[];
  outstanding: number;
}

export interface DueScheduleBill {
  billId: string;
  billNo: string;
  billDate: string;
  dueDate: string | null;
  outstanding: number;
  daysToDue: number | null;
}

export interface DueScheduleSupplier {
  supplierId: string;
  supplierName: string;
  dueWithinHorizon: number;
  overdue: number;
  availableCredit: number;
  cashRequired: number;
  earliestDueDate: string | null;
  bills: DueScheduleBill[];
}

export interface DueSchedule {
  asOf: string;
  horizonDays: number;
  buckets: Array<{
    key: 'overdue' | 'due-now' | 'due-soon' | 'later' | 'undated';
    label: string;
    billCount: number;
    amount: number;
  }>;
  suppliers: DueScheduleSupplier[];
  totals: { dueWithinHorizon: number; overdue: number; availableCredit: number; cashRequired: number };
  note: string;
}

// ---------------------------------------------------------------------------
// GST
// ---------------------------------------------------------------------------

export interface PurchaseRegisterRow {
  supplierName: string;
  supplierGstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalAmount: number;
  /** False when the tax cannot be claimed - a supplier with no GSTIN. */
  itcEligible: boolean;
  itcIneligibleReason: string | null;
}

export type PurchaseRegisterTotals = Omit<
  PurchaseRegisterRow,
  'supplierName' | 'supplierGstin' | 'invoiceNumber' | 'invoiceDate' | 'itcEligible' | 'itcIneligibleReason'
>;

export interface PurchaseRegister {
  period: { from: string; to: string };
  rows: PurchaseRegisterRow[];
  /** Every bill as invoiced. */
  totals: PurchaseRegisterTotals;
  /** Only what can be claimed as input credit. */
  itcTotals: PurchaseRegisterTotals;
  /** Deliveries with no supplier bill yet: no credit until one is recorded. */
  unbilledReceipts: { count: number; totalValue: number };
}

export interface GstRateRow {
  ratePercent: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1B2bRow {
  buyerGstin: string;
  buyerName: string | null;
  invoices: Array<{
    invoiceNumber: string;
    invoiceDate: string;
    invoiceValue: number;
    placeOfSupply: string | null;
    reverseCharge: 'N' | 'Y';
    invoiceType: string;
    items: GstRateRow[];
  }>;
}

export interface Gstr1B2csRow extends GstRateRow {
  supplyType: 'INTER' | 'INTRA';
  placeOfSupply: string | null;
}

export interface Gstr1HsnItem {
  name: string;
  qty: number;
  /** What `qty` counts ("Tablet"); absent from older servers. */
  salesUnitLabel?: string | null;
  /** The pack it comes in ("Strip"), and how many loose units it holds. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  taxableValue: number;
  tax: number;
  totalValue: number;
}

export interface Gstr1HsnRow {
  hsnCode: string;
  /** What the code covers, not an item name. */
  description: string | null;
  /** The items sold under this code and rate; for the screen, not the return. */
  items?: Gstr1HsnItem[];
  uqc: string;
  totalQty: number;
  totalValue: number;
  taxableValue: number;
  ratePercent: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1CdnRow {
  buyerGstin: string | null;
  buyerName: string | null;
  noteNumber: string;
  noteDate: string;
  noteType: 'C' | 'D';
  originalInvoiceNumber: string | null;
  originalInvoiceDate: string | null;
  placeOfSupply: string | null;
  noteValue: number;
  items: GstRateRow[];
}

export interface Gstr1 {
  period: { from: string; to: string };
  gstin: string | null;
  b2b: Gstr1B2bRow[];
  b2cs: Gstr1B2csRow[];
  cdnr: Gstr1CdnRow[];
  cdnur: Gstr1CdnRow[];
  hsn: Gstr1HsnRow[];
  documents: Array<{
    natureOfDocument: string;
    fromSerial: string;
    toSerial: string;
    totalNumber: number;
    cancelled: number;
  }>;
  counts: { invoices: number; creditNotes: number };
}

export interface HsnAudit {
  checkedCount: number;
  mismatches: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    hsnCode: string;
    chargedGstRate: number;
    expectedGstRate: number;
    headingDescription: string;
    suggestion: string;
  }>;
  malformed: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    hsnCode: string;
    problem: string | null;
  }>;
  totals: { mismatchCount: number; malformedCount: number };
}

/**
 * A sales credit note as the list returns it. The list now sends the amounts
 * as numbers (backend pharmacy.note-presenters.ts); `number | string` stays so
 * a raw entity (e.g. a refund's response) is still read safely via `toNumber`.
 */
export interface SalesCreditNote {
  id: string;
  noteNumber: string;
  noteDate: string;
  originalInvoiceNumber: string | null;
  originalInvoiceDate: string | null;
  patientId: string | null;
  customerName: string;
  buyerGstin: string | null;
  reason: string | null;
  taxableValue: number | string;
  cgstAmount: number | string;
  sgstAmount: number | string;
  igstAmount: number | string;
  cessAmount: number | string;
  totalAmount: number | string;
  /** How the note was settled when it was raised, e.g. "Adjust against due". */
  refundMethod: string | null;
  /** How the money paid back went, each method once (the payouts' own). */
  paidBackMethods?: string[];
  refundedAmount: number | string;
  adjustedAgainstDueAmount: number | string;
  notes: string | null;
  items?: NoteItem[];
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** A purchase return (the supplier-side debit note); list amounts arrive as numbers. */
export interface PurchaseReturnNote {
  id: string;
  noteNumber: string;
  noteDate: string;
  supplierId: string;
  supplier?: { id: string; name: string } | null;
  supplierGstin: string | null;
  supplierInvoiceNo: string | null;
  reason: string;
  status: string;
  taxableValue: number | string;
  cgstAmount: number | string;
  sgstAmount: number | string;
  igstAmount: number | string;
  totalAmount: number | string;
  settledAmount: number | string;
  notes: string | null;
  items?: NoteItem[];
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** One line of a credit note or a purchase return, as the entity. */
export interface NoteItem {
  id: string;
  medicineName: string;
  batchNo: string | null;
  hsnCode: string | null;
  qty: number | string;
  /** The loose unit `qty` counts ("Tablet"); absent from older responses. */
  unitLabel?: string | null;
  /** On a purchase return: the pack it was bought in, to show `qty` in strips. */
  packLabel?: string | null;
  unitsPerPack?: number | null;
  gstPercent: number | string;
  taxableValue: number | string;
  totalAmount: number | string;
}

export interface CreditNoteRefundInput {
  amount: number;
  refundMethod?: string;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

interface Range {
  from: string;
  to: string;
}

/**
 * A books period narrowed to one clinic branch. In a branch view the API
 * leaves the clinic-wide ledger opening balances out (they carry no branch),
 * so balances start from that branch's own vouchers.
 */
interface BranchRange extends Range {
  branchId?: string;
}

interface IsoRange {
  dateFrom: string;
  dateTo: string;
}

function list<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

export const accountsApi = {
  // --- ledgers and vouchers (pharmacy-accounting.controller.ts) -----------

  async ledgers(params: { group?: string; partyOnly?: boolean; search?: string } = {}) {
    return list(await apiGet<AccountLedger[]>(`${AC}/ledgers${toQueryString(params)}`));
  },

  async vouchers(params: VoucherListQuery = {}) {
    return list(
      await apiGet<Voucher[]>(`${AC}/vouchers${toQueryString({ ...params })}`),
    );
  },

  createVoucher(payload: VoucherInput) {
    return apiPost<Voucher>(`${AC}/vouchers`, payload);
  },

  postVoucher(id: string) {
    return apiPost<Voucher>(`${AC}/vouchers/${id}/post`, {});
  },

  /** The reason is required by the API. */
  cancelVoucher(id: string, reason: string) {
    return apiPost<Voucher>(`${AC}/vouchers/${id}/cancel`, { reason });
  },

  verifyVoucher(id: string, notes?: string) {
    return apiPost<Voucher>(`${AC}/vouchers/${id}/verify`, notes ? { notes } : {});
  },

  // --- books ---------------------------------------------------------------

  /** Posted vouchers only. Takes `from`, `to`, `branchId` and `voucherType`. */
  dayBook(range: BranchRange & { voucherType?: VoucherType }) {
    return apiGet<DayBook>(`${AC}/books/day-book${toQueryString({ ...range })}`);
  },

  /** Every Cash-in-Hand and Bank Accounts ledger, each with its statement. */
  cashBankBook(range: BranchRange) {
    return apiGet<CashBankBook>(`${AC}/books/cash-bank${toQueryString({ ...range })}`);
  },

  dutiesAndTaxes(range: BranchRange) {
    return apiGet<DutiesAndTaxes>(`${AC}/books/duties-and-taxes${toQueryString({ ...range })}`);
  },

  // --- bank reconciliation -------------------------------------------------

  importBankStatement(payload: { ledgerAccountId: string; rows: BankStatementRowInput[] }) {
    return apiPost<BankImportResult>(`${AC}/bank/import`, payload);
  },

  async bankStatementLines(params: {
    ledgerAccountId: string;
    from?: string;
    to?: string;
    matchStatus?: BankMatchStatus;
  }) {
    return list(
      await apiGet<BankStatementLine[]>(`${AC}/bank/statement-lines${toQueryString({ ...params })}`),
    );
  },

  bankReconciliation(params: { ledgerAccountId: string } & Range) {
    return apiGet<BankReconciliation>(`${AC}/bank/reconciliation${toQueryString({ ...params })}`);
  },

  matchBankLine(payload: { statementLineId: string; voucherLineId: string; clearedDate?: string }) {
    return apiPost<{ matched: boolean }>(`${AC}/bank/match`, payload);
  },

  unmatchBankLine(statementLineId: string) {
    return apiPost<{ unmatched: boolean }>(`${AC}/bank/statement-lines/${statementLineId}/unmatch`, {});
  },

  /** The reason is required by the API. */
  ignoreBankLine(statementLineId: string, reason: string) {
    return apiPost<{ ignored: boolean }>(`${AC}/bank/statement-lines/${statementLineId}/ignore`, {
      reason,
    });
  },

  // --- payables (pharmacy.controller.ts) -----------------------------------

  /** Stock, purchase or accounting:read (id, code and name only). */
  async supplierOptions() {
    return list(await apiGet<SupplierOption[]>(`${P}/suppliers/options`));
  },

  /** Takes `dateFrom`/`dateTo` and nothing else. */
  supplierStatement(supplierId: string, range: IsoRange) {
    return apiGet<SupplierStatement>(
      `${P}/suppliers/${supplierId}/statement${toQueryString({ ...range })}`,
    );
  },

  payablesAgeing(params: { asOfDate?: string; supplierId?: string } = {}) {
    return apiGet<PayablesAgeing>(`${P}/payables/ageing${toQueryString(params)}`);
  },

  /** Clinic-wide, or one supplier's bills and credit with `supplierId`. */
  dueSchedule(params: { asOfDate?: string; withinDays?: number; supplierId?: string } = {}) {
    return apiGet<DueSchedule>(`${P}/payables/due-schedule${toQueryString(params)}`);
  },

  // --- GST -----------------------------------------------------------------

  /** Takes `dateFrom`/`dateTo` only: no branch. */
  purchaseRegister(range: IsoRange) {
    return apiGet<PurchaseRegister>(`${P}/returns/purchase-register${toQueryString({ ...range })}`);
  },

  gstr1(params: IsoRange & { branchId?: string | null }) {
    return apiGet<Gstr1>(`${P}/returns/gstr1${toQueryString({ ...params })}`);
  },

  hsnAudit() {
    return apiGet<HsnAudit>(`${P}/reports/hsn-audit`);
  },

  // --- notes ---------------------------------------------------------------

  async creditNotes(params: Partial<IsoRange> & { saleId?: string } = {}) {
    return list(await apiGet<SalesCreditNote[]>(`${P}/credit-notes${toQueryString(params)}`));
  },

  refundCreditNote(id: string, payload: CreditNoteRefundInput) {
    return apiPost<SalesCreditNote>(`${P}/credit-notes/${id}/refund`, payload);
  },

  async purchaseReturns(
    params: Partial<IsoRange> & { supplierId?: string; status?: string } = {},
  ) {
    return list(
      await apiGet<PurchaseReturnNote[]>(`${P}/purchase-returns${toQueryString(params)}`),
    );
  },
};
