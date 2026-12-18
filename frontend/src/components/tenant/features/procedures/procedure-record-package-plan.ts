import { PACKAGE_VALIDITIES } from "@/components/tenant/features/patients/journey/journey.helpers";

/**
 * Turning a saved package into an advised plan.
 *
 * The Package tab used to take a free-typed name, so a package the clinic had
 * already priced in Procedures → Packages had to be re-entered line by line and
 * the plan carried no link back to it. Picking one now fills the plan from the
 * saved definition, while a name nobody has a package for is still accepted as
 * typed.
 *
 * These are deliberately plain functions over plain shapes: the plan line type
 * lives in the step component, which the test runner cannot load, so the seeds
 * produced here are spread over `emptyPlanItem()` by the caller instead of
 * being built here. That keeps the arithmetic under test.
 */

export interface PackagePlanProcedure {
  procedureId: string;
  procedureName: string;
  baseCost: number;
  gstPercent?: number | null;
  /** Sittings the package includes for this procedure. */
  count: number;
}

/** The fields a package decides; everything else keeps its plan-line default. */
export interface PackagePlanItemSeed {
  procedureId: string;
  name: string;
  sessions: string;
  rate: string;
  catalogRate: number;
  gstPercent: number;
  taxTreatment: "exempt" | "taxable";
  isInjectable: boolean;
}

/**
 * Maps a package's stored validity to the option the plan's dropdown offers.
 *
 * Returns null when it matches none of them — a 45-day package must not be
 * silently rounded up to "3 months", because validity is what the patient is
 * later held to.
 */
export function packageValidityOption(
  validityDays: number | null | undefined,
): string | null {
  if (typeof validityDays !== "number" || !Number.isFinite(validityDays)) {
    return null;
  }

  const byDays = new Map<number, string>([
    [90, "3 months"],
    [180, "6 months"],
    [365, "12 months"],
  ]);

  const matched = byDays.get(validityDays);
  return matched &&
    (PACKAGE_VALIDITIES as readonly string[]).includes(matched)
    ? matched
    : null;
}

/**
 * One plan line per procedure in the package.
 *
 * `isInjectable` is not carried by the package payload, so it is supplied by the
 * caller from the catalogue. It gates the injectables safety check, and a line
 * claiming `false` without having asked the catalogue would quietly disarm it —
 * so the caller resolves every procedure or prefills nothing at all.
 */
export function packagePlanItems(
  procedures: PackagePlanProcedure[],
  injectableByProcedureId: Map<string, boolean>,
): PackagePlanItemSeed[] {
  return procedures.map((procedure) => {
    const gstPercent = Number(procedure.gstPercent ?? 0) || 0;
    const rate = Number(procedure.baseCost) || 0;
    const sittings = Math.trunc(Number(procedure.count));

    return {
      procedureId: procedure.procedureId,
      name: procedure.procedureName,
      sessions: String(Number.isFinite(sittings) ? Math.max(1, sittings) : 1),
      rate: String(rate),
      catalogRate: rate,
      gstPercent,
      taxTreatment: gstPercent > 0 ? "taxable" : "exempt",
      isInjectable: injectableByProcedureId.get(procedure.procedureId) ?? false,
    };
  });
}

/**
 * Whether picking a package may write over the lines already on screen.
 *
 * Only a plan nobody has started is replaced. Someone who has typed their own
 * lines and then picks a package to name it keeps their work — the name and
 * validity still come across.
 */
export function canPrefillPlanItems(items: Array<{ name: string }>): boolean {
  return items.every((item) => !item.name.trim());
}
