/**
 * What the pharmacy has left, on the medicine the prescriber is choosing.
 *
 * The suggestion row under the medication field already carried the *word*
 * "Low Stock" and nothing else — and only for the two worst states, so a
 * medicine either said something vaguely alarming or said nothing at all.
 * Neither answers the question actually being asked at that moment: can this
 * prescription be filled downstairs today, and for how many patients.
 *
 * The count was already on the record and already fetched; it simply was not
 * being shown.
 *
 * The number leads, not the status word, because the number is the reliable
 * half. `status` is a stored column on the medicine rather than something
 * derived at read time, so it drifts: the live catalogue has a medicine at 199
 * units with a reorder level of 200 still labelled "In Stock". The quantity is
 * counted; the label is remembered. Showing the count means a drifted label can
 * mislead about the colour but never about the amount.
 */

import type { MedicineStatus } from "@/services/pharmacy.service";

/** How the chip should read. `tone` is a role, not a colour — the row picks the palette. */
export interface MedicineStockDisplay {
  label: string;
  tone: "empty" | "low" | "ok";
  /** Spoken by screen readers, since the chip is a fragment out of context. */
  srLabel: string;
}

/**
 * Whether a quantity is a real count or an absent one.
 *
 * A medicine the catalogue has no figure for is NOT zero — "we do not know" and
 * "we have none" are different answers, and rendering the first as the second
 * would tell a prescriber to avoid a drug the pharmacy may well hold.
 */
function hasCount(stockQty: number | null | undefined): stockQty is number {
  return typeof stockQty === "number" && Number.isFinite(stockQty);
}

export function describeMedicineStock(medicine: {
  stockQty?: number | null;
  status?: MedicineStatus | string | null;
}): MedicineStockDisplay | null {
  const { stockQty, status } = medicine;

  // Nothing to say rather than something wrong. The row simply carries no chip.
  if (!hasCount(stockQty)) {
    return status === "Out of Stock"
      ? { label: "Out of stock", tone: "empty", srLabel: "Out of stock" }
      : null;
  }

  const qty = Math.max(0, Math.trunc(stockQty));

  if (qty === 0) {
    return { label: "Out of stock", tone: "empty", srLabel: "Out of stock" };
  }

  /*
   * "left" rather than "in stock" when it is running out: the shorter word does
   * the warning, so the colour is not the only thing saying so — which matters,
   * because amber against grey is one of the pairings colour blindness takes
   * away.
   */
  if (status === "Low Stock") {
    return {
      label: `${qty} left`,
      tone: "low",
      srLabel: `Low stock, ${qty} remaining`,
    };
  }

  /*
   * Expired and Near Expiry are deliberately not given a tone of their own.
   * They are a property of a BATCH, not of the shelf total, and dressing the
   * whole quantity in a warning colour would claim every unit is affected. The
   * count is still the count.
   */
  return {
    label: `${qty} in stock`,
    tone: "ok",
    srLabel: `${qty} in stock`,
  };
}
