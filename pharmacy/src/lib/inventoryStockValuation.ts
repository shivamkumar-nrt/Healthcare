/**
 * Stock valuation and closing stock: the report shapes and what the screen
 * does with them. No React here.
 *
 * Mirrors backend/src/modules-tenant/pharmacy/pharmacy.valuation.ts and
 * `buildClosingStockReport` in pharmacy.service.ts.
 */

import { toCsv } from './inventoryStock';

export type ValuationBasis = 'BatchActual' | 'WeightedAverage' | 'Fifo' | 'Replacement';

export const VALUATION_BASES: readonly ValuationBasis[] = [
  'BatchActual',
  'WeightedAverage',
  'Fifo',
  'Replacement',
];

export const VALUATION_BASIS_LABELS: Readonly<Record<ValuationBasis, { short: string; hint: string }>> = {
  BatchActual: { short: 'Batch actual', hint: 'Each batch at what it cost' },
  WeightedAverage: { short: 'Weighted average', hint: 'One blended cost per item' },
  Fifo: { short: 'FIFO', hint: 'Remaining units priced from the newest receipts' },
  Replacement: { short: 'Replacement', hint: 'What the shelf would cost to rebuy today' },
};

/** `GET pharmacy/reports/stock-valuation` - one row per item. */
export interface ValuedItem {
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: string | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  values: Record<ValuationBasis, number>;
  weightedAverageUnitCost: number;
  hasUncostedStock: boolean;
}

export interface ValuationReport {
  rows: ValuedItem[];
  totals: Record<ValuationBasis, number>;
  itemCount: number;
  stockQty: number;
  uncostedItemCount: number;
  /** Highest basis minus lowest, as a percent of the batch-actual total. */
  basisSpreadPercent: number;
}

/** `GET pharmacy/reports/closing-stock?asOfDate=` - one row per item and batch. */
export interface ClosingStockRow {
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: string | null;
  batchId: string | null;
  /** The number printed on the strip; null for a line with no batch. */
  batchNumber?: string | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Both absent (not zero) for a caller without costs:read. */
  unitCost?: number;
  stockValue?: number;
}

export interface ClosingStockReport {
  asOfDate: string;
  /** The branch the report was narrowed to; null for the whole clinic. */
  branchId?: string | null;
  rows: ClosingStockRow[];
  totals: { lineCount: number; stockQty: number; stockValue?: number };
  valuationBasis: string;
}

export interface ClosingStockItem {
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: string | null;
  /** Batch lines behind the item's figure. */
  batchCount: number;
  /** Their printed numbers, distinct, in report order. */
  batchNumbers: string[];
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack stock is shown in ("Strip") and the units in one. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Undefined when any of the item's lines came without a value (no costs:read). */
  stockValue?: number;
  /** The item's current purchase price - the report values every batch at it. */
  unitCost?: number;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** A cost figure as sent, or undefined when the API left it out. */
function optionalNum(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Closing stock one line per item.
 *
 * The report's rows are per batch; per item is what a closing-stock statement
 * lists, with the batches' printed numbers (`batchNumber`) kept on the item so
 * an auditor can still find them on the shelf. Lines reconstructed to
 * zero are dropped; negative ones are kept, since a balance that rewinds below
 * zero is a ledger problem somebody should see.
 *
 * Without costs:read the rows carry no `stockValue` or `unitCost`; the item's
 * value is then undefined - unknown, never a sum that treats the gap as zero -
 * and the order falls back to quantity.
 */
export function groupClosingStockByItem(rows: readonly ClosingStockRow[]): ClosingStockItem[] {
  const byItem = new Map<string, ClosingStockItem>();
  for (const row of rows) {
    const qty = num(row.stockQty);
    if (qty === 0) continue;
    const existing = byItem.get(row.medicineId);
    const entry: ClosingStockItem =
      existing ??
      {
        medicineId: row.medicineId,
        medicineName: row.medicineName,
        medicineCode: row.medicineCode,
        category: row.category ?? null,
        batchCount: 0,
        batchNumbers: [],
        stockQty: 0,
        stockValue: 0,
        unitCost: optionalNum(row.unitCost),
        ...(row.salesUnitLabel !== undefined ? { salesUnitLabel: row.salesUnitLabel } : {}),
        ...(row.purchaseUnitLabel !== undefined ? { purchaseUnitLabel: row.purchaseUnitLabel } : {}),
        ...(row.unitsPerPurchaseUnit !== undefined ? { unitsPerPurchaseUnit: row.unitsPerPurchaseUnit } : {}),
      };
    const value = optionalNum(row.stockValue);
    entry.batchCount += 1;
    const batchNumber = row.batchNumber?.trim();
    if (batchNumber && !entry.batchNumbers.includes(batchNumber)) entry.batchNumbers.push(batchNumber);
    entry.stockQty += qty;
    entry.stockValue =
      entry.stockValue === undefined || value === undefined ? undefined : round2(entry.stockValue + value);
    byItem.set(row.medicineId, entry);
  }
  return [...byItem.values()].sort(
    (a, b) =>
      (a.stockValue === undefined || b.stockValue === undefined
        ? b.stockQty - a.stockQty
        : b.stockValue - a.stockValue) || a.medicineName.localeCompare(b.medicineName),
  );
}

/** The basis that differs most from batch actual, for the spread note. */
export function widestBasis(totals: Record<ValuationBasis, number> | null | undefined): ValuationBasis | null {
  if (!totals) return null;
  const anchor = num(totals.BatchActual);
  let widest: ValuationBasis | null = null;
  let gap = 0;
  for (const basis of VALUATION_BASES) {
    const diff = Math.abs(num(totals[basis]) - anchor);
    if (diff > gap) {
      gap = diff;
      widest = basis;
    }
  }
  return widest;
}

export function valuationCsv(rows: readonly ValuedItem[]): string {
  return toCsv(
    [
      'Item',
      'Code',
      'Category',
      'Qty',
      'Weighted avg unit cost',
      ...VALUATION_BASES.map((basis) => VALUATION_BASIS_LABELS[basis].short),
      'Uncosted stock',
    ],
    rows.map((row) => [
      row.medicineName,
      row.medicineCode,
      row.category ?? '',
      row.stockQty,
      row.weightedAverageUnitCost,
      ...VALUATION_BASES.map((basis) => num(row.values?.[basis])),
      row.hasUncostedStock ? 'Yes' : '',
    ]),
  );
}

/** Closing stock as CSV; values only when the viewer may see costs. */
export function closingStockCsv(
  rows: readonly ClosingStockItem[],
  options: { includeCosts: boolean },
): string {
  return toCsv(
    [
      'Item',
      'Code',
      'Category',
      'Batches',
      'Batch numbers',
      'Qty',
      ...(options.includeCosts ? ['Unit cost', 'Value'] : []),
    ],
    rows.map((row) => [
      row.medicineName,
      row.medicineCode,
      row.category ?? '',
      row.batchCount,
      (row.batchNumbers ?? []).join(' / '),
      row.stockQty,
      ...(options.includeCosts ? [row.unitCost ?? '', row.stockValue ?? ''] : []),
    ]),
  );
}
