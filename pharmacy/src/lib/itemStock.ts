import type { Medicine } from './pharmacyApi';

type ItemStockFigures = Pick<
  Medicine,
  'stockQty' | 'totalStockQty' | 'warehouseStockQty' | 'pharmacyStockQty'
> &
  Partial<Pick<Medicine, 'salesUnitLabel'>>;

export interface ItemStockLine {
  /** The loose unit every figure here counts ("Tablet"); null when unknown. */
  unit: string | null;
  /** On the selected counter's shelf; null when no counter is selected. */
  here: number | null;
  /** Everywhere the clinic holds it. */
  total: number;
  warehouse: number;
  /** At every counter, this one included. */
  counters: number;
  /**
   * Why the item has no row in the batch view, in words: the batch view lists
   * only batches with stock at the selected counter.
   */
  note: string | null;
}

const qty = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Where an item's stock is, for the item list.
 *
 * An item can exist and be invisible in the batch view for two ordinary
 * reasons: it was created with no opening quantity, or its stock was received
 * into the warehouse and has not been transferred to this counter. The note
 * says which, so a new item never looks lost. It carries no figures: the
 * "All locations" column beside it already splits the total by godown and
 * pharmacies, and the same 15 printed twice read as two different stocks.
 */
export function itemStockLine(item: ItemStockFigures, scopedToCounter: boolean): ItemStockLine {
  const total = qty(item.totalStockQty);
  const warehouse = qty(item.warehouseStockQty);
  const counters = qty(item.pharmacyStockQty);
  const here = scopedToCounter ? qty(item.stockQty) : null;

  let note: string | null = null;
  if (total <= 0) {
    note = 'No stock received yet';
  } else if (here === 0) {
    note =
      warehouse > 0
        ? 'In the godown — request it through Internal Supply'
        : counters > 0
          ? 'Only at other counters'
          : null;
  }

  return { unit: item.salesUnitLabel || null, here, total, warehouse, counters, note };
}

/** Whether the batch view, scoped as it is, has anything to show for this item. */
export function hasBatchesInView(line: ItemStockLine): boolean {
  return (line.here ?? line.total) > 0;
}
