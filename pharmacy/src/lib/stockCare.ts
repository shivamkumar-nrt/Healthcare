/**
 * The rules behind the expiry, low-stock, dead-stock, customer-history,
 * patient-medicine and substitute screens, kept free of React so each is
 * tested once.
 *
 * No JSX and no runtime imports from the API layer, so `node --test` can load
 * it.
 */

import { showPackQty, showQty, type QtyUnits } from './format';
import { nameWithStrength } from './productName';
import type {
  BatchRegister,
  CustomerProfile,
  Medicine,
  PharmacyReorderLine,
  ReorderSuggestion,
} from './pharmacyApi';
import type {
  MovementClass,
  MovementItem,
  MovementReport,
  PickingSheetRow,
  SaleWithLines,
  SubstitutionRule,
  WriteOffReason,
} from './api/stockCareApi';

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

export type Tone = 'danger' | 'warning' | 'info' | 'success' | 'muted';

/** Badge colours per tone, theme tokens only. */
export const TONE_BADGE: Readonly<Record<Tone, string>> = {
  danger: 'bg-danger/20 text-danger-emphasis border-danger/40',
  warning: 'bg-warning/20 text-warning-emphasis border-warning/40',
  info: 'bg-info/15 text-info-emphasis border-info/40',
  success: 'bg-success/20 text-success-emphasis border-success/40',
  muted: 'bg-muted text-muted-foreground border-border',
};

const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` of a date-ish value, read as the calendar day it names. */
function isoDay(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text) && text.length <= 10) return text.slice(0, 10);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return null;
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`, both calendar days. Null when either is missing. */
export function daysBetween(from: unknown, to: unknown): number | null {
  const a = isoDay(from);
  const b = isoDay(to);
  if (!a || !b) return null;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/**
 * The register's buckets, in the order a loss review reads them. The keys are
 * the API's (`PHARMACY_EXPIRY_BUCKETS`); each batch sits in exactly one.
 */
export const EXPIRY_BUCKETS = [
  { key: 'expired', label: 'Expired', hint: 'Past the printed date', tone: 'danger' },
  { key: 'within30', label: '≤ 30 days', hint: 'Sell first or return now', tone: 'danger' },
  { key: 'within60', label: '31–60 days', hint: 'Push at the counter', tone: 'warning' },
  { key: 'within90', label: '61–90 days', hint: 'Supplier return window', tone: 'warning' },
  { key: 'within180', label: '91–180 days', hint: 'Watch list', tone: 'info' },
  { key: 'healthy', label: 'Over 180 days', hint: 'No action', tone: 'success' },
] as const satisfies ReadonlyArray<{ key: string; label: string; hint: string; tone: Tone }>;

export type ExpiryBucketKey = (typeof EXPIRY_BUCKETS)[number]['key'];

export function isExpiryBucket(value: unknown): value is ExpiryBucketKey {
  return EXPIRY_BUCKETS.some((bucket) => bucket.key === value);
}

export function expiryBucketLabel(key: string): string {
  return EXPIRY_BUCKETS.find((bucket) => bucket.key === key)?.label ?? key;
}

export function expiryBucketTone(key: string): Tone {
  return EXPIRY_BUCKETS.find((bucket) => bucket.key === key)?.tone ?? 'muted';
}

export interface BucketCard {
  key: ExpiryBucketKey;
  label: string;
  hint: string;
  tone: Tone;
  batchCount: number;
  stockQty: number;
  /** Undefined when the API sent no values (no costs:read) - unknown, not zero. */
  stockValue: number | undefined;
}

/**
 * Whether a summary carries values at all. The API drops `stockValue` from
 * every entry for a caller without costs:read; one entry without it means the
 * zero-fill for a missing bucket would be a guess too.
 */
function summaryHasValues(summary: ReadonlyArray<{ stockValue?: number }> | null | undefined): boolean {
  return (summary ?? []).every((entry) => entry.stockValue !== undefined && entry.stockValue !== null);
}

/** Sum of values, or undefined as soon as one is unknown. */
function sumKnown(values: ReadonlyArray<number | undefined>): number | undefined {
  let total = 0;
  for (const value of values) {
    if (value === undefined) return undefined;
    total += value;
  }
  return Math.round(total * 100) / 100;
}

/** One card per bucket in review order, zero-filled when the API left one out. */
export function bucketCards(summary: BatchRegister['summary'] | null | undefined): BucketCard[] {
  const byKey = new Map((summary ?? []).map((entry) => [entry.bucket, entry]));
  const valued = summaryHasValues(summary);
  return EXPIRY_BUCKETS.map((bucket) => {
    const entry = byKey.get(bucket.key);
    return {
      key: bucket.key,
      label: bucket.label,
      hint: bucket.hint,
      tone: bucket.tone,
      batchCount: num(entry?.batchCount),
      stockQty: num(entry?.stockQty),
      stockValue: valued ? num(entry?.stockValue) : undefined,
    };
  });
}

/**
 * Everything that is not healthy: expired plus every window up to 180 days.
 * `stockValue` is undefined when any bucket's value is unknown.
 */
export function atRiskTotals(cards: readonly BucketCard[]): {
  batchCount: number;
  stockQty: number;
  stockValue: number | undefined;
} {
  const atRisk = cards.filter((card) => card.key !== 'healthy');
  return {
    batchCount: atRisk.reduce((sum, card) => sum + card.batchCount, 0),
    stockQty: atRisk.reduce((sum, card) => sum + card.stockQty, 0),
    stockValue: sumKnown(atRisk.map((card) => card.stockValue)),
  };
}

/** The reason a write-off form opens on: an expired batch is written off as expired. */
export function defaultWriteOffReason(row: { bucket?: string; daysToExpiry?: number }): WriteOffReason {
  return row.bucket === 'expired' || num(row.daysToExpiry) <= 0 ? 'Expired' : 'Damaged';
}

/**
 * Who decided a write-off, when and why; null while it is pending.
 *
 * A rejection moves no stock so it has no `approvedAt`; the last change to the
 * record is when it was refused.
 */
export function writeOffDecision(row: {
  status: string;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  updatedAt?: string;
}): { by: string | null; at: string | null; reason: string | null } | null {
  const rejected = row.status === 'Rejected';
  if (!rejected && !row.approvedAt) return null;
  return {
    by: row.approvedByName,
    at: row.approvedAt ?? (rejected ? (row.updatedAt ?? null) : null),
    reason: row.rejectionReason,
  };
}

/** Why a write-off request cannot be sent yet, or null when it can. */
export function writeOffProblem(input: {
  quantity: number;
  available: number;
  reason: string;
  notes: string;
}): string | null {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    return 'Write off at least one whole unit.';
  }
  if (input.quantity > input.available) {
    return `Only ${input.available} on hand in this batch.`;
  }
  if (!input.reason) return 'Pick a reason.';
  if (input.reason === 'Other' && !input.notes.trim()) {
    return 'Say what "Other" means in the notes — it is what the approver reads.';
  }
  return null;
}

export interface PickingGroup {
  /** The shelf code, or null for items with no shelf. */
  location: string | null;
  name: string | null;
  isRefrigerated: boolean;
  rows: PickingSheetRow[];
}

/**
 * The sheet's rows cut into one group per shelf, in the walking order the API
 * sorted them into. Items with no shelf form one last group rather than being
 * dropped: they still need finding.
 */
export function groupPickingRows(rows: readonly PickingSheetRow[]): PickingGroup[] {
  const groups: PickingGroup[] = [];
  const byLocation = new Map<string, PickingGroup>();
  let unplaced: PickingGroup | null = null;

  for (const row of rows) {
    const location = row.storageFullCode?.trim() || null;
    if (!location) {
      unplaced ??= { location: null, name: null, isRefrigerated: false, rows: [] };
      unplaced.rows.push(row);
      continue;
    }
    let group = byLocation.get(location);
    if (!group) {
      group = { location, name: row.storageName, isRefrigerated: row.isRefrigerated, rows: [] };
      byLocation.set(location, group);
      groups.push(group);
    }
    group.rows.push(row);
  }

  return unplaced ? [...groups, unplaced] : groups;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/**
 * A self-contained printable page for the picking sheet: black on white, one
 * table per shelf, a tick box per line. Printed from its own window so the
 * app's sidebar and theme never reach the paper.
 */
export function pickingSheetHtml(input: {
  title: string;
  scopeLabel: string;
  withinDays: number;
  generatedAt: string;
  groups: readonly PickingGroup[];
  formatExpiry: (value: string) => string;
}): string {
  const lineCount = input.groups.reduce((sum, group) => sum + group.rows.length, 0);
  const sections = input.groups
    .map((group) => {
      const heading = group.location
        ? `${escapeHtml(group.location)}${group.name ? ` — ${escapeHtml(group.name)}` : ''}${group.isRefrigerated ? ' (cold)' : ''}`
        : 'No shelf set — find these by hand';
      const lines = group.rows
        .map(
          (row) => `<tr>
  <td class="tick"></td>
  <td>${escapeHtml(row.medicineName)}<div class="sub">${escapeHtml(row.medicineCode)}${row.strength ? ` · ${escapeHtml(row.strength)}` : ''}</div></td>
  <td>${escapeHtml(row.batchNo)}</td>
  <td>${escapeHtml(input.formatExpiry(row.expiryDate))}</td>
  <td class="num">${escapeHtml(row.daysToExpiry)}</td>
  <td class="num">${escapeHtml(
    showQty(row.stockQty, {
      unitsPerPack: row.unitsPerPurchaseUnit,
      packLabel: row.purchaseUnitLabel,
      unitLabel: row.salesUnitLabel,
    }),
  )}</td>
  <td class="num"></td>
</tr>`,
        )
        .join('\n');
      return `<h2>${heading}</h2>
<table>
<thead><tr><th class="tick">✓</th><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="num">Days</th><th class="num">On hand</th><th class="num">Picked</th></tr></thead>
<tbody>
${lines}
</tbody>
</table>`;
    })
    .join('\n');

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(input.title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font: 12px/1.4 system-ui, sans-serif; color: #000; background: #fff; margin: 16px; }
  h1 { font-size: 16px; margin: 0 0 2px; }
  .meta { color: #333; margin-bottom: 12px; }
  h2 { font-size: 13px; margin: 14px 0 4px; border-bottom: 1px solid #000; padding-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #eee; }
  .num { text-align: right; white-space: nowrap; }
  .tick { width: 22px; text-align: center; }
  .sub { color: #555; font-size: 10px; }
  .sign { margin-top: 24px; display: flex; gap: 48px; }
</style></head>
<body>
<h1>${escapeHtml(input.title)}</h1>
<div class="meta">${escapeHtml(input.scopeLabel)} · expiring within ${escapeHtml(input.withinDays)} days · ${escapeHtml(lineCount)} lines · printed ${escapeHtml(input.generatedAt)}</div>
${sections || '<p>Nothing expiring in this window.</p>'}
<div class="sign"><div>Picked by: ____________________</div><div>Checked by: ____________________</div></div>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Low stock
// ---------------------------------------------------------------------------

/** The two item statuses a low-stock list is made of, in the API's words. */
export const LOW_STOCK_STATUSES = ['Out of Stock', 'Low Stock'] as const;
export type LowStockView = 'all' | 'Out of Stock' | 'Low Stock';

/** `filter.status` in nestjs-paginate's form for one view of the list. */
export function lowStockStatusFilter(view: LowStockView): Record<string, string> {
  return {
    'filter.status': view === 'all' ? `$in:${LOW_STOCK_STATUSES.join(',')}` : `$eq:${view}`,
  };
}

export interface LowStockLine {
  medicine: Medicine;
  onHand: number;
  /** The level the item is judged against: its reorder level, else its minimum. */
  level: number;
  /** Units needed to get back up to `level`. */
  shortBy: number;
  /** The reorder engine's quantity, when the caller may read suggestions. */
  suggestedQty: number | null;
}

/**
 * One low-stock row. `onHand` is the counter's stock when a counter is in view,
 * else the item's total, so the shortfall is about the shelf being looked at.
 */
export function lowStockLine(
  medicine: Medicine,
  options: { atCounter: boolean; suggestion?: Pick<ReorderSuggestion, 'suggestedQty'> | null },
): LowStockLine {
  const onHand = Math.max(0, num(options.atCounter ? medicine.stockQty : (medicine.totalStockQty ?? medicine.stockQty)));
  const reorderLevel = num(medicine.reorderLevel);
  const level = reorderLevel > 0 ? reorderLevel : num(medicine.minStockLevel);
  return {
    medicine,
    onHand,
    level,
    shortBy: Math.max(0, level - onHand),
    suggestedQty: options.suggestion ? num(options.suggestion.suggestedQty) : null,
  };
}

// ---------------------------------------------------------------------------
// Dead / slow stock
// ---------------------------------------------------------------------------

export const MOVEMENT_LABELS: Readonly<Record<MovementClass, { label: string; hint: string; tone: Tone }>> = {
  fast: { label: 'Fast', hint: '≤ 30 days of cover', tone: 'success' },
  medium: { label: 'Medium', hint: '31–90 days of cover', tone: 'info' },
  slow: { label: 'Slow', hint: 'Over 90 days of cover', tone: 'warning' },
  'non-moving': { label: 'Non-moving', hint: 'No sale in 90 days or in the window', tone: 'danger' },
  'never-sold': { label: 'Never sold', hint: 'Bought in, never gone out', tone: 'danger' },
};

export const MOVEMENT_ORDER: readonly MovementClass[] = ['non-moving', 'never-sold', 'slow', 'medium', 'fast'];

export interface MovementCard {
  movement: MovementClass;
  label: string;
  hint: string;
  tone: Tone;
  count: number;
  /** Undefined when the API sent no values (no costs:read). */
  stockValue: number | undefined;
}

export function movementCards(summary: MovementReport['summary'] | null | undefined): MovementCard[] {
  const byClass = new Map((summary ?? []).map((entry) => [entry.movement, entry]));
  const valued = summaryHasValues(summary);
  return MOVEMENT_ORDER.map((movement) => ({
    movement,
    ...MOVEMENT_LABELS[movement],
    count: num(byClass.get(movement)?.count),
    stockValue: valued ? num(byClass.get(movement)?.stockValue) : undefined,
  }));
}

export type MovementView = 'dead' | MovementClass | 'all';

/**
 * The rows for one view. `dead` is non-moving plus never-sold. Items with
 * nothing on hand are dropped unless asked for: a never-stocked catalogue
 * entry is not capital tied up, and it swamped the list.
 */
export function movementRows(
  items: readonly MovementItem[],
  view: MovementView,
  options: { includeEmpty?: boolean } = {},
): MovementItem[] {
  return items.filter((item) => {
    if (!options.includeEmpty && num(item.onHandQty) <= 0) return false;
    if (view === 'all') return true;
    if (view === 'dead') return item.movement === 'non-moving' || item.movement === 'never-sold';
    return item.movement === view;
  });
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/** Nulls last in either direction; text compared case-insensitively. */
export function compareValues(a: unknown, b: unknown, direction: 'ASC' | 'DESC'): number {
  const aMissing = a === null || a === undefined || a === '';
  const bMissing = b === null || b === undefined || b === '';
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
  const sign = direction === 'ASC' ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return (a - b) * sign;
  return String(a).localeCompare(String(b), 'en-IN', { sensitivity: 'base', numeric: true }) * sign;
}

export function sortRows<T>(rows: readonly T[], key: (row: T) => unknown, direction: 'ASC' | 'DESC'): T[] {
  return [...rows].sort((left, right) => compareValues(key(left), key(right), direction));
}

// ---------------------------------------------------------------------------
// Customer history
// ---------------------------------------------------------------------------

export type TimelineKind = 'Purchase' | 'Return' | 'Payment' | 'Refill' | 'Delivery';

export interface TimelineEvent {
  key: string;
  date: string | null;
  kind: TimelineKind;
  title: string;
  detail: string;
  amount: number | null;
  tone: Tone;
}

const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value));

/**
 * Everything on a customer's profile as one dated list, newest first. Undated
 * entries go last rather than being guessed a date.
 */
export function customerTimeline(profile: Pick<CustomerProfile, 'bills' | 'returns' | 'payments' | 'refills' | 'deliveries'>): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  profile.bills.forEach((bill, index) => {
    const due = num(bill.dueAmount);
    events.push({
      key: `bill-${text(bill.saleId) || index}`,
      date: isoDay(bill.invoiceDate),
      kind: 'Purchase',
      title: text(bill.invoiceNumber) || text(bill.code) || 'Bill',
      detail: `${num(bill.itemCount)} line${num(bill.itemCount) === 1 ? '' : 's'} · ${text(bill.paymentStatus) || '—'}`,
      amount: num(bill.totalAmount),
      tone: due > 0 ? 'warning' : 'success',
    });
  });

  profile.returns.forEach((note, index) => {
    events.push({
      key: `return-${text(note.id) || index}`,
      date: isoDay(note.noteDate),
      kind: 'Return',
      title: text(note.noteNumber) || 'Credit note',
      detail: text(note.reason) || 'Sales return',
      amount: num(note.totalAmount),
      tone: 'info',
    });
  });

  profile.payments.forEach((tender, index) => {
    events.push({
      key: `payment-${text(tender.id) || index}`,
      date: isoDay(tender.collectedOn ?? tender.createdAt),
      kind: 'Payment',
      title: text(tender.method) || 'Payment',
      detail: text(tender.entryType) || 'Sale',
      amount: num(tender.amount),
      tone: 'success',
    });
  });

  profile.refills.forEach((refill, index) => {
    events.push({
      key: `refill-${text(refill.id) || index}`,
      date: isoDay(refill.runOutDate),
      kind: 'Refill',
      title: text(refill.medicineName) || 'Refill',
      detail: text(refill.status),
      amount: null,
      tone: refill.status === 'Lapsed' ? 'danger' : refill.status === 'Confirmed' ? 'success' : 'warning',
    });
  });

  profile.deliveries.forEach((delivery, index) => {
    events.push({
      key: `delivery-${text(delivery.id) || index}`,
      date: isoDay(delivery.scheduledFor),
      kind: 'Delivery',
      title: text(delivery.code) || 'Delivery',
      detail: [text(delivery.status), text(delivery.courier)].filter(Boolean).join(' · '),
      amount: null,
      tone: 'muted',
    });
  });

  return events.sort((a, b) => compareValues(a.date, b.date, 'DESC'));
}

// ---------------------------------------------------------------------------
// Patient medicine history
// ---------------------------------------------------------------------------

export interface MedicineHistoryRow {
  medicineId: string;
  medicineName: string;
  totalQty: number;
  /** What `totalQty` counts — the medicine's loose sales unit ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  timesBought: number;
  lastBoughtOn: string | null;
  daysSinceLast: number | null;
  /** The run-out date of the refill on file for this medicine, if any. */
  runOutOn: string | null;
  refillStatus: string | null;
  hint: { label: string; tone: Tone };
}

const nameKey = (value: unknown) => text(value).trim().toLowerCase();

/**
 * The profile's per-medicine roll-up, with the one hint the counter wants:
 * when it is next due. A refill on file with a run-out date says it outright;
 * without one, only how long since it was last bought is stated — a date
 * guessed from nothing would read as a reminder the doctor set.
 */
export function medicineHistory(
  profile: Pick<CustomerProfile, 'medicines' | 'refills'>,
  today: string,
): MedicineHistoryRow[] {
  // Refills arrive newest first; the first seen per medicine is the current one.
  const refillByName = new Map<string, { runOutDate: string | null; status: string | null }>();
  for (const refill of profile.refills) {
    const key = nameKey(refill.medicineName);
    if (!key || refillByName.has(key)) continue;
    refillByName.set(key, { runOutDate: isoDay(refill.runOutDate), status: text(refill.status) || null });
  }

  return profile.medicines.map((line) => {
    const lastBoughtOn = isoDay(line.lastBoughtOn);
    const daysSinceLast = daysBetween(lastBoughtOn, today);
    const refill = refillByName.get(nameKey(line.medicineName)) ?? null;
    const runOutOn = refill?.runOutDate ?? null;
    const daysToRunOut = daysBetween(today, runOutOn);

    let hint: MedicineHistoryRow['hint'];
    if (runOutOn && daysToRunOut !== null && refill?.status !== 'Confirmed') {
      hint =
        daysToRunOut < 0
          ? { label: `Overdue ${Math.abs(daysToRunOut)}d`, tone: 'danger' }
          : daysToRunOut <= 7
            ? { label: daysToRunOut === 0 ? 'Due today' : `Due in ${daysToRunOut}d`, tone: 'warning' }
            : { label: `Due in ${daysToRunOut}d`, tone: 'info' };
    } else if (refill?.status === 'Confirmed') {
      hint = { label: 'Refill confirmed', tone: 'success' };
    } else if (daysSinceLast !== null) {
      hint = { label: daysSinceLast === 0 ? 'Bought today' : `Last ${daysSinceLast}d ago`, tone: 'muted' };
    } else {
      hint = { label: '—', tone: 'muted' };
    }

    return {
      medicineId: text(line.medicineId),
      medicineName: text(line.medicineName),
      totalQty: num(line.totalQty),
      salesUnitLabel: text(line.salesUnitLabel) || null,
      purchaseUnitLabel: text(line.purchaseUnitLabel) || null,
      unitsPerPurchaseUnit: num(line.unitsPerPurchaseUnit) || 1,
      timesBought: num(line.timesBought),
      lastBoughtOn,
      daysSinceLast,
      runOutOn,
      refillStatus: refill?.status ?? null,
      hint,
    };
  });
}

export interface DispenseLine {
  key: string;
  saleId: string;
  invoice: string;
  date: string | null;
  medicineId: string;
  medicineName: string;
  batchNo: string | null;
  expiryDate: string | null;
  qty: number;
  returnedQty: number;
  totalAmount: number;
}

/** Every line of the bills fetched, newest bill first. */
export function dispenseLines(sales: readonly SaleWithLines[]): DispenseLine[] {
  const lines: DispenseLine[] = [];
  for (const sale of sales) {
    const date = isoDay(sale.invoiceDate ?? sale.createdAt);
    const invoice = sale.invoiceNumber || sale.code;
    for (const item of sale.items ?? []) {
      lines.push({
        key: `${sale.id}-${item.id}`,
        saleId: sale.id,
        invoice,
        date,
        medicineId: item.medicineId,
        medicineName: item.medicineName,
        batchNo: item.batchNo ?? null,
        expiryDate: item.expiryDate ?? null,
        qty: num(item.qty),
        returnedQty: num(item.returnedQty),
        totalAmount: num(item.totalAmount),
      });
    }
  }
  return lines.sort((a, b) => compareValues(a.date, b.date, 'DESC'));
}

/**
 * Runs `task` over `items` with at most `limit` in flight, keeping input order.
 * A failed item comes back as null rather than failing the rest: one bill that
 * cannot be read should cost its own lines, not the whole history.
 */
export async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<Array<R | null>> {
  const results: Array<R | null> = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await task(items[index]);
      } catch {
        results[index] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/**
 * A CSV body (no BOM), CRLF-separated, every cell quoted. A cell that a
 * spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab, CR) is prefixed
 * with an apostrophe — a medicine name is typed by staff, and a CSV is opened
 * in Excel.
 */
export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  const cell = (value: unknown) => {
    let body = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(body) && !/^-?\d+(\.\d+)?$/.test(body)) body = `'${body}`;
    return `"${body.replace(/"/g, '""')}"`;
  };
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}

/** A file name from free text: `Asha K` → `asha-k`. */
export function fileSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'patient'
  );
}

// ---------------------------------------------------------------------------
// Substitutes
// ---------------------------------------------------------------------------

export function medicineLabel(medicine: { name: string; strength?: string | null } | null | undefined): string {
  if (!medicine) return '—';
  return nameWithStrength(medicine.name, medicine.strength);
}

/** Rules matching a search across both medicines, the approver and the note. */
export function filterRules(rules: readonly SubstitutionRule[], term: string): SubstitutionRule[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [...rules];
  return rules.filter((rule) =>
    [
      rule.prescribedMedicine?.name,
      rule.prescribedMedicine?.code,
      rule.substituteMedicine?.name,
      rule.substituteMedicine?.code,
      rule.approvedByName,
      rule.notes,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle)),
  );
}

/** Why a new rule cannot be saved yet, or null. */
export function substitutionProblem(input: {
  prescribedMedicineId: string | null;
  substituteMedicineId: string | null;
}): string | null {
  if (!input.prescribedMedicineId) return 'Pick the prescribed medicine.';
  if (!input.substituteMedicineId) return 'Pick the substitute.';
  if (input.prescribedMedicineId === input.substituteMedicineId) {
    return 'A medicine cannot be a substitute for itself.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Reorder suggestions
// ---------------------------------------------------------------------------

/** The On order column: packs still to arrive, from the report's `onOrder` map. */
export function onOrderLabel(
  onOrder: Record<string, number> | undefined,
  row: Pick<ReorderSuggestion, 'medicineId' | 'purchaseUnitLabel'> &
    Partial<Pick<ReorderSuggestion, 'unitsPerPurchaseUnit' | 'salesUnitLabel'>>,
): string {
  const packs = num(onOrder?.[row.medicineId]);
  return packs > 0 ? showPackQty(packs, reorderUnits(row)) : '—';
}

/**
 * Which pharmacies put an item on the list. The row's on-hand is the clinic
 * total, which can look fine beside a shelf that is nearly empty.
 */
export function lowPharmacyNote(
  row: Pick<ReorderSuggestion, 'salesUnitLabel'> &
    Partial<Pick<ReorderSuggestion, 'unitsPerPurchaseUnit' | 'purchaseUnitLabel'>> & {
    pharmacies?: Array<Pick<PharmacyReorderLine, 'pharmacyName' | 'onHandQty' | 'triggerLevel'>>;
  },
): string | null {
  if (!row.pharmacies?.length) return null;
  const units = reorderUnits(row);
  const parts = row.pharmacies.map(
    (line) => `${line.pharmacyName} (${showQty(line.onHandQty, units)} of ${showQty(line.triggerLevel, units)})`,
  );
  return `Low at ${parts.join(', ')}`;
}

function reorderUnits(
  row: Partial<Pick<ReorderSuggestion, 'unitsPerPurchaseUnit' | 'purchaseUnitLabel' | 'salesUnitLabel'>>,
): QtyUnits {
  return { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel };
}
