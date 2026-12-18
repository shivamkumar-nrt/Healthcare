/**
 * What an opening-balance correction has to say before it can be posted.
 *
 * Kept out of the page so the two decisions that are easy to get wrong — which
 * way the stock moves, and which shelf it moves on — are testable without a
 * browser. Both have already been wrong here once: the page posted every
 * correction as an increase, and posted none of them against a location, which
 * the backend refused outright once a clinic had more than one.
 */

export interface OpeningBalanceLocation {
  id: string;
  name: string;
  kind: "warehouse" | "pharmacy";
}

export interface OpeningBalanceAdjustment {
  type: "Adjustment";
  direction: "increase" | "decrease";
  quantity: number;
  batchId: string;
  referenceType: "Audit";
  referenceCode: string;
  reason: string;
  notes: string;
  warehouseId?: string;
  pharmacyId?: string;
}

export interface OpeningBalanceCorrection {
  batchId: string;
  batchNo: string;
  recordedQty: number;
  countedQty: number;
  reason: string;
  /** Null in single-location mode, where the backend needs no location. */
  location: OpeningBalanceLocation | null;
}

/**
 * The location filter the batch register is read with.
 *
 * The register returns tenant-wide batch quantities unless it is scoped, so the
 * figure on screen and the figure being corrected have to be read through the
 * same location or the dialog compares two different numbers.
 */
export function openingBalanceScope(
  location: OpeningBalanceLocation | null,
): { warehouseId?: string; pharmacyId?: string } {
  if (!location) return {};
  return location.kind === "warehouse"
    ? { warehouseId: location.id }
    : { pharmacyId: location.id };
}

/**
 * Turns a counted figure into the adjustment that reconciles it.
 *
 * `Adjustment` in both directions rather than `Stock In`/`Stock Out`: an
 * outward movement is read as consumption by the movement-velocity report, so
 * booking a recount as `Stock Out` would raise the item's demand and its
 * reorder level. A correction is not a sale.
 */
export function buildOpeningBalanceAdjustment(
  correction: OpeningBalanceCorrection,
): OpeningBalanceAdjustment {
  const difference = correction.countedQty - correction.recordedQty;
  if (!Number.isFinite(difference) || difference === 0) {
    throw new Error("An opening balance correction has to change the figure.");
  }

  return {
    type: "Adjustment",
    direction: difference > 0 ? "increase" : "decrease",
    quantity: Math.abs(difference),
    batchId: correction.batchId,
    referenceType: "Audit",
    referenceCode: correction.batchNo,
    reason: `Opening balance correction: ${correction.reason.trim()}`,
    notes:
      `Batch ${correction.batchNo}: recorded ${correction.recordedQty}, ` +
      `counted ${correction.countedQty}`,
    ...openingBalanceScope(correction.location),
  };
}

/**
 * The location a correction defaults to.
 *
 * The clinic's default pharmacy if it has one, then the default warehouse,
 * then whatever exists. Never a silent tenant-wide post: in multi-location mode
 * "48 on record" is a figure about one shelf, and guessing which one is how a
 * discrepancy gets booked against a counter that never held the stock.
 */
export function defaultOpeningBalanceLocation(
  locations: OpeningBalanceLocation[],
  defaults: { pharmacyId?: string | null; warehouseId?: string | null } = {},
): OpeningBalanceLocation | null {
  if (!locations.length) return null;
  return (
    locations.find(
      (entry) => entry.kind === "pharmacy" && entry.id === defaults.pharmacyId,
    ) ??
    locations.find(
      (entry) => entry.kind === "warehouse" && entry.id === defaults.warehouseId,
    ) ??
    locations[0]
  );
}
