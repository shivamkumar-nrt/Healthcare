import { z } from "zod";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  PACKAGE_VALIDITIES,
  PAYMENT_MODES,
  PAYMENT_PLANS,
  calculatePackagePlanTotals,
  formatRupees,
  type AdvisedPlanTotals,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import {
  packagePlanItems,
  packageValidityOption,
} from "@/components/tenant/features/procedures/procedure-record-package-plan";
import { packagePricingFromPackage } from "@/components/tenant/features/procedures/procedure-record-plan.helpers";
import type {
  AdvisedPlan,
  AdvisedPlanInput,
  AdvisedPlanItemInput,
  ConvertAdvisedPlanInput,
} from "@/services/patient-journey.service";
import {
  findPatientPackageFromTemplate,
  packageServiceDrafts,
  withPackageServices,
  type BookingServiceDraft,
} from "./reception-booking.helpers";

/**
 * Selling a procedure package from the booking wizard (QA A230).
 *
 * "Book" on a package opens the wizard on that package; a patient who has not
 * bought it could only be told so. This lets the desk sell it there — through
 * the clinic's one existing package sale, not a new one: a package is sold by
 * converting a package advised plan to billing, which raises the invoice (the
 * package price, with its GST) and writes the patient's package in one
 * transaction. So the sale is the same two calls the normal screens make:
 * advise the package as a plan (what the Procedure Record does when a package
 * is picked), then convert it ("Convert to billing" on the patient's advised
 * plans), with that dialog's payment plan, amount and mode. Pricing, tax,
 * approval rules and the invoice all stay the server's.
 */

/**
 * Advising the plan and converting it are separate rights, and the sale needs
 * both: by default a Director, Admin or Floor Manager holds the pair, while
 * Reception holds only convert and Doctors only create.
 */
export const PACKAGE_SALE_PERMISSIONS = [
  "tenant:patient.advised-plan:create",
  "tenant:patient.advised-plan:convert",
] as const;

export function canSellPackage(
  permissionSlugs: Set<string>,
  permissionsLoading: boolean,
): boolean {
  return (
    !permissionsLoading &&
    PACKAGE_SALE_PERMISSIONS.every((slug) =>
      hasPermissionSlug(permissionSlugs, slug),
    )
  );
}

/** The package as the sale needs it — `ProcedurePackage` fits as it is. */
export interface PackageSaleTemplate {
  id: string;
  code?: string | null;
  name: string;
  isActive: boolean;
  /** Days, as the package was saved; mapped to the plan's validity options. */
  validity: number | null;
  packagePrice: number;
  roomCharges: number;
  gstPercent: number;
  individualTotal: number;
  procedures: Array<{
    procedureId: string;
    name: string;
    baseCost: number;
    gstPercent?: number | null;
    count: number;
  }>;
}

/**
 * The patient's purchase of the package that still has a sitting to book.
 * A used-up one is no purchase to book from: it is the case for a new sale.
 */
export function bookablePurchaseOfPackage<
  T extends { procedurePackageId?: string | null; sittingsRemaining: number },
>(packages: T[], procedurePackageId: string): T | null {
  const bought = findPatientPackageFromTemplate(packages, procedurePackageId);
  return bought && bought.sittingsRemaining > 0 ? bought : null;
}

export type PackageSaleOffer =
  /** The booking was not started from a package. */
  | "none"
  /** The patient has a purchase of it with sittings left. */
  | "owned"
  /** The user may not sell it: the desk is told who can. */
  | "not-permitted"
  /** It cannot be sold from here (inactive, lists no procedures, not loaded). */
  | "unavailable"
  | "sell";

/** Whether the procedure panel offers "Sell this package". */
export function packageSaleOffer(input: {
  procedurePackageId: string;
  packages: Array<{
    procedurePackageId?: string | null;
    sittingsRemaining: number;
  }>;
  template: PackageSaleTemplate | null;
  canSell: boolean;
}): PackageSaleOffer {
  if (!input.procedurePackageId) return "none";
  if (bookablePurchaseOfPackage(input.packages, input.procedurePackageId)) {
    return "owned";
  }
  if (!input.canSell) return "not-permitted";
  const template = input.template;
  if (
    !template ||
    template.id !== input.procedurePackageId ||
    !template.isActive ||
    // A plan needs at least one line; the package's procedures are its lines.
    template.procedures.length === 0
  ) {
    return "unavailable";
  }
  return "sell";
}

/** What the desk is told when the patient has no purchase to book from. */
export function packageNotBoughtMessage(
  patientName: string,
  offer: PackageSaleOffer,
): string {
  const lead = `${patientName} has no active purchase of this package to book a sitting from.`;
  return offer === "not-permitted"
    ? `${lead} Selling it needs the advised-plan create and convert permissions — a Director, Admin or Floor Manager can sell it.`
    : lead;
}

/** The validity the package was saved with, as the plan's options word it. */
export function packageSaleValidity(template: PackageSaleTemplate): string {
  return packageValidityOption(template.validity) ?? PACKAGE_VALIDITIES[1];
}

/**
 * The plan's lines: one per procedure the package includes, with its sittings,
 * seeded exactly as the Procedure Record seeds a picked package. Only the
 * fields the API takes are sent; it reads injectable flags and GST from the
 * catalogue itself.
 */
export function packageSalePlanItems(
  template: PackageSaleTemplate,
): AdvisedPlanItemInput[] {
  return packagePlanItems(
    template.procedures.map((procedure) => ({
      procedureId: procedure.procedureId,
      procedureName: procedure.name,
      baseCost: procedure.baseCost,
      gstPercent: procedure.gstPercent,
      count: procedure.count,
    })),
    new Map(),
  ).map((seed) => ({
    procedureId: seed.procedureId,
    name: seed.name,
    sessions: Number(seed.sessions),
    rate: Number(seed.rate),
  }));
}

/**
 * The package plan the sale advises. Priced by the API from the package itself
 * (`procedurePackageId`), at the package's own price: a quick sale gives no
 * discount — that stays a decision made on the advised plan.
 */
export function packageSalePlanInput(
  template: PackageSaleTemplate,
  paymentPlan: string,
): AdvisedPlanInput {
  return {
    name: template.name.trim().slice(0, 200),
    planType: "PACKAGE",
    items: packageSalePlanItems(template),
    procedurePackageId: template.id,
    packageValidity: packageSaleValidity(template),
    discountPercent: 0,
    paymentPlan,
  };
}

export interface PackageSaleQuote extends AdvisedPlanTotals {
  sittings: number;
  validity: string;
}

/** What the sale will bill, worked out as the server will (package price + GST). */
export function packageSaleQuote(template: PackageSaleTemplate): PackageSaleQuote {
  return {
    ...calculatePackagePlanTotals(packagePricingFromPackage(template), 0),
    sittings: packageSalePlanItems(template).reduce(
      (total, item) => total + item.sessions,
      0,
    ),
    validity: packageSaleValidity(template),
  };
}

/** The amount "Convert to billing" suggests for a payment plan. */
export function suggestedSaleAmount(
  paymentPlan: string,
  payable: number,
  sittings: number,
): number {
  if (paymentPlan === "Full payment now") return payable;
  if (paymentPlan.startsWith("50%")) return Math.round(payable / 2);
  return Math.round(payable / Math.max(1, sittings));
}

/** The sale's own fields — those of "Convert to billing". */
export function packageSaleFormSchema(payable: number) {
  return z.object({
    paymentPlan: z.enum(PAYMENT_PLANS),
    paymentMode: z.enum(PAYMENT_MODES),
    amountNow: z
      .string()
      .trim()
      .min(1, "Enter the amount collected now (0 for none)")
      .refine(
        (value) => /^\d+(\.\d{1,2})?$/.test(value),
        "Enter an amount in rupees, up to two decimals",
      )
      .refine(
        (value) => Number(value) <= payable,
        `Cannot be more than the payable ${formatRupees(payable)}`,
      ),
  });
}

export type PackageSaleFormValues = z.infer<
  ReturnType<typeof packageSaleFormSchema>
>;

export function packageSaleDefaults(quote: PackageSaleQuote): PackageSaleFormValues {
  const paymentPlan = PAYMENT_PLANS[0];
  return {
    paymentPlan,
    paymentMode: "UPI",
    amountNow: String(
      suggestedSaleAmount(paymentPlan, quote.payable, quote.sittings),
    ),
  };
}

/** The form field a server refusal belongs to, if any. */
export function packageSaleErrorField(message: string): "amountNow" | null {
  return /amount/i.test(message) ? "amountNow" : null;
}

/**
 * A sale that did not go through. `planId` is the plan already advised when it
 * was the billing that failed, so a retry bills that plan instead of advising
 * the package a second time.
 */
export class PackageSaleError extends Error {
  readonly planId: string | null;

  constructor(message: string, planId: string | null) {
    super(message);
    this.name = "PackageSaleError";
    this.planId = planId;
  }
}

export interface PackageSaleApi {
  createPlan: (
    patientId: string,
    input: AdvisedPlanInput,
  ) => Promise<Pick<AdvisedPlan, "id" | "status" | "estimateNo">>;
  convertPlan: (
    patientId: string,
    planId: string,
    input: ConvertAdvisedPlanInput,
  ) => Promise<Pick<AdvisedPlan, "invoiceNumber" | "patientPackageId">>;
}

export interface PackageSaleResult {
  planId: string;
  invoiceNumber: string | null;
  /** The patient's new package: the one this booking's sitting comes from. */
  patientPackageId: string;
  amountNow: number;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Advises the package as a plan (unless one is already waiting), then bills it. */
export async function sellPackage(
  api: PackageSaleApi,
  input: {
    patientId: string;
    template: PackageSaleTemplate;
    form: PackageSaleFormValues;
    existingPlanId?: string | null;
  },
): Promise<PackageSaleResult> {
  let planId = input.existingPlanId ?? null;
  if (!planId) {
    let plan: Pick<AdvisedPlan, "id" | "status" | "estimateNo">;
    try {
      plan = await api.createPlan(
        input.patientId,
        packageSalePlanInput(input.template, input.form.paymentPlan),
      );
    } catch (error) {
      throw new PackageSaleError(
        messageOf(error, "Could not sell this package"),
        null,
      );
    }
    if (plan.status !== "ADVISED") {
      throw new PackageSaleError(
        `${plan.estimateNo} is waiting for a Director's approval and cannot be billed yet. Once approved, bill it from the patient's advised plans.`,
        plan.id,
      );
    }
    planId = plan.id;
  }

  const amountNow = Number(input.form.amountNow) || 0;
  let converted: Pick<AdvisedPlan, "invoiceNumber" | "patientPackageId">;
  try {
    converted = await api.convertPlan(input.patientId, planId, {
      amountNow,
      paymentMode: input.form.paymentMode,
      paymentPlan: input.form.paymentPlan,
    });
  } catch (error) {
    throw new PackageSaleError(
      messageOf(error, "Could not bill this package"),
      planId,
    );
  }
  if (!converted.patientPackageId) {
    throw new PackageSaleError(
      "The invoice was generated, but the new package did not come back. Reload the patient and pick it under From Active Package.",
      null,
    );
  }
  return {
    planId,
    invoiceNumber: converted.invoiceNumber,
    patientPackageId: converted.patientPackageId,
    amountNow,
  };
}

/**
 * The procedure panel with a purchase selected as the sitting's package —
 * what picking it under "From Active Package" does, extras kept.
 */
export function packageSittingPatch(
  services: BookingServiceDraft[],
  purchase: {
    id: string;
    procedures?: Array<{ procedureId: string; procedureName: string }>;
  },
): {
  source: "package";
  packageId: string;
  services: BookingServiceDraft[];
} {
  return {
    source: "package",
    packageId: purchase.id,
    services: withPackageServices(services, packageServiceDrafts(purchase)),
  };
}
