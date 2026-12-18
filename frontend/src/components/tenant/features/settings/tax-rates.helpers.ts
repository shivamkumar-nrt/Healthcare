/**
 * The clinic's GST & Taxes master, as screens pick from it (04-11-2026).
 *
 * Every place that charges GST — services, procedures, invoices, purchase
 * orders — shows the clinic's taxes as a dropdown, and the picked tax decides
 * the rate. Mirrors the backend's tax-rates module.
 */

export interface TaxRateOption {
  id: string;
  name: string;
  ratePercent: number;
  isExempt: boolean;
  isActive: boolean;
  description?: string | null;
  /** Services, procedures and packages following this tax. */
  usageCount?: number;
}

export type TaxTreatment = "taxable" | "exempt";

/** What a master saves when it picks `rate`. */
export function taxTermsOf(rate: TaxRateOption): {
  taxRateId: string;
  gstPercent: string;
  taxTreatment: TaxTreatment;
} {
  return {
    taxRateId: rate.id,
    gstPercent: String(rate.isExempt ? 0 : Number(rate.ratePercent)),
    taxTreatment: rate.isExempt ? "exempt" : "taxable",
  };
}

export function taxRateLabel(rate: TaxRateOption): string {
  const base = rate.isExempt
    ? rate.name
    : `${rate.name} (${Number(rate.ratePercent)}%)`;
  return rate.isActive ? base : `${base} — inactive`;
}

/**
 * The tax a master shows: the one it is linked to, else — for a master saved
 * before the tax master — the one matching what it charges.
 */
export function taxRateForMaster(
  rates: readonly TaxRateOption[],
  master: {
    taxRateId?: string | null;
    gstPercent: string | number;
    taxTreatment?: TaxTreatment | string;
  },
): TaxRateOption | null {
  if (master.taxRateId) {
    const linked = rates.find((rate) => rate.id === master.taxRateId);
    if (linked) return linked;
  }
  if (master.taxTreatment === "exempt") {
    return rates.find((rate) => rate.isExempt) ?? null;
  }
  const charged = Number(master.gstPercent) || 0;
  return (
    rates.find(
      (rate) => !rate.isExempt && Number(rate.ratePercent) === charged,
    ) ?? null
  );
}

/**
 * The taxes a dropdown offers: the active ones, plus the one `currentId`
 * already uses if it has since been deactivated, so the record still shows it.
 */
export function offeredTaxRates(
  rates: readonly TaxRateOption[],
  currentId: string | null,
): TaxRateOption[] {
  return rates.filter((rate) => rate.isActive || rate.id === currentId);
}

/** Why a tax being added or edited cannot be saved yet, or null. */
export function taxDraftError(draft: {
  name: string;
  ratePercent: string;
  isExempt: boolean;
}): string | null {
  if (!draft.name.trim()) return "Give the tax a name.";
  if (draft.isExempt) return null;
  const rate = Number(draft.ratePercent);
  if (
    draft.ratePercent.trim() === "" ||
    !Number.isFinite(rate) ||
    rate < 0 ||
    rate > 100
  ) {
    return "Enter a rate between 0 and 100.";
  }
  return null;
}

/** A bill's GST rate as its CGST and SGST halves. */
export function splitGst(ratePercent: number): { cgst: number; sgst: number } {
  const half = Math.round((Number(ratePercent) || 0) * 50) / 100;
  return { cgst: half, sgst: half };
}
