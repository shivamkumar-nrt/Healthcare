/**
 * Stock takes (physical counts): the sheet as the API returns it and the
 * arithmetic the count screen does before anything is saved. No React here.
 *
 * Mirrors backend/src/entities/PharmacyStockTake*.entity.ts and the
 * stock-take methods of pharmacy.service.ts.
 */

export const STOCK_TAKE_STATUSES = ['Counting', 'Submitted', 'Approved', 'Cancelled'] as const;
export type StockTakeStatus = (typeof STOCK_TAKE_STATUSES)[number];

/** Coded so variance can be aggregated (backend `PHARMACY_VARIANCE_REASON_CODES`). */
export const VARIANCE_REASON_CODES = [
  'Damage',
  'Breakage',
  'Sampling',
  'Counting Error',
  'Theft',
  'Expiry',
  'Other',
] as const;

export const STOCK_TAKE_STATUS_TONE: Readonly<Record<string, string>> = {
  Counting: 'bg-info/15 text-info-emphasis border-info/40',
  Submitted: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Approved: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-muted text-muted-foreground border-border',
};

export interface StockTakeLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string;
  rackLocation: string | null;
  systemQty: number;
  countedQty: number | null;
  varianceQty: number;
  /** What the three quantities count ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one (1 when no pack). */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Cost fields: absent (not zero) without the costs permission. */
  unitCost?: number | string;
  varianceValue?: number | string;
  reasonCode: string | null;
  notes: string | null;
}

export interface StockTake {
  id: string;
  code: string;
  locationType: 'warehouse' | 'pharmacy' | 'department';
  warehouseId: string | null;
  pharmacyId: string | null;
  departmentStoreId: string | null;
  rackFilter: string | null;
  status: StockTakeStatus;
  countedByUserId: string;
  startedAt: string;
  submittedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  /** Absent without the costs permission. */
  varianceValue?: number | string;
  notes: string | null;
  lines?: StockTakeLine[];
  /** On list rows (`GET stock-takes`) only: the place's name, looked up by the API. */
  warehouseName?: string | null;
  pharmacyName?: string | null;
  departmentStoreName?: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

/** Statuses a sheet can still be cancelled from: an approved count has moved stock. */
export function canCancelStockTake(status: StockTakeStatus | string | null | undefined): boolean {
  return status === 'Counting' || status === 'Submitted';
}

/** Where the sheet was counted, from the names the list carries. */
export function stockTakeLocationName(
  take: Pick<
    StockTake,
    'pharmacyId' | 'warehouseId' | 'departmentStoreId' | 'pharmacyName' | 'warehouseName' | 'departmentStoreName'
  >,
): string {
  if (take.pharmacyId) return take.pharmacyName || 'Counter';
  if (take.warehouseId) return take.warehouseName || 'Warehouse';
  if (take.departmentStoreId) return take.departmentStoreName || 'Department store';
  return 'All stock';
}

/** What the operator has typed against one line and not yet saved. */
export interface LineEdit {
  counted?: string;
  reasonCode?: string;
  notes?: string;
}

export type LineEdits = Readonly<Record<string, LineEdit>>;

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * A typed count as the API will store it: a whole number of zero or more.
 * `undefined` means "not typed" (keep what is saved); `null` means the box
 * holds something that is not a count and cannot be sent.
 */
export function parseCount(raw: string | undefined): number | null | undefined {
  if (raw === undefined) return undefined;
  const text = raw.trim();
  if (text === '') return undefined;
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

/** The count in effect for a line: typed if valid, else saved, else none. */
export function effectiveCount(line: StockTakeLine, edit?: LineEdit): number | null {
  const typed = parseCount(edit?.counted);
  if (typeof typed === 'number') return typed;
  return line.countedQty === null || line.countedQty === undefined ? null : num(line.countedQty);
}

export function effectiveReason(line: StockTakeLine, edit?: LineEdit): string | null {
  if (edit?.reasonCode !== undefined) return edit.reasonCode || null;
  return line.reasonCode ?? null;
}

/** Counted minus system, the way the API computes it; null while uncounted. */
export function lineVariance(line: StockTakeLine, edit?: LineEdit): number | null {
  const counted = effectiveCount(line, edit);
  return counted === null ? null : counted - num(line.systemQty);
}

export interface SheetProgress {
  total: number;
  counted: number;
  /** Lines with no count; the API treats them as matching the system. */
  uncounted: number;
  /** Counted lines that differ from the system figure. */
  withVariance: number;
  /** Variance lines with no reason - submitting is refused while any exist. */
  unexplained: number;
  /** Boxes holding something that is not a whole number. */
  invalid: number;
  varianceQty: number;
  /**
   * At each line's unit cost, as the API will value it. Undefined when a line
   * with a variance came without its cost (no costs permission): unknown, not 0.
   */
  varianceValue: number | undefined;
}

export function sheetProgress(lines: readonly StockTakeLine[], edits: LineEdits): SheetProgress {
  const progress: SheetProgress = {
    total: lines.length,
    counted: 0,
    uncounted: 0,
    withVariance: 0,
    unexplained: 0,
    invalid: 0,
    varianceQty: 0,
    varianceValue: 0,
  };
  for (const line of lines) {
    const edit = edits[line.id];
    if (parseCount(edit?.counted) === null) progress.invalid += 1;
    const variance = lineVariance(line, edit);
    if (variance === null) {
      progress.uncounted += 1;
      continue;
    }
    progress.counted += 1;
    if (variance !== 0) {
      progress.withVariance += 1;
      progress.varianceQty += variance;
      const unknownCost = line.unitCost === undefined || line.unitCost === null || line.unitCost === '';
      progress.varianceValue =
        progress.varianceValue === undefined || unknownCost
          ? undefined
          : progress.varianceValue + variance * num(line.unitCost);
      if (!effectiveReason(line, edit)) progress.unexplained += 1;
    }
  }
  if (progress.varianceValue !== undefined) {
    progress.varianceValue = Math.round(progress.varianceValue * 100) / 100;
  }
  return progress;
}

export interface CountLinePayload {
  lineId: string;
  countedQty: number;
  /** Left out keeps the saved reason; `null` clears it. */
  reasonCode?: string | null;
  notes?: string;
}

/**
 * The `lines` for `PUT stock-takes/:id/counts`.
 *
 * Only lines the operator touched, and only with a valid count in effect - the
 * API needs a count on every line it is sent, so a reason typed against an
 * uncounted line waits until the line is counted. With `allCounted` (used when
 * submitting) every counted line goes, touched or not: the API refuses an
 * empty list, and a sheet counted in an earlier session has no edits left.
 */
export function countPayload(
  lines: readonly StockTakeLine[],
  edits: LineEdits,
  options: { allCounted?: boolean } = {},
): CountLinePayload[] {
  const payload: CountLinePayload[] = [];
  for (const line of lines) {
    const edit = edits[line.id];
    if (!edit && !options.allCounted) continue;
    if (parseCount(edit?.counted) === null) continue;
    const counted = effectiveCount(line, edit);
    if (counted === null) continue;
    const entry: CountLinePayload = { lineId: line.id, countedQty: counted };
    const reason = effectiveReason(line, edit);
    if (reason) entry.reasonCode = reason;
    // A saved reason picked back to "—" is cleared; left out, the API keeps it.
    else if (line.reasonCode && edit?.reasonCode === '') entry.reasonCode = null;
    if (edit?.notes !== undefined) entry.notes = edit.notes;
    payload.push(entry);
  }
  return payload;
}
