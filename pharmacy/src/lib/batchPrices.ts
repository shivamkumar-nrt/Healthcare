/**
 * Editing a batch's prices from the item form.
 *
 * An item has no price of its own: each batch carries the prices printed on
 * it, kept per sales unit (per tablet). The form shows and takes them per
 * pack (per strip), as they are printed, and sends back per unit only the
 * batches whose prices were changed. Bills already made keep their price.
 */
import type { MedicineBatch } from './pharmacyApi';
import { packPriceFromUnit, unitPriceFromPack } from './itemDraft';

export interface BatchPriceRow {
  batchId: string;
  batchNo: string;
  expiryDate: string;
  stockQty: number;
  isExpired: boolean;
  /** Per pack, as typed. */
  mrp: string;
  selling: string;
  /** Empty when the user may not see costs; it is then never sent. */
  cost: string;
  /** The per-pack figures as loaded, to tell what was changed. */
  original: { mrp: string; selling: string; cost: string };
}

export type BatchPriceField = 'mrp' | 'selling' | 'cost';

const text = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : '');

/** The batches worth pricing: those still holding stock, soonest expiry first. */
export function batchPriceRows(
  batches: MedicineBatch[],
  units: number,
  options: { showCost: boolean },
): BatchPriceRow[] {
  return batches
    .filter((batch) => Number(batch.stockQty) > 0)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
    .map((batch) => {
      const mrp = text(packPriceFromUnit(Number(batch.mrp ?? 0), units));
      const selling = text(packPriceFromUnit(Number(batch.sellingPrice ?? 0), units));
      const cost =
        options.showCost && batch.purchasePrice !== undefined
          ? text(packPriceFromUnit(Number(batch.purchasePrice ?? 0), units))
          : '';
      return {
        batchId: batch.id,
        batchNo: batch.batchNo,
        expiryDate: batch.expiryDate,
        stockQty: Number(batch.stockQty),
        isExpired: batch.isExpired,
        mrp,
        selling,
        cost,
        original: { mrp, selling, cost },
      };
    });
}

/** One field typed; the selling price follows the MRP while they were equal. */
export function changeBatchPrice(row: BatchPriceRow, field: BatchPriceField, value: string): BatchPriceRow {
  const next = { ...row, [field]: value };
  if (field === 'mrp' && row.selling === row.mrp) next.selling = value;
  return next;
}

export function isBatchPriceChanged(row: BatchPriceRow): boolean {
  const same = (a: string, b: string) => {
    const aBlank = a.trim() === '';
    const bBlank = b.trim() === '';
    return aBlank || bBlank ? aBlank === bBlank : Number(a) === Number(b);
  };
  return !same(row.mrp, row.original.mrp) || !same(row.selling, row.original.selling) || !same(row.cost, row.original.cost);
}

/** What is wrong with a row, said on it; null when it can be saved. */
export function batchPriceError(row: BatchPriceRow): string | null {
  if (!isBatchPriceChanged(row)) return null;
  const mrp = Number(row.mrp);
  const selling = Number(row.selling);
  if (row.mrp.trim() === '' || !(mrp > 0)) return 'Enter the MRP printed on this batch.';
  if (row.selling.trim() === '' || !(selling > 0)) return 'Enter the selling price.';
  if (selling > mrp) return 'Selling price cannot be above the MRP.';
  if (row.original.cost !== '' || row.cost.trim() !== '') {
    const cost = Number(row.cost);
    if (row.cost.trim() === '' || !(cost >= 0) || !Number.isFinite(cost)) return 'Enter what one pack cost you.';
    if (cost > mrp) return 'Costs more than its MRP — check both figures.';
  }
  return null;
}

/** The PUT body for a changed row, per sales unit; cost only when it was shown. */
export function batchPricePayload(row: BatchPriceRow, units: number): Record<string, number> {
  const payload: Record<string, number> = {
    mrp: unitPriceFromPack(Number(row.mrp), units),
    sellingPrice: unitPriceFromPack(Number(row.selling), units),
  };
  if (row.original.cost !== '' || row.cost.trim() !== '') {
    payload.purchasePrice = unitPriceFromPack(Number(row.cost), units);
  }
  return payload;
}
