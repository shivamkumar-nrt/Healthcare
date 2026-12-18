/**
 * The clinic's warehouse management setting, as every screen reads it:
 *
 * - `off`: no godown anywhere; each pharmacy receives its own stock;
 * - `godown`: deliveries go into a godown, pharmacies are supplied from it;
 * - `hub`: one master pharmacy receives everything and supplies the others.
 *
 * A single-pharmacy clinic (multiple pharmacies off) is always `off`.
 */
export type StockSupplyMode = 'off' | 'godown' | 'hub';

/**
 * The mode from the POS settings when the caller could read them, else
 * inferred from the pharmacies the caller can see: one supplied by a godown
 * means godown mode, a hub means hub mode.
 */
export function resolveStockSupplyMode(
  settings: { stockSupplyMode?: StockSupplyMode | null } | null,
  counters: ReadonlyArray<{ stockMode?: string | null; warehouseId?: string | null }>,
): StockSupplyMode {
  if (settings?.stockSupplyMode) return settings.stockSupplyMode;
  if (counters.some((counter) => counter.stockMode === 'fed' && counter.warehouseId)) return 'godown';
  if (counters.some((counter) => counter.stockMode === 'hub' || counter.stockMode === 'fed')) return 'hub';
  return 'off';
}

/** Whether godowns exist for this clinic's screens at all. */
export const showsGodowns = (mode: StockSupplyMode) => mode === 'godown';
/** Whether internal supply (requisitions, dispatch notes) is in use. */
export const usesInternalSupply = (mode: StockSupplyMode) => mode !== 'off';

export const STOCK_SUPPLY_MODE_LABEL: Record<StockSupplyMode, string> = {
  off: 'Off — each pharmacy receives its own stock',
  godown: 'Godown — deliveries go into a godown',
  hub: 'Hub — one master pharmacy receives everything',
};
