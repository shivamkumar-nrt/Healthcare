import type { GateName } from './analyticsGates';
import type {
  CashClosurePreview,
  ColdChainGap,
  PatientCreditReport,
  RefillWorklist,
  SupplierDueSchedule,
} from './api/analyticsApi';
import type {
  BatchRegister,
  BatchRegisterRow,
  MedicineSummary,
  ReorderReport,
  StockTransferRow,
} from './pharmacyApi';

/**
 * What `/alerts` counts and lists, kept free of React so the badge on a tab
 * and the list under it are provably the same set.
 *
 * Every count is `number | null`: null means "not read" (the role may not see
 * it, or the read failed), which is a different answer from zero and must
 * never be added into a total as if it were zero.
 *
 * No JSX, so `node --test` can load it.
 */

export const ALERT_TYPES = [
  'business',
  'low-stock',
  'expiry',
  'reorder',
  'refill',
  'outstanding',
  'transfer',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const DEFAULT_ALERT_TYPE: AlertType = 'business';

export const ALERT_LABELS: Record<AlertType, string> = {
  business: 'Business alerts',
  'low-stock': 'Low stock',
  expiry: 'Expiry',
  reorder: 'Reorder',
  refill: 'Refill',
  outstanding: 'Outstanding',
  transfer: 'Stock transfer',
};

/** Where each alert is dealt with. */
export const ALERT_LINKS = {
  'low-stock': '/inventory/low-stock',
  expiry: '/inventory/expiry',
  reorder: '/reorder',
  refill: '/reminders',
  customerDues: '/khata',
  supplierDues: '/purchase/invoices',
  transfer: '/transfers',
  coldChain: '/storage-locations',
  cash: '/accounts/cash-book',
} as const;

/** The reads each alert tab needs; the digest shows whatever the role can see. */
export const ALERT_GATES: Record<Exclude<AlertType, 'business'>, readonly GateName[]> = {
  'low-stock': ['stockStatus'],
  expiry: ['batchRegister'],
  reorder: ['reorder'],
  refill: ['refills'],
  outstanding: ['patientCredit', 'payablesDueSchedule'],
  transfer: ['inTransit'],
};

export function parseAlertType(value: string | null | undefined): AlertType {
  const key = value?.trim().toLowerCase();
  return (ALERT_TYPES as readonly string[]).includes(key ?? '')
    ? (key as AlertType)
    : DEFAULT_ALERT_TYPE;
}

const n = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

// ---------------------------------------------------------------------------
// Low stock
// ---------------------------------------------------------------------------

/** The item statuses the low-stock tab lists - out of stock first in urgency. */
export const LOW_STOCK_STATUSES = ['Out of Stock', 'Low Stock'] as const;

/** Items below reorder or at nothing, from the tenant-wide summary. */
export function lowStockCount(summary: MedicineSummary | null): number | null {
  if (!summary) return null;
  return n(summary.lowStock) + n(summary.outOfStock);
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/**
 * The register buckets that need action: already expired, or inside ninety
 * days. 180 days is a planning horizon, not an alert.
 */
export const EXPIRY_ALERT_BUCKETS = ['expired', 'within30', 'within60', 'within90'] as const;

const isExpiryAlert = (bucket: string) =>
  (EXPIRY_ALERT_BUCKETS as readonly string[]).includes(bucket);

/** Batches needing action, counted over every match the server saw. */
export function expiryAlertCount(register: BatchRegister | null): number | null {
  if (!register) return null;
  return register.summary
    .filter((row) => isExpiryAlert(row.bucket))
    .reduce((sum, row) => sum + n(row.batchCount), 0);
}

/**
 * Value at purchase price tied up in those batches. Null when there is no
 * register, and also when the register came without values (no costs:read) -
 * an unknown value is not a zero one.
 */
export function expiryAlertValue(register: BatchRegister | null): number | null {
  if (!register) return null;
  const rows = register.summary.filter((row) => isExpiryAlert(row.bucket));
  if (rows.some((row) => row.stockValue === undefined || row.stockValue === null)) return null;
  return rows.reduce((sum, row) => sum + n(row.stockValue), 0);
}

/** The rows the tab lists - the register's rows in an alert bucket. */
export function expiryAlertRows(register: BatchRegister | null): BatchRegisterRow[] {
  return (register?.rows ?? []).filter((row) => isExpiryAlert(row.bucket));
}

// ---------------------------------------------------------------------------
// Reorder
// ---------------------------------------------------------------------------

/**
 * Suggestions that are actually alerts. `watch` is "keep an eye on it" -
 * counting it would make the badge permanently non-zero and so ignored.
 */
export function reorderAlerts(report: ReorderReport | null) {
  return (report?.suggestions ?? []).filter(
    (row) => row.urgency === 'critical' || row.urgency === 'due',
  );
}

export function reorderAlertCount(report: ReorderReport | null): number | null {
  return report ? reorderAlerts(report).length : null;
}

// ---------------------------------------------------------------------------
// Refill
// ---------------------------------------------------------------------------

/**
 * Refills due: the worklist's `due` list as the server judged it (allowed,
 * and running out inside its remind window or already out), longest-out
 * first. Patients whose repeats are used up (`blocked`) need a review
 * appointment, not a refill - that is the reminders screen's business.
 */
export function refillsDueNow(worklist: RefillWorklist | null) {
  return [...(worklist?.due ?? [])].sort(
    (a, b) => (a.daysUntilRunOut ?? 0) - (b.daysUntilRunOut ?? 0),
  );
}

export function refillAlertCount(worklist: RefillWorklist | null): number | null {
  return worklist ? refillsDueNow(worklist).length : null;
}

// ---------------------------------------------------------------------------
// Outstanding
// ---------------------------------------------------------------------------

/** Customers with anything owed past 30 days - the ones worth a call. */
export function overdueCustomers(credit: PatientCreditReport | null) {
  return (credit?.rows ?? []).filter(
    (row) => n(row.buckets.days30) + n(row.buckets.days60) + n(row.buckets.days90Plus) > 0,
  );
}

/** Suppliers with a bill overdue or due within the next seven days. */
export function supplierDuesNow(schedule: SupplierDueSchedule | null) {
  return (schedule?.suppliers ?? [])
    .map((supplier) => ({
      ...supplier,
      bills: supplier.bills.filter(
        (bill) => bill.daysToDue !== null && bill.daysToDue <= 7,
      ),
    }))
    .filter((supplier) => supplier.bills.length > 0);
}

/**
 * Customers overdue plus supplier bills due now. `null` only when neither
 * side was read; one side alone still counts.
 */
export function outstandingAlertCount(
  credit: PatientCreditReport | null,
  schedule: SupplierDueSchedule | null,
): number | null {
  if (!credit && !schedule) return null;
  const customers = credit ? overdueCustomers(credit).length : 0;
  const bills = schedule
    ? supplierDuesNow(schedule).reduce((sum, supplier) => sum + supplier.bills.length, 0)
    : 0;
  return customers + bills;
}

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------

export const DEFAULT_TRANSFER_STALE_DAYS = 2;

/** Whole days since dispatch, or null when it was never stamped. */
export function daysInTransit(dispatchedAt: string | null, now: Date = new Date()): number | null {
  if (!dispatchedAt) return null;
  const sent = Date.parse(dispatchedAt);
  if (!Number.isFinite(sent)) return null;
  return Math.max(0, Math.floor((now.getTime() - sent) / 86_400_000));
}

/**
 * Transfers on the road longer than `staleDays`. One with no dispatch time is
 * included: it cannot be shown to be recent, and a carton nobody can date is
 * exactly the one to chase.
 */
export function staleTransfers(
  rows: readonly StockTransferRow[] | null,
  staleDays: number = DEFAULT_TRANSFER_STALE_DAYS,
  now: Date = new Date(),
): StockTransferRow[] {
  return (rows ?? []).filter((row) => {
    const days = daysInTransit(row.dispatchedAt, now);
    return days === null || days >= staleDays;
  });
}

// ---------------------------------------------------------------------------
// Cold chain and cash
// ---------------------------------------------------------------------------

export function coldChainGapCount(gaps: readonly ColdChainGap[] | null): number | null {
  return gaps ? gaps.length : null;
}

/**
 * Whether a day's drawer was left unclosed: cash moved and no closure was
 * recorded. A day with no cash at all needs no closure, so it is not flagged.
 */
export function cashLeftOpen(preview: CashClosurePreview | null): boolean | null {
  if (!preview) return null;
  if (preview.existing) return false;
  return n(preview.cashCollected) > 0 || n(preview.cashRefunded) > 0;
}

// ---------------------------------------------------------------------------
// Digest
// ---------------------------------------------------------------------------

export interface AlertCounts {
  'low-stock': number | null;
  expiry: number | null;
  reorder: number | null;
  refill: number | null;
  outstanding: number | null;
  transfer: number | null;
  coldChain: number | null;
  /** 1 when yesterday's drawer was left open, 0 when not, null when unread. */
  cashOpen: number | null;
}

/** Everything the role could read that needs action; null when nothing was read. */
export function digestTotal(counts: AlertCounts): number | null {
  const read = Object.values(counts).filter((value): value is number => value !== null);
  return read.length ? read.reduce((sum, value) => sum + value, 0) : null;
}

/** The badge text: a count, `99+` past that, or a dash when unread. */
export function badgeText(value: number | null): string {
  if (value === null) return '–';
  return value > 99 ? '99+' : String(value);
}
