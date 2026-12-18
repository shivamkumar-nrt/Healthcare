import type { GateName } from './analyticsGates';
import type { LedgerVerification, SalesGrouping } from './api/analyticsApi';
import type { SortDirection } from './tableSort';

/**
 * The pure half of `/analytics`: which report a link opens, what each tab is
 * made of, and the arithmetic the tables share (sorting, CSV, bar lengths).
 *
 * No JSX, so `node --test` can load it.
 */

// ---------------------------------------------------------------------------
// Reports and the query parameter that picks one
// ---------------------------------------------------------------------------

export const ANALYTICS_REPORTS = [
  'dashboard',
  'sales',
  'purchase',
  'inventory',
  'profit',
  'customer',
  'supplier',
  'doctor',
  'payment',
  'compliance',
] as const;
export type AnalyticsReport = (typeof ANALYTICS_REPORTS)[number];

export const DEFAULT_ANALYTICS_REPORT: AnalyticsReport = 'dashboard';

export const ANALYTICS_REPORT_LABELS: Record<AnalyticsReport, string> = {
  dashboard: 'Dashboard',
  sales: 'Sales',
  purchase: 'Purchase',
  inventory: 'Inventory',
  profit: 'Profit',
  customer: 'Customer',
  supplier: 'Supplier',
  doctor: 'Doctor',
  payment: 'Payment',
  compliance: 'Pharmacy compliance',
};

/**
 * The report `?report=` names. A missing or unknown value opens the
 * dashboard rather than a blank page - a stale bookmark still lands somewhere.
 */
export function parseAnalyticsReport(value: string | null | undefined): AnalyticsReport {
  const key = value?.trim().toLowerCase();
  return (ANALYTICS_REPORTS as readonly string[]).includes(key ?? '')
    ? (key as AnalyticsReport)
    : DEFAULT_ANALYTICS_REPORT;
}

/** The reads each tab is built from. A tab shows when any one is allowed. */
export const REPORT_GATES: Record<AnalyticsReport, readonly GateName[]> = {
  dashboard: ['opsKpi'],
  sales: ['sales'],
  purchase: ['grnRegister', 'purchaseRegister'],
  inventory: ['stockValuation', 'closingStock', 'inventoryAgeing'],
  profit: ['margin'],
  customer: ['sales', 'patientCredit'],
  supplier: ['supplierRecovery', 'payablesAgeing'],
  doctor: ['rxConversion', 'sales'],
  payment: ['sales', 'dayEnd'],
  compliance: ['unclaimedWriteOffs', 'outstandingRefunds', 'ledgerVerify', 'h1Register'],
};

/**
 * The report to show: the one asked for if the caller may see it, else the
 * first one they may. `null` when they may see none.
 */
export function resolveReport(
  requested: AnalyticsReport,
  allowed: (report: AnalyticsReport) => boolean,
): AnalyticsReport | null {
  if (allowed(requested)) return requested;
  return ANALYTICS_REPORTS.find(allowed) ?? null;
}

// ---------------------------------------------------------------------------
// Sales groupings
// ---------------------------------------------------------------------------

export const SALES_GROUPING_LABELS: Record<SalesGrouping, string> = {
  item: 'Item',
  category: 'Category',
  operator: 'Operator',
  tender: 'Tender',
  doctor: 'Doctor',
  patient: 'Patient',
  day: 'Day',
  month: 'Month',
  branch: 'Branch',
  department: 'Department',
  manufacturer: 'Company',
};

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

export type SortValue = string | number | boolean | null | undefined;

/**
 * Rows ordered by one column. Numbers compare as numbers and text by locale;
 * an empty cell sorts last in either direction, because "no value" is never
 * the answer somebody sorting a column is looking for. Stable, so rows that
 * tie keep the server's order - which is usually meaningful (largest first).
 */
export function sortRows<T>(
  rows: readonly T[],
  value: (row: T) => SortValue,
  direction: SortDirection,
): T[] {
  const sign = direction === 'ASC' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, key: value(row) }))
    .sort((a, b) => {
      const aEmpty = a.key === null || a.key === undefined || a.key === '';
      const bEmpty = b.key === null || b.key === undefined || b.key === '';
      if (aEmpty || bEmpty) {
        if (aEmpty && bEmpty) return a.index - b.index;
        return aEmpty ? 1 : -1;
      }
      let order: number;
      if (typeof a.key === 'number' && typeof b.key === 'number') {
        order = a.key - b.key;
      } else if (typeof a.key === 'boolean' && typeof b.key === 'boolean') {
        order = Number(a.key) - Number(b.key);
      } else {
        order = String(a.key).localeCompare(String(b.key), 'en-IN', { numeric: true });
      }
      return order === 0 ? a.index - b.index : order * sign;
    })
    .map((entry) => entry.row);
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * One CSV cell.
 *
 * Quoted when it holds a comma, quote or line break. Text that starts with
 * `= + - @` or a tab gets a leading apostrophe so a spreadsheet shows it
 * rather than running it as a formula - a customer named "=HYPERLINK(…)" is
 * otherwise a live link in whoever opens the export. Numbers are left alone:
 * a negative margin is a number, not a formula.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface CsvColumn<T> {
  label: string;
  value: (row: T) => unknown;
}

/** A whole CSV, header first, CRLF line ends as Excel expects. */
export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[]): string {
  const lines = [columns.map((column) => csvCell(column.label)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => csvCell(column.value(row))).join(','));
  }
  return lines.join('\r\n');
}

/** `sales-by-item-2026-09-01-to-2026-09-24.csv` */
export function csvFileName(name: string, from?: string, to?: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const period = from && to ? `-${from}-to-${to}` : to ? `-${to}` : '';
  return `${slug || 'report'}${period}.csv`;
}

// ---------------------------------------------------------------------------
// Bars
// ---------------------------------------------------------------------------

/**
 * A bar's length as a percentage of the longest. Negative and non-numeric
 * values draw nothing; a value that is not zero never rounds down to an
 * invisible sliver.
 */
export function barPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) return 0;
  return Math.max(2, Math.min(100, (value / max) * 100));
}

// ---------------------------------------------------------------------------
// Rollups
// ---------------------------------------------------------------------------

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Closing stock per item. The report answers per batch, without the batch
 * number, so one item arrives as several anonymous lines; the overview wants
 * one line per item. Largest value first, then largest quantity.
 *
 * `stockValue` is absent for a caller without costs:read, and then stays
 * absent on the rollup - an item's value is unknown, not zero, and the order
 * falls back to quantity.
 */
export function rollupClosingStock(
  rows: ReadonlyArray<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    stockQty: number;
    stockValue?: number;
  }>,
): Array<{
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: string | null;
  batchLines: number;
  stockQty: number;
  stockValue?: number;
}> {
  const byItem = new Map<string, ReturnType<typeof rollupClosingStock>[number]>();
  for (const row of rows) {
    const entry = byItem.get(row.medicineId) ?? {
      medicineId: row.medicineId,
      medicineName: row.medicineName,
      medicineCode: row.medicineCode,
      category: row.category,
      batchLines: 0,
      stockQty: 0,
      stockValue: 0,
    };
    const known = entry.batchLines === 0 || entry.stockValue !== undefined;
    entry.batchLines += 1;
    entry.stockQty += Number(row.stockQty) || 0;
    entry.stockValue =
      known && row.stockValue !== undefined && row.stockValue !== null
        ? round2((entry.stockValue ?? 0) + (Number(row.stockValue) || 0))
        : undefined;
    byItem.set(row.medicineId, entry);
  }
  return [...byItem.values()]
    .filter((row) => row.stockQty !== 0)
    .sort((a, b) => (b.stockValue ?? 0) - (a.stockValue ?? 0) || b.stockQty - a.stockQty);
}

/**
 * Margin per category, from the per-item margin rows. Percent is margin over
 * revenue (taxable value), the report's own basis, and zero - never NaN - for
 * a category that sold nothing.
 */
export function marginByCategory(
  rows: ReadonlyArray<{ category: string | null; revenue: number; cost: number; marginAmount: number }>,
): Array<{ category: string; revenue: number; cost: number; marginAmount: number; marginPercent: number }> {
  const byCategory = new Map<string, { revenue: number; cost: number; marginAmount: number }>();
  for (const row of rows) {
    const key = row.category?.trim() || 'Uncategorised';
    const entry = byCategory.get(key) ?? { revenue: 0, cost: 0, marginAmount: 0 };
    entry.revenue = round2(entry.revenue + (Number(row.revenue) || 0));
    entry.cost = round2(entry.cost + (Number(row.cost) || 0));
    entry.marginAmount = round2(entry.marginAmount + (Number(row.marginAmount) || 0));
    byCategory.set(key, entry);
  }
  return [...byCategory.entries()]
    .map(([category, entry]) => ({
      category,
      ...entry,
      marginPercent: entry.revenue > 0 ? round2((entry.marginAmount / entry.revenue) * 100) : 0,
    }))
    .sort((a, b) => b.marginAmount - a.marginAmount || a.category.localeCompare(b.category));
}

// ---------------------------------------------------------------------------
// Ledger seals
// ---------------------------------------------------------------------------

export type SealTone = 'success' | 'danger' | 'muted';

/**
 * One line for a ledger's verification. "Intact" with no seals is true and
 * meaningless, so it is reported as unsealed rather than green.
 */
export function describeSealCheck(result: LedgerVerification | null): {
  tone: SealTone;
  label: string;
} {
  if (!result) return { tone: 'muted', label: 'Not checked' };
  if (result.sealCount === 0) return { tone: 'muted', label: 'Nothing sealed yet' };
  if (result.intact) {
    return { tone: 'success', label: `${result.sealCount} sealed period(s) intact` };
  }
  const broken = result.checks.filter((check) => check.verdict !== 'intact').length;
  return {
    tone: 'danger',
    label: `${broken} of ${result.sealCount} period(s) fail${
      result.firstBreakAt ? ` - first from ${result.firstBreakAt}` : ''
    }`,
  };
}
