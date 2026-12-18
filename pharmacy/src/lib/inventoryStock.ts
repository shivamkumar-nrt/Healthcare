/**
 * Inventory stock views: the shapes the stock dashboard, ledger, adjustment
 * and valuation screens read, and the small decisions about them worth a test.
 *
 * No React and no fetching here, so `node --test` can load it. The endpoints
 * are in `lib/api/inventoryStockApi.ts`.
 */

import { movementDelta, type StockMovement } from './batchTracking';
import type { QueryValue } from './http';

type Query = Record<string, QueryValue>;

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// ---------------------------------------------------------------------------
// Movement types (mirrors backend/src/entities/pharmacy.constants.ts)
// ---------------------------------------------------------------------------

export const STOCK_MOVEMENT_TYPES = [
  'Stock In',
  'Stock Out',
  'Adjustment',
  'Dispensed',
  'Returned',
  'Expired Removal',
  'Write Off',
  'Vial Opened',
  'Vial Discarded',
] as const;

/**
 * The movements that correct stock rather than trade it. `Adjustment` covers
 * both hand corrections and approved stock-take variances (reference type
 * `Stock Take`); write-offs and expiry removals are the other two ways stock
 * leaves the books without a sale.
 */
export const ADJUSTMENT_MOVEMENT_TYPES = ['Adjustment', 'Write Off', 'Expired Removal'] as const;

export const MOVEMENT_TYPE_TONE: Readonly<Record<string, string>> = {
  'Stock In': 'text-success-emphasis',
  Returned: 'text-success-emphasis',
  'Stock Out': 'text-danger-emphasis',
  Dispensed: 'text-warning-emphasis',
  'Write Off': 'text-danger-emphasis',
  'Expired Removal': 'text-danger-emphasis',
  'Vial Discarded': 'text-danger-emphasis',
  'Vial Opened': 'text-warning-emphasis',
  Adjustment: 'text-primary-emphasis',
};

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

export type StockLocationType = 'warehouse' | 'pharmacy' | 'department';

/** A row of `GET pharmacy/stock-balances`: one item's stock at one place. */
export interface StockBalanceRow {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  locationType: StockLocationType;
  warehouseId: string | null;
  warehouseName: string | null;
  pharmacyId: string | null;
  pharmacyName: string | null;
  locationLabel: string;
  /** The batch behind this balance (older servers leave these out). */
  batchId?: string | null;
  batchNo?: string | null;
  expiryDate?: string | null;
  mrp?: number | null;
  /** Absent for a caller without costs:read. */
  purchasePrice?: number | null;
  /** The location's reorder level, else the item's. */
  reorderLevel?: number | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  lastMovementAt: string | null;
  lastMovementType: string | null;
  lastMovementCode: string | null;
}

/** A row of `GET pharmacy/stock-transactions`, every field the API sends. */
export interface LedgerMovement extends StockMovement {
  medicineId: string;
  medicineName: string | null;
  batchId: string | null;
  pharmacyId: string | null;
  warehouseId: string | null;
  /** Cost fields: absent (not null) for a caller without costs:read. */
  unitPrice?: number | null;
  amount?: number | null;
  referenceId: string | null;
  notes: string | null;
  fefoOverrideReason: string | null;
  /** What the pharmacist added to the override reason. */
  fefoOverrideNote?: string | null;
  /** Who recorded the movement (absent from servers before 22-10-2026). */
  createdByName?: string | null;
  createdAt?: string;
}

/** `GET pharmacy/stock/company-wise` */
export interface CompanyStockRow {
  manufacturer: string;
  itemCount: number;
  stockQty: number;
  /** At purchase price. Absent without costs:read. */
  stockValue?: number;
  /** At selling price. */
  retailValue: number;
  outOfStockCount: number;
  lowStockCount: number;
}

export interface CompanyWiseStock {
  companies: CompanyStockRow[];
  totalCompanies: number;
  totalItems: number;
  /** Absent without costs:read. */
  totalStockValue?: number;
  totalRetailValue: number;
}

// ---------------------------------------------------------------------------
// Stock by location
// ---------------------------------------------------------------------------

export interface LocationStock {
  key: string;
  locationType: StockLocationType;
  /** The counter or warehouse id; null for a department store (the API sends none). */
  locationId: string | null;
  label: string;
  /** Distinct items with stock here. */
  itemCount: number;
  /** Batches with stock here: what the screen counts, since units of different items do not add up. */
  batchCount: number;
  stockQty: number;
  /** At purchase price; undefined when the caller cannot see costs. */
  stockValue: number | undefined;
  lastMovementAt: string | null;
}

/**
 * Stock balances folded into one line per place.
 *
 * `counterIds` is the counters of the branch being worked in: another branch's
 * counters are left out, so the dashboard answers for the branch it says it is
 * showing. Warehouses and department stores are not branch-bound in the API
 * and are always kept. An empty list (a clinic without counters) keeps all.
 */
export function summariseStockByLocation(
  rows: readonly StockBalanceRow[],
  counterIds: readonly string[] = [],
): LocationStock[] {
  const inBranch = new Set(counterIds);
  const byKey = new Map<string, LocationStock & { items: Set<string> }>();

  for (const row of rows) {
    if (row.locationType === 'pharmacy' && inBranch.size > 0 && !inBranch.has(row.pharmacyId ?? '')) {
      continue;
    }
    const locationId =
      row.locationType === 'warehouse'
        ? row.warehouseId
        : row.locationType === 'pharmacy'
          ? row.pharmacyId
          : null;
    const label = row.locationLabel?.trim() || row.pharmacyName || row.warehouseName || 'Unnamed';
    const key = `${row.locationType}:${locationId ?? label}`;
    const entry =
      byKey.get(key) ??
      {
        key,
        locationType: row.locationType,
        locationId,
        label,
        itemCount: 0,
        batchCount: 0,
        stockQty: 0,
        stockValue: undefined,
        lastMovementAt: null,
        items: new Set<string>(),
      };
    const qty = num(row.stockQty);
    entry.stockQty += qty;
    if (qty > 0) {
      entry.items.add(row.medicineId);
      entry.batchCount += 1;
    }
    if (row.purchasePrice !== undefined && row.purchasePrice !== null) {
      entry.stockValue = (entry.stockValue ?? 0) + qty * num(row.purchasePrice);
    }
    if (row.lastMovementAt && (!entry.lastMovementAt || row.lastMovementAt > entry.lastMovementAt)) {
      entry.lastMovementAt = row.lastMovementAt;
    }
    byKey.set(key, entry);
  }

  return [...byKey.values()]
    .map(({ items, ...entry }) => ({ ...entry, itemCount: items.size }))
    .sort((a, b) => b.stockQty - a.stockQty || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------
// Locations as one select value
// ---------------------------------------------------------------------------

export interface LocationRef {
  type: 'pharmacy' | 'warehouse';
  id: string;
}

/** `pharmacy:<id>` / `warehouse:<id>`, so one select can offer both. */
export function encodeLocation(location: LocationRef | null): string {
  return location ? `${location.type}:${location.id}` : '';
}

export function decodeLocation(value: string | null | undefined): LocationRef | null {
  const match = /^(pharmacy|warehouse):(.+)$/.exec(value ?? '');
  return match ? { type: match[1] as LocationRef['type'], id: match[2] } : null;
}

// ---------------------------------------------------------------------------
// Ledger query
// ---------------------------------------------------------------------------

export interface LedgerFilters {
  medicineId?: string | null;
  /** Empty for every type. One type filters `$eq`, several `$in`. */
  types?: readonly string[];
  /** What the movement was for ("POS Sale", "Purchase Return"), the same way. */
  referenceTypes?: readonly string[];
  /** `YYYY-MM-DD`, inclusive. */
  dateFrom?: string;
  /** `YYYY-MM-DD`, inclusive of the whole day. */
  dateTo?: string;
  location?: LocationRef | null;
  search?: string;
  /** Only movements that took a batch from zero or more to below zero. */
  belowStock?: boolean;
}

/**
 * The filters in nestjs-paginate's `filter.<column>` form.
 *
 * A bare `pharmacyId` is not a filter on this endpoint and is silently
 * ignored, which is how a counter's ledger once showed every location's
 * movements. The end date is taken to the last instant of the day: the column
 * is a timestamp, and `$lte:2026-09-24` alone stops at midnight and drops the
 * whole of the 24th.
 */
export function ledgerQuery(filters: LedgerFilters): Query {
  const query: Query = {};
  if (filters.medicineId) query['filter.medicineId'] = `$eq:${filters.medicineId}`;

  const types = (filters.types ?? []).filter(Boolean);
  if (types.length === 1) query['filter.type'] = `$eq:${types[0]}`;
  else if (types.length > 1) query['filter.type'] = `$in:${types.join(',')}`;

  const referenceTypes = (filters.referenceTypes ?? []).filter(Boolean);
  if (referenceTypes.length === 1) query['filter.referenceType'] = `$eq:${referenceTypes[0]}`;
  else if (referenceTypes.length > 1) query['filter.referenceType'] = `$in:${referenceTypes.join(',')}`;

  const dates: string[] = [];
  if (filters.dateFrom) dates.push(`$gte:${filters.dateFrom}`);
  if (filters.dateTo) dates.push(`$lte:${filters.dateTo} 23:59:59.999`);
  if (dates.length === 1) query['filter.transactionDate'] = dates[0];
  else if (dates.length > 1) query['filter.transactionDate'] = dates;

  if (filters.location?.type === 'pharmacy') query['filter.pharmacyId'] = `$eq:${filters.location.id}`;
  if (filters.location?.type === 'warehouse') {
    // A pharmacy's rows also carry the godown that feeds it; the godown's own
    // movements are the ones with no pharmacy.
    query['filter.warehouseId'] = `$eq:${filters.location.id}`;
    query['filter.pharmacyId'] = '$null';
  }

  if (filters.belowStock) {
    query['filter.previousStock'] = '$gte:0';
    query['filter.newStock'] = '$lt:0';
  }

  const search = filters.search?.trim();
  if (search) query.search = search;
  return query;
}

/** The "Went below stock" choice in the type filter; not a movement type of its own. */
export const BELOW_STOCK_FILTER = 'below-stock';

/** The movement took the batch from zero or more to below zero (negative stock let it through). */
export function wentBelowStock(row: { previousStock: number; newStock: number }): boolean {
  return Number(row.previousStock) >= 0 && Number(row.newStock) < 0;
}

/** The type as the ledger shows it: "Dispensed · below stock" for a sale past the shelf. */
export function movementTypeLabel(row: { type: string; previousStock: number; newStock: number }): string {
  return wentBelowStock(row) ? `${row.type} · below stock` : row.type;
}

// ---------------------------------------------------------------------------
// Running view
// ---------------------------------------------------------------------------

export interface RunningLine<T> {
  row: T;
  /** Units in (+) or out (-). */
  delta: number;
  /** Net units moved from the first line shown up to and including this one. */
  runningNet: number;
}

export interface RunningLedger<T> {
  /** Oldest first, the way a ledger reads. */
  lines: RunningLine<T>[];
  inQty: number;
  outQty: number;
  net: number;
}

/**
 * One item's movements as a running account, oldest first.
 *
 * The running column is the net change since the first movement shown, not a
 * stock balance: each ledger row's before/after figures are for one batch at
 * one place, so no row carries the item's total. What the column can say
 * honestly is how much has come in and gone out across the period.
 */
export function runningLedger<
  T extends Pick<StockMovement, 'quantity' | 'previousStock' | 'newStock' | 'transactionDate'>,
>(rows: readonly T[]): RunningLedger<T> {
  // The API sends newest first; reverse before a stable sort so movements
  // posted in the same instant keep the order they were written in.
  const ordered = [...rows]
    .reverse()
    .sort((a, b) => String(a.transactionDate).localeCompare(String(b.transactionDate)));

  let runningNet = 0;
  let inQty = 0;
  let outQty = 0;
  const lines = ordered.map((row) => {
    const delta = movementDelta(row);
    runningNet += delta;
    if (delta > 0) inQty += delta;
    else outQty -= delta;
    return { row, delta, runningNet };
  });

  return { lines, inQty, outQty, net: inQty - outQty };
}

export interface MovementTypeTotal {
  type: string;
  count: number;
  inQty: number;
  outQty: number;
}

/** Movements counted by type, the busiest first. */
export function movementTotalsByType(
  rows: ReadonlyArray<Pick<StockMovement, 'type' | 'quantity' | 'previousStock' | 'newStock'>>,
): MovementTypeTotal[] {
  const byType = new Map<string, MovementTypeTotal>();
  for (const row of rows) {
    const entry = byType.get(row.type) ?? { type: row.type, count: 0, inQty: 0, outQty: 0 };
    const delta = movementDelta(row);
    entry.count += 1;
    if (delta > 0) entry.inQty += delta;
    else entry.outQty -= delta;
    byType.set(row.type, entry);
  }
  return [...byType.values()].sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with CRLF line ends, the form Excel opens without asking. */
export function toCsv(header: readonly string[], rows: ReadonlyArray<readonly unknown[]>): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/**
 * The ledger as CSV. The cost columns are left out entirely without the costs
 * permission - an empty column still tells the reader a figure was withheld,
 * but a present one with values would be the leak.
 */
export function ledgerCsv(rows: readonly LedgerMovement[], options: { includeCosts: boolean }): string {
  const header = [
    'Date',
    'Code',
    'Item',
    'Type',
    'Batch',
    'Location',
    'Qty in/out',
    'Balance before',
    'Balance after',
    ...(options.includeCosts ? ['Unit cost', 'Amount'] : []),
    'Reference type',
    'Reference',
    'Reason',
    'Recorded by',
    'FEFO override',
  ];
  return toCsv(
    header,
    rows.map((row) => [
      row.transactionDate,
      row.code,
      row.medicineName ?? '',
      movementTypeLabel(row),
      row.batchNo ?? '',
      row.pharmacyName || row.warehouseName || '',
      movementDelta(row),
      row.previousStock,
      row.newStock,
      ...(options.includeCosts ? [row.unitPrice ?? '', row.amount ?? ''] : []),
      row.referenceType ?? '',
      row.referenceCode ?? '',
      row.reason ?? '',
      row.createdByName ?? '',
      fefoOverrideText(row),
    ]),
  );
}

/**
 * A batch dispensed out of FEFO order, as one line: "reason · note · by
 * user". Empty when FEFO picked the batch.
 */
export function fefoOverrideText(
  row: Pick<LedgerMovement, 'fefoOverrideReason' | 'fefoOverrideNote' | 'createdByName'>,
): string {
  if (!row.fefoOverrideReason) return '';
  return [row.fefoOverrideReason, row.fefoOverrideNote?.trim() || null, row.createdByName ? `by ${row.createdByName}` : null]
    .filter(Boolean)
    .join(' · ');
}

// ---------------------------------------------------------------------------
// Sorting a list the browser holds
// ---------------------------------------------------------------------------

/**
 * Sorts by one accessor. Numbers compare as numbers and text by locale; empty
 * values go last in either direction, so a sort never opens on blanks.
 */
export function sortRows<T>(
  rows: readonly T[],
  accessor: (row: T) => string | number | null | undefined,
  direction: 'ASC' | 'DESC',
): T[] {
  const sign = direction === 'ASC' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = accessor(a);
    const right = accessor(b);
    const leftEmpty = left === null || left === undefined || left === '';
    const rightEmpty = right === null || right === undefined || right === '';
    if (leftEmpty || rightEmpty) return leftEmpty === rightEmpty ? 0 : leftEmpty ? 1 : -1;
    if (typeof left === 'number' && typeof right === 'number') return (left - right) * sign;
    return String(left).localeCompare(String(right), undefined, { numeric: true }) * sign;
  });
}
