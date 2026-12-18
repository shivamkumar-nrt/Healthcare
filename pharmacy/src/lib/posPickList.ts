import { batchQtyUnits, type SellableBatch } from './posTypes';
import { maxLineQty, soonerExpiringCount } from './posCounter';
import { showQty } from './format';

const stockText = (batch: SellableBatch) => showQty(batch.stockQuantity, batchQtyUnits(batch));

/**
 * The F2 window's "selected" list: every product picked in one visit, each on
 * its batch and quantity, all put on the bill with one Ctrl+Enter.
 *
 * Pure, so the rules a counter relies on — the batch FEFO chose unless someone
 * changes it, nothing billed past what the shelf holds — are tested without
 * rendering the window.
 */
export interface PickLine {
  medicineId: string;
  /** Name and strength, as the product list shows it. */
  label: string;
  /** This counter's sellable batches, earliest expiry first. */
  batches: SellableBatch[];
  /** Index into `batches`; 0 is the FEFO batch. */
  batchIndex: number;
  /** As typed, so a half-typed "1" is not forced to a number mid-edit. */
  qty: string;
}

/**
 * Add a product on a batch. The same product on the same batch again adds to
 * that line rather than making a second one; another batch of the same
 * product is its own line, as it will be on the bill.
 */
export function stagePick(
  list: ReadonlyArray<PickLine>,
  line: Omit<PickLine, 'batchIndex' | 'qty'>,
  batchIndex = 0,
  qty = 1,
): { list: PickLine[]; index: number } {
  const wanted = Math.max(1, Math.trunc(qty) || 1);
  const existing = list.findIndex(
    (item) => item.medicineId === line.medicineId && item.batchIndex === batchIndex,
  );
  if (existing >= 0) {
    const next = list.map((item, index) =>
      index === existing
        ? { ...item, qty: String(Math.max(0, Math.trunc(Number(item.qty)) || 0) + wanted) }
        : item,
    );
    return { list: next, index: existing };
  }
  return {
    list: [...list, { ...line, batchIndex, qty: String(wanted) }],
    index: list.length,
  };
}

export type PickListResult =
  | { ok: true; lines: Array<{ batch: SellableBatch; qty: number }> }
  | { ok: false; index: number; problem: string };

/**
 * Everything in the list as bill lines, or the first line that cannot go.
 *
 * Stock is checked per batch across the whole list — two lines switched onto
 * the same batch must fit it together. Each batch carries how many
 * sooner-expiring batches it skips, so a line moved off FEFO asks its reason
 * on the bill, as the API will.
 */
export function resolvePickList(
  list: ReadonlyArray<PickLine>,
  allowNegativeStock: boolean,
): PickListResult {
  const lines: Array<{ batch: SellableBatch; qty: number }> = [];
  const usedByBatch = new Map<string, number>();
  for (const [index, item] of list.entries()) {
    const batch = item.batches[item.batchIndex];
    if (!batch) {
      return { ok: false, index, problem: `${item.label}: no batch can be sold at this pharmacy.` };
    }
    const qty = Math.trunc(Number(item.qty));
    if (!Number.isFinite(qty) || qty < 1) {
      return { ok: false, index, problem: `${item.label}: enter a quantity of 1 or more.` };
    }
    const used = (usedByBatch.get(batch.id) ?? 0) + qty;
    if (used > maxLineQty(batch.stockQuantity, allowNegativeStock)) {
      return {
        ok: false,
        index,
        problem: `${item.label}: only ${stockText(batch)} left in batch ${batch.batchNumber}.`,
      };
    }
    usedByBatch.set(batch.id, used);
    lines.push({
      batch: { ...batch, skipsSoonerExpiring: soonerExpiringCount(item.batches, batch) },
      qty,
    });
  }
  return { ok: true, lines };
}

/** A quantity typed against one batch in the batch window. */
export interface BatchQty {
  batchIndex: number;
  qty: number;
}

/**
 * The batch window's quantity boxes, read: every batch with a quantity, or the
 * first box that cannot go. Empty boxes are simply not wanted; a typed zero is
 * the same; anything else must be a whole number the batch can cover.
 */
export function readBatchQtys(
  batches: ReadonlyArray<SellableBatch>,
  qtys: ReadonlyArray<string>,
  allowNegativeStock: boolean,
): { ok: true; entries: BatchQty[] } | { ok: false; index: number; problem: string } {
  const entries: BatchQty[] = [];
  for (const [index, batch] of batches.entries()) {
    const raw = String(qtys[index] ?? '').trim();
    if (!raw || Number(raw) === 0) continue;
    const qty = Number(raw);
    if (!Number.isInteger(qty) || qty < 0) {
      return { ok: false, index, problem: `Batch ${batch.batchNumber}: enter a whole number of units.` };
    }
    if (qty > maxLineQty(batch.stockQuantity, allowNegativeStock)) {
      return {
        ok: false,
        index,
        problem: `Only ${stockText(batch)} left in batch ${batch.batchNumber}.`,
      };
    }
    entries.push({ batchIndex: index, qty });
  }
  if (entries.length === 0) {
    return { ok: false, index: 0, problem: 'Enter a quantity against at least one batch.' };
  }
  return { ok: true, entries };
}
