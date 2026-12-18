import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";

/**
 * The books, from the browser (§2 Accounts, §3 Books, §9 Final Reports).
 *
 * A service of its own rather than more methods on `pharmacy.service.ts`,
 * which is already five and a half thousand lines. The split matches the
 * backend's: everything here talks to one controller, and none of it touches
 * stock.
 *
 * Every number that reaches these types is already rounded and already
 * classified by the API. Nothing in this file does arithmetic — a total
 * recomputed in the client is a second answer to a question the books have
 * already answered, and the two eventually disagree.
 */

// ── Types ─────────────────────────────────────────────────────────────────

export type AccountNature = "Asset" | "Liability" | "Income" | "Expense";
export type AccountStatement = "Trading" | "ProfitAndLoss" | "BalanceSheet";
export type BalanceSide = "Dr" | "Cr";

export type VoucherType =
  | "Receipt"
  | "Payment"
  | "Contra"
  | "Journal"
  | "Sales"
  | "Purchase"
  | "Debit Note"
  | "Credit Note";

export type VoucherStatus = "Draft" | "Posted" | "Cancelled";

export type BankMatchStatus = "Unmatched" | "Matched" | "Ignored";

export interface AccountGroupDefinition {
  group: string;
  nature: AccountNature;
  statement: AccountStatement;
  normalBalance: BalanceSide;
  sortOrder: number;
}

export interface LedgerAccount {
  id: string;
  name: string;
  code: string | null;
  group: string;
  nature: AccountNature | null;
  statement: AccountStatement | null;
  openingBalance: number;
  openingBalanceType: BalanceSide;
  openingAsOn: string | null;
  supplierId: string | null;
  supplierName: string | null;
  patientId: string | null;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  state: string | null;
  stateCode: string | null;
  phone: string | null;
  email: string | null;
  bankIfsc: string | null;
  bankAccountNumber: string | null;
  creditLimitAmount: number | null;
  creditDays: number | null;
  budgetAmount: number | null;
  budgetPeriod: "Monthly" | "Quarterly" | "Yearly" | null;
  isSystem: boolean;
  systemKey: string | null;
  isActive: boolean;
  notes: string | null;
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
  againstDueDate: string | null;
  instrumentNo: string | null;
  clearedDate: string | null;
  matchStatus: BankMatchStatus;
}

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
  sourceId: string | null;
  bookName: string;
  postedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  verifiedAt: string | null;
  verificationNotes: string | null;
  lines: VoucherLine[];
}

export interface VoucherLineInput {
  ledgerAccountId: string;
  debit?: number;
  credit?: number;
  narration?: string;
}

export interface DayBook {
  from: string;
  to: string;
  rows: Voucher[];
  voucherCount: number;
  debit: number;
  credit: number;
}

export interface EntryBook extends DayBook {
  voucherType: VoucherType;
  bookName: string;
}

export interface LedgerStatementRow {
  voucherId: string;
  voucherNo: string | null;
  voucherType: VoucherType;
  date: string;
  narration: string | null;
  referenceNo: string | null;
  againstReference: string | null;
  debit: number;
  credit: number;
  runningNetDebit: number;
  runningBalance: number;
  runningSide: BalanceSide;
}

export interface LedgerStatement {
  ledger: LedgerAccount;
  from: string;
  to: string;
  openingDebit: number;
  openingCredit: number;
  rows: LedgerStatementRow[];
  totalDebit: number;
  totalCredit: number;
  closingNetDebit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface CashBankAccountBook {
  ledgerId: string;
  name: string;
  group: string;
  openingDebit: number;
  openingCredit: number;
  receipts: number;
  payments: number;
  closingDebit: number;
  closingCredit: number;
  rows: LedgerStatementRow[];
}

export interface CashBankBook {
  from: string;
  to: string;
  accounts: CashBankAccountBook[];
  totalReceipts: number;
  totalPayments: number;
  closingBalance: number;
}

export interface TrialBalanceRow {
  ledgerAccountId: string;
  name: string;
  code: string | null;
  group: string;
  nature: AccountNature;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingNetDebit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface TrialBalance {
  asOn: string;
  rows: TrialBalanceRow[];
  totalOpeningDebit: number;
  totalOpeningCredit: number;
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  difference: number;
  isBalanced: boolean;
}

export interface GroupSummaryRow {
  group: string;
  nature: AccountNature;
  closingDebit: number;
  closingCredit: number;
  ledgerCount: number;
}

export interface DutiesAndTaxes {
  from: string;
  to: string;
  rows: TrialBalanceRow[];
  outputTax: number;
  inputCredit: number;
  netPayable: number;
}

export type AgeingBucket =
  | "notDue"
  | "days1To30"
  | "days31To60"
  | "days61To90"
  | "over90";

export interface OutstandingRow {
  ledgerAccountId: string;
  ledgerName: string;
  reference: string;
  documentDate: string;
  dueDate: string | null;
  amount: number;
  settled: number;
  balance: number;
  daysOverdue: number;
  bucket: AgeingBucket;
}

export interface OutstandingReport {
  asOn: string;
  rows: OutstandingRow[];
  totals: Record<AgeingBucket, number>;
  totalOutstanding: number;
}

export interface StatementLine {
  label: string;
  group: string | null;
  amount: number;
  ledgerAccountId?: string;
}

export interface TradingAccount {
  debitSide: StatementLine[];
  creditSide: StatementLine[];
  totalDebit: number;
  totalCredit: number;
  grossProfit: number;
  grossLoss: number;
  netSales: number;
  costOfGoodsSold: number;
  /**
   * Stock in the statement, no trade behind it.
   *
   * Set when purchases and sales are both zero while stock is not — the state
   * a pharmacy is in before any operational document posts a voucher. The sums
   * then report the whole stock value as gross profit and a negative cost of
   * goods sold, both arithmetically correct and both meaningless. The screen
   * must say so rather than print a profit.
   */
  hasNoPostedTrade: boolean;
}

export interface ProfitAndLossAccount {
  debitSide: StatementLine[];
  creditSide: StatementLine[];
  totalDebit: number;
  totalCredit: number;
  netProfit: number;
  netLoss: number;
  indirectIncome: number;
  indirectExpense: number;
}

export interface BalanceSheet {
  asOn: string;
  liabilities: StatementLine[];
  assets: StatementLine[];
  totalLiabilities: number;
  totalAssets: number;
  difference: number;
  isBalanced: boolean;
}

export interface FinalAccounts {
  from: string;
  to: string;
  financialYear: string;
  trading: TradingAccount;
  profitAndLoss: ProfitAndLossAccount;
  balanceSheet: BalanceSheet;
  trialBalance: TrialBalance;
  closingStockSource: string;
  closingStock: number;
  openingStock: number;
}

export interface FinancialRatio {
  key: string;
  label: string;
  value: number | null;
  unit: "ratio" | "percent" | "days" | "times";
  basis: string;
}

export interface RatioAnalysis {
  from: string;
  to: string;
  ratios: FinancialRatio[];
  inputs: {
    currentAssets: number;
    currentLiabilities: number;
    debtors: number;
    creditors: number;
    netPurchases: number;
    periodDays: number;
  };
}

export interface CashFlow {
  from: string;
  to: string;
  operating: {
    netProfit: number;
    debtorMovement: number;
    stockMovement: number;
    creditorMovement: number;
    taxMovement: number;
    total: number;
  };
  investing: { total: number };
  financing: { total: number };
  openingCash: number;
  closingCash: number;
  netMovement: number;
  unexplained: number;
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
}

export interface BankMatchSuggestion {
  statementLineId: string;
  voucherLineId: string;
  confidence: "exact" | "likely";
  reason: string;
}

export interface ReconciliationBookLine {
  voucherLineId: string;
  voucherNo: string | null;
  voucherDate: string;
  narration: string | null;
  instrumentNo: string | null;
  debit: number;
  credit: number;
  clearedDate: string | null;
  matchStatus: BankMatchStatus;
}

export interface BankReconciliation {
  ledger: LedgerAccount;
  from: string;
  to: string;
  bookLines: ReconciliationBookLine[];
  statementLines: BankStatementLine[];
  suggestions: BankMatchSuggestion[];
  summary: {
    balanceAsPerBooks: number;
    balanceAsPerBank: number | null;
    unclearedPayments: number;
    unclearedReceipts: number;
    reconciledBalance: number;
    unmatchedStatementLines: number;
    unmatchedVoucherLines: number;
    difference: number | null;
  };
}

export interface VoucherAuditFinding {
  check: string;
  severity: "high" | "medium" | "low";
  description: string;
  vouchers: Array<{
    id: string;
    voucherNo: string | null;
    voucherDate: string;
    voucherType: string;
    amount: number;
    detail: string;
  }>;
}

export interface VoucherAudit {
  from: string;
  to: string;
  voucherCount: number;
  trialBalanceDifference: number;
  trialBalanceIsBalanced: boolean;
  findings: VoucherAuditFinding[];
  cleanChecks: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Query string from a filter object, dropping empties and `"all"`.
 *
 * Deliberately not the paginated `buildQuery` from `pharmacy.service.ts`: none
 * of these endpoints paginate, and that helper appends `page` and `limit` by
 * default — which a day book would silently honour by returning the first
 * hundred vouchers of a year.
 */
const query = (filters: Record<string, unknown>) => {
  const params = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(filters)) {
    if (rawValue === undefined || rawValue === null) continue;
    const value = String(rawValue).trim();
    if (!value || value === "all") continue;
    params.set(key, value);
  }
  const search = params.toString();
  return search ? `?${search}` : "";
};

/** One branch's own opening for a ledger. */
export interface LedgerBranchOpening {
  branchId: string;
  branchName: string | null;
  openingBalance: number;
  openingBalanceType: BalanceSide;
}

const get = <T>(endpoint: string) =>
  clientApi<T>(endpoint, { cache: "no-store" });

const send = <T>(endpoint: string, method: string, body?: unknown) =>
  clientApi<T>(endpoint, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

// ── Service ───────────────────────────────────────────────────────────────

export const pharmacyAccountingService = {
  // Masters
  listAccountGroups() {
    return get<AccountGroupDefinition[]>(ApiEndpoints.Pharmacy.AccountGroups);
  },

  listLedgers(
    filters: {
      group?: string;
      search?: string;
      includeInactive?: boolean;
      partyOnly?: boolean;
    } = {},
  ) {
    return get<LedgerAccount[]>(
      `${ApiEndpoints.Pharmacy.Ledgers}${query(filters)}`,
    );
  },

  getLedger(id: string) {
    return get<LedgerAccount>(ApiEndpoints.Pharmacy.LedgerById(id));
  },

  createLedger(payload: Partial<LedgerAccount>) {
    return send<LedgerAccount>(ApiEndpoints.Pharmacy.Ledgers, "POST", payload);
  },

  updateLedger(id: string, payload: Partial<LedgerAccount>) {
    return send<LedgerAccount>(
      ApiEndpoints.Pharmacy.LedgerById(id),
      "PATCH",
      payload,
    );
  },

  /** Each branch's own opening for a ledger; a branch without one opens at 0. */
  listBranchOpenings(id: string) {
    return get<LedgerBranchOpening[]>(
      ApiEndpoints.Pharmacy.LedgerBranchOpenings(id),
    );
  },

  /** Record one branch's opening; 0 removes it. Returns every branch's. */
  setBranchOpening(
    id: string,
    branchId: string,
    payload: { openingBalance: number; openingBalanceType: BalanceSide },
  ) {
    return send<LedgerBranchOpening[]>(
      ApiEndpoints.Pharmacy.LedgerBranchOpening(id, branchId),
      "PUT",
      payload,
    );
  },

  deleteLedger(id: string) {
    return send<{ id: string; deleted: boolean }>(
      ApiEndpoints.Pharmacy.LedgerById(id),
      "DELETE",
    );
  },

  // Vouchers
  listVouchers(
    filters: {
      from?: string;
      to?: string;
      voucherType?: VoucherType;
      status?: VoucherStatus;
      ledgerAccountId?: string;
      search?: string;
      verified?: boolean;
      limit?: number;
    } = {},
  ) {
    return get<Voucher[]>(
      `${ApiEndpoints.Pharmacy.Vouchers}${query(filters)}`,
    );
  },

  getVoucher(id: string) {
    return get<Voucher>(ApiEndpoints.Pharmacy.VoucherById(id));
  },

  createVoucher(payload: {
    voucherType: VoucherType;
    voucherDate: string;
    lines: VoucherLineInput[];
    narration?: string;
    referenceNo?: string;
    referenceDate?: string;
    instrument?: string;
    post?: boolean;
  }) {
    return send<Voucher>(ApiEndpoints.Pharmacy.Vouchers, "POST", payload);
  },

  updateVoucher(
    id: string,
    payload: {
      voucherDate?: string;
      lines?: VoucherLineInput[];
      narration?: string;
      referenceNo?: string;
      referenceDate?: string;
      instrument?: string;
    },
  ) {
    return send<Voucher>(
      ApiEndpoints.Pharmacy.VoucherById(id),
      "PATCH",
      payload,
    );
  },

  postVoucher(id: string) {
    return send<Voucher>(ApiEndpoints.Pharmacy.VoucherPost(id), "POST");
  },

  cancelVoucher(id: string, reason: string) {
    return send<Voucher>(ApiEndpoints.Pharmacy.VoucherCancel(id), "POST", {
      reason,
    });
  },

  verifyVoucher(id: string, notes?: string) {
    return send<Voucher>(ApiEndpoints.Pharmacy.VoucherVerify(id), "POST", {
      notes,
    });
  },

  buildVoucherAudit(range: { from: string; to: string }) {
    return get<VoucherAudit>(
      `${ApiEndpoints.Pharmacy.VoucherAudit}${query(range)}`,
    );
  },

  // Books
  buildDayBook(range: { from: string; to: string }) {
    return get<DayBook>(`${ApiEndpoints.Pharmacy.BookDayBook}${query(range)}`);
  },

  buildEntryBook(filters: {
    from: string;
    to: string;
    voucherType: VoucherType;
  }) {
    return get<EntryBook>(
      `${ApiEndpoints.Pharmacy.BookEntryBook}${query(filters)}`,
    );
  },

  buildLedgerStatement(filters: {
    ledgerAccountId: string;
    from: string;
    to: string;
  }) {
    return get<LedgerStatement>(
      `${ApiEndpoints.Pharmacy.BookLedgerStatement}${query(filters)}`,
    );
  },

  buildCashBankBook(range: { from: string; to: string }) {
    return get<CashBankBook>(
      `${ApiEndpoints.Pharmacy.BookCashBank}${query(range)}`,
    );
  },

  buildDutiesAndTaxes(range: { from: string; to: string }) {
    return get<DutiesAndTaxes>(
      `${ApiEndpoints.Pharmacy.BookDutiesAndTaxes}${query(range)}`,
    );
  },

  buildOutstandings(filters: {
    side: "debtors" | "creditors";
    asOn?: string;
  }) {
    return get<OutstandingReport>(
      `${ApiEndpoints.Pharmacy.BookOutstandings}${query(filters)}`,
    );
  },

  // Final reports
  buildTrialBalance(
    filters: { asOn?: string; from?: string; includeZeroBalances?: boolean } = {},
  ) {
    return get<TrialBalance>(
      `${ApiEndpoints.Pharmacy.FinalTrialBalance}${query(filters)}`,
    );
  },

  buildGroupSummary(filters: { asOn?: string } = {}) {
    return get<{ asOn: string; rows: GroupSummaryRow[] }>(
      `${ApiEndpoints.Pharmacy.FinalGroupSummary}${query(filters)}`,
    );
  },

  buildFinalAccounts(
    filters: { financialYear?: string; from?: string; to?: string } = {},
  ) {
    return get<FinalAccounts>(
      `${ApiEndpoints.Pharmacy.FinalAccounts}${query(filters)}`,
    );
  },

  buildRatios(
    filters: { financialYear?: string; from?: string; to?: string } = {},
  ) {
    return get<RatioAnalysis>(
      `${ApiEndpoints.Pharmacy.FinalRatios}${query(filters)}`,
    );
  },

  buildCashFlow(
    filters: { financialYear?: string; from?: string; to?: string } = {},
  ) {
    return get<CashFlow>(
      `${ApiEndpoints.Pharmacy.FinalCashFlow}${query(filters)}`,
    );
  },

  resolveFinancialYear(date?: string) {
    return get<{ date: string; financialYear: string }>(
      `${ApiEndpoints.Pharmacy.FinancialYear}${query({ date })}`,
    );
  },

  // Bank reconciliation
  importBankStatement(payload: {
    ledgerAccountId: string;
    rows: Array<{
      statementDate: string;
      description: string;
      referenceNo?: string;
      withdrawal?: number;
      deposit?: number;
      runningBalance?: number;
    }>;
  }) {
    return send<{
      importBatchId: string;
      submitted: number;
      imported: number;
      skippedAsDuplicate: number;
    }>(ApiEndpoints.Pharmacy.BankImport, "POST", payload);
  },

  listBankStatementLines(filters: {
    ledgerAccountId: string;
    from?: string;
    to?: string;
    matchStatus?: BankMatchStatus;
  }) {
    return get<BankStatementLine[]>(
      `${ApiEndpoints.Pharmacy.BankStatementLines}${query(filters)}`,
    );
  },

  buildBankReconciliation(filters: {
    ledgerAccountId: string;
    from: string;
    to: string;
  }) {
    return get<BankReconciliation>(
      `${ApiEndpoints.Pharmacy.BankReconciliation}${query(filters)}`,
    );
  },

  matchBankLine(payload: {
    statementLineId: string;
    voucherLineId: string;
    clearedDate?: string;
  }) {
    return send<{ matched: boolean; statementLineId: string }>(
      ApiEndpoints.Pharmacy.BankMatch,
      "POST",
      payload,
    );
  },

  unmatchBankLine(statementLineId: string) {
    return send<{ unmatched: boolean; statementLineId: string }>(
      ApiEndpoints.Pharmacy.BankUnmatch(statementLineId),
      "POST",
    );
  },

  ignoreBankLine(statementLineId: string, reason: string) {
    return send<{ ignored: boolean; statementLineId: string }>(
      ApiEndpoints.Pharmacy.BankIgnore(statementLineId),
      "POST",
      { reason },
    );
  },
};
