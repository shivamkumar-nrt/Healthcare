import {
  calculateAdvisedPlanTotals,
  calculatePackagePlanTotals,
  parseAdvisedInterval,
  type AdvisedPlanTotals,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import type { AdvisedPlanPackagePricing } from "@/services/patient-journey.service";
import { calculateServiceGst } from "@/components/tenant/features/services/service-catalogue.helpers";
import { calculateProcedurePackagePricing } from "./procedure-packages.helpers";

/**
 * The rules behind step 04 (plan) and step 05 (costs) of the procedure record,
 * kept out of the step component so they can be tested: what a plan costs,
 * what it is called, and whether each line's interval can be saved.
 */

/** A saved package's price, as the plan carries it. Same shape the API stores. */
export type PlanPackagePricing = AdvisedPlanPackagePricing;

/** The longest plan name the API accepts. */
const PLAN_NAME_MAX = 200;

/**
 * A saved package's price breakdown, worked out by the rule packages are
 * priced by: the package price, GST on it. A room charge a package was saved
 * with is no longer charged (04-11-2026), as on the API. Recomputed here rather than
 * trusted from a list row so a row missing one of the derived fields still
 * prices the same as the package screen and the API.
 */
export function packagePricingFromPackage(row: {
  id: string;
  code?: string | null;
  name: string;
  packagePrice: number | string | null | undefined;
  roomCharges: number | string | null | undefined;
  gstPercent?: number | string | null;
  individualTotal: number | string | null | undefined;
}): PlanPackagePricing {
  const packagePrice = Math.max(0, Number(row.packagePrice) || 0);
  const roomCharges = 0;
  const pricing = calculateProcedurePackagePricing({
    individualTotal: Number(row.individualTotal) || 0,
    packagePrice,
    roomCharges,
    gstPercent: row.gstPercent ?? 0,
  });
  return {
    packageId: row.id,
    packageCode: row.code ?? null,
    packageName: row.name,
    packagePrice,
    roomCharges,
    ...pricing,
  };
}

/** A tax picked on the plan from GST & Taxes (04-11-2026). */
export interface PlanTax {
  taxRateId: string;
  ratePercent: number;
  isExempt: boolean;
}

/** The plan fields that decide what it costs. */
export interface PlanCostingInput {
  planType: "SINGLE" | "PACKAGE";
  packagePricing: PlanPackagePricing | null;
  /** GST picked on a package plan; none keeps the package's own. */
  planTax?: PlanTax | null;
  discountPercent: string | number;
  items: Array<{
    name: string;
    sessions: string | number;
    rate: string | number;
    gstPercent: number;
    taxTreatment: "exempt" | "taxable";
  }>;
}

/**
 * Whether the plan is costed at a saved package's price. Only a package plan
 * is: switching the same draft to Single Procedure costs its lines again.
 */
export function isPackagePriced(
  draft: Pick<PlanCostingInput, "planType" | "packagePricing">,
): draft is Pick<PlanCostingInput, "planType"> & {
  packagePricing: PlanPackagePricing;
} {
  return draft.planType === "PACKAGE" && draft.packagePricing !== null;
}

/**
 * A package plan's price with the GST picked on the plan (04-11-2026). A
 * package carries no GST of its own, but the plan selling it may: the picked
 * tax replaces the package's rate on its subtotal. Mirrors the server's
 * `applyPlanTax`. Null for a plan not priced from a package.
 */
export function effectivePackagePricing(
  draft: Pick<PlanCostingInput, "planType" | "packagePricing" | "planTax">,
): PlanPackagePricing | null {
  const tax = draft.planTax;
  if (!isPackagePriced(draft)) return null;
  const pricing = draft.packagePricing;
  if (!tax) return pricing;
  const gst = calculateServiceGst({
    price: pricing.packageSubtotal,
    gstPercent: tax.isExempt ? 0 : Number(tax.ratePercent),
    taxTreatment: tax.isExempt ? "exempt" : "taxable",
    priceIncludesGst: false,
  });
  return {
    ...pricing,
    taxRateId: tax.taxRateId,
    gstPercent: gst.rate,
    gstAmount: Math.round((gst.cgst + gst.sgst) * 100) / 100,
    finalPrice: gst.total,
    savings: Math.max(0, Math.round((pricing.individualTotal - gst.total) * 100) / 100),
  };
}

/**
 * What the plan totals. A package plan advised from a saved package costs the
 * package's own price — its lines list what it includes, and are not charged
 * on top. Anything else is the sum of its lines, each taxed on its own
 * treatment. The plan's discount comes off before GST either way.
 */
export function costPlanDraft(draft: PlanCostingInput): AdvisedPlanTotals {
  const discount = Number(draft.discountPercent) || 0;
  const packagePricing = effectivePackagePricing(draft);
  if (packagePricing) {
    return calculatePackagePlanTotals(packagePricing, discount);
  }
  return calculateAdvisedPlanTotals(
    draft.items
      .filter((item) => item.name.trim())
      .map((item) => ({
        sessions: Number(item.sessions) || 0,
        rate: Number(item.rate) || 0,
        gstPercent: item.gstPercent,
        taxTreatment: item.taxTreatment,
      })),
    discount,
  );
}

/**
 * A single-procedure plan is named after what it does: "Chemical Peel", or
 * "Chemical Peel + MNRF" for more than one. Repeats are named once, and the
 * result is held to what the API stores.
 */
export function derivePlanName(items: Array<{ name: string }>): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of items) {
    const name = item.name.trim().replace(/\s+/g, " ");
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  const joined = names.join(" + ");
  if (!joined) return "Single procedure";
  return joined.length > PLAN_NAME_MAX
    ? `${joined.slice(0, PLAN_NAME_MAX - 1).trimEnd()}…`
    : joined;
}

/**
 * The name a plan is saved and printed under. A package plan keeps the name
 * picked or typed for it; a single-procedure plan has no name field and is
 * named from its procedures.
 */
export function planDisplayName(draft: {
  planType: "SINGLE" | "PACKAGE";
  name: string;
  items: Array<{ name: string }>;
}): string {
  if (draft.planType === "SINGLE") {
    return derivePlanName(draft.items);
  }
  return draft.name.trim() || "Package";
}

/** Why a line's interval cannot be saved, or null when it can. */
export function planIntervalError(interval: string): string | null {
  const parsed = parseAdvisedInterval(interval);
  return parsed.ok ? null : parsed.message;
}

/**
 * The interval as the field settles on it once the user leaves it: "10 Days" →
 * "10 days", "3w" → "3 weeks". Left exactly as typed when it does not parse,
 * so the user can see and correct what they wrote.
 */
export function normalisePlanInterval(interval: string): string {
  const parsed = parseAdvisedInterval(interval);
  return parsed.ok ? parsed.label : interval;
}

/**
 * Why the plan cannot be costed yet, or null when it can — in the order the
 * user should fix them. A plan name is never one of them: a package plan has
 * its picker, and a single-procedure plan is named from its lines.
 */
export function planCostBlocker(input: {
  items: Array<{ name: string; interval: string }>;
  needsGate: boolean;
  gateComplete: boolean;
}): string | null {
  const usable = input.items.filter((item) => item.name.trim());
  if (usable.length === 0) {
    return "Add at least one procedure";
  }
  const badInterval = usable.find((item) => planIntervalError(item.interval));
  if (badInterval) {
    return `Fix the interval on ${badInterval.name.trim()}`;
  }
  if (input.needsGate && !input.gateComplete) {
    return "Confirm all four injectables safety checks first";
  }
  return null;
}
