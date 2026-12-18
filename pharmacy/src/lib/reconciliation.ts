/**
 * Screen rules for the two reconciliation registers: the Payments "Register"
 * tab and Purchase checking's "Three-way match" tab.
 *
 * The arithmetic is the server's (`pharmacy.sales-payments.ts`,
 * `pharmacy.purchase-matching.ts`); what is here is only what the screens add
 * on top — labels, the CSV, a search box, the operator list — kept free of
 * React so it is tested once.
 */

import { toCsv, type CsvColumn } from './analyticsReports';
import type {
  PaymentRow,
  PaymentsSummary,
  PurchaseChecking,
  PurchaseMatchRow,
  PurchaseMatchStatus,
} from './api/reconciliationApi';

// ---------------------------------------------------------------------------
// Payments register
// ---------------------------------------------------------------------------

/** What each entry type means at the counter. */
export const ENTRY_TYPE_LABEL: Record<string, string> = {
  Sale: 'At billing',
  Collection: 'Due collected',
  Refund: 'Refund',
  'Return refund': 'Return refund',
};

export function entryTypeLabel(row: Pick<PaymentRow, 'entryType' | 'saleKind'>): string {
  // An adjustment bill's tenders are money going back, whatever they are typed.
  if (row.saleKind === 'Adjustment') return 'Adjustment';
  return ENTRY_TYPE_LABEL[row.entryType] ?? row.entryType;
}

const PAYMENT_CSV_COLUMNS: readonly CsvColumn<PaymentRow>[] = [
  { label: 'Payment date', value: (row) => row.paymentDate },
  { label: 'Invoice', value: (row) => row.invoiceNumber },
  { label: 'Invoice date', value: (row) => row.invoiceDate },
  { label: 'Customer', value: (row) => row.customerName },
  { label: 'Type', value: (row) => entryTypeLabel(row) },
  { label: 'Method', value: (row) => row.method },
  { label: 'Reference', value: (row) => row.referenceNo },
  { label: 'Amount', value: (row) => row.amount },
  { label: 'Operator', value: (row) => row.operatorName },
  { label: 'Branch', value: (row) => row.branchName },
  { label: 'Counter', value: (row) => row.pharmacyName },
];

/** The register as shown: signed amounts, the same columns as the table. */
export function paymentsCsv(rows: readonly PaymentRow[]): string {
  return toCsv(PAYMENT_CSV_COLUMNS, rows);
}

export interface OperatorOption {
  id: string;
  name: string;
}

/**
 * The operator filter's choices: everyone seen in a summary so far, kept when
 * a filter narrows the summary to one person so the choice can be undone.
 * An operator the server could not identify has no id and cannot be picked.
 */
export function mergeOperatorOptions(
  current: readonly OperatorOption[],
  summary: Pick<PaymentsSummary, 'byOperator'> | null,
): OperatorOption[] {
  const byId = new Map(current.map((option) => [option.id, option]));
  for (const entry of summary?.byOperator ?? []) {
    if (entry.operatorId) byId.set(entry.operatorId, { id: entry.operatorId, name: entry.operatorName });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Three-way match
// ---------------------------------------------------------------------------

export type MatchTone = 'success' | 'warning' | 'danger' | 'info' | 'foreground';

export const MATCH_STATUS_META: Record<PurchaseMatchStatus, { label: string; tone: MatchTone; hint: string }> = {
  matched: { label: 'Matched', tone: 'success', hint: 'Order, receipts and bill agree' },
  partiallyReceived: { label: 'Partly received', tone: 'info', hint: 'Billed right; order still short' },
  unbilled: { label: 'Unbilled', tone: 'warning', hint: 'Received, no bill yet' },
  noInvoiceNo: { label: 'No invoice no.', tone: 'warning', hint: 'Receipt cannot be matched to a bill' },
  overBilled: { label: 'Over-billed', tone: 'danger', hint: 'Bill above what arrived' },
  underBilled: { label: 'Under-billed', tone: 'warning', hint: 'Bill below what arrived' },
  billWithoutReceipt: { label: 'Bill, no receipt', tone: 'danger', hint: 'Billed but nothing received' },
};

/** Tile order: problems first, the clean matches last. */
export const MATCH_STATUS_ORDER: readonly PurchaseMatchStatus[] = [
  'overBilled',
  'billWithoutReceipt',
  'underBilled',
  'unbilled',
  'noInvoiceNo',
  'partiallyReceived',
  'matched',
];

/** Matches that need someone to act: everything but a clean or partly-received match. */
export function matchIssueCount(report: Pick<PurchaseChecking, 'totals'> | null): number {
  if (!report) return 0;
  const { byStatus } = report.totals;
  return MATCH_STATUS_ORDER.filter((status) => status !== 'matched' && status !== 'partiallyReceived').reduce(
    (sum, status) => sum + (byStatus[status] ?? 0),
    0,
  );
}

/** Supplier, PO, GRN, bill code or the supplier's invoice number. */
export function searchMatches(rows: readonly PurchaseMatchRow[], term: string): PurchaseMatchRow[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) =>
    [row.supplierName, row.poCode, row.supplierBillNo, ...row.grnCodes, ...row.billCodes].some((value) =>
      (value ?? '').toLowerCase().includes(needle),
    ),
  );
}
