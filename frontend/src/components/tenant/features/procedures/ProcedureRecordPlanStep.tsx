"use client";

import type { CSSProperties, ReactNode, RefObject } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/components/ui/utils";
import {
  advisedDiscountError,
  advisedPlanNeedsApproval,
  autoDiscountFor,
  discountCapFor,
  formatRupees,
  DIRECTOR_SPECIAL_DISCOUNT_REASON,
  DISCOUNT_REASONS,
  INJECTABLE_GATE_CHECKS,
  INTERVAL_OPTIONS,
  PACKAGE_VALIDITIES,
  PAYMENT_PLANS,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import { usePickerKeyboard } from "@/lib/use-picker-keyboard";
import {
  TenantDashboardContext,
  useTenantDashboardContext,
  type TenantDashboardContextValue,
} from "@/components/tenant/dashboard/tenant-dashboard-context";
import { RouteModalShellContext } from "@/components/tenant/dashboard/route-modal-shell";
import { RouteModal } from "@/components/tenant/features/calendar/RouteModal";
import { AddPackagePage } from "./AddPackagePage";
import {
  canPrefillPlanItems,
  packagePlanItems,
  packageValidityOption,
} from "./procedure-record-package-plan";
import {
  costPlanDraft,
  effectivePackagePricing,
  normalisePlanInterval,
  packagePricingFromPackage,
  planCostBlocker,
  planDisplayName,
  planIntervalError,
  type PlanPackagePricing,
  type PlanTax,
} from "./procedure-record-plan.helpers";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import { taxRateForMaster } from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import { Field, NativeSelect, SectionCard } from "./procedure-record-ui";
import { formatCurrencyAmount } from "@/lib/currency-format";
import type { BillingInvoice } from "@/services/billing.service";
import type { ProcedureRecordBookingContext } from "@/services/procedure-record.service";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Steps 04 and 05 — advising a procedure or package, and costing it.
 *
 * The plan is written against the real Advised Plans API, the same one the
 * patient record edits and converts to billing. Nothing about the injectables
 * gate, the discount threshold or the estimate numbering is re-implemented
 * here: this screen is a second way in to that module, not a second copy of it.
 */

/** A plan line while it is being typed — strings, so a half-typed rate holds. */
export interface PlanDraftItem {
  procedureId: string | null;
  name: string;
  area: string;
  sessions: string;
  interval: string;
  rate: string;
  catalogRate: number | null;
  gstPercent: number;
  taxTreatment: "exempt" | "taxable";
  /** From the catalogue only — a hand-typed line cannot raise the gate. */
  isInjectable: boolean;
}

export interface PlanDraft {
  planType: "SINGLE" | "PACKAGE";
  /** The package's name. A single-procedure plan is named from its lines. */
  name: string;
  /**
   * The saved package the plan was picked from, with its price. Set only by
   * picking one — typing a name nobody has saved clears it — and while set, a
   * package plan costs this rather than the sum of its lines.
   */
  packagePricing: PlanPackagePricing | null;
  packageValidity: string;
  note: string;
  items: PlanDraftItem[];
  discountPercent: string;
  discountReason: string;
  paymentPlan: string;
  /** GST picked on a package plan from GST & Taxes (04-11-2026). */
  planTax: PlanTax | null;
  gateChecked: boolean[];
}

export function emptyPlanDraft(): PlanDraft {
  return {
    planType: "PACKAGE",
    name: "",
    packagePricing: null,
    packageValidity: PACKAGE_VALIDITIES[1],
    note: "",
    items: [],
    // Opens on the default payment plan's discount (04-11-2026).
    discountPercent: autoDiscountFor(PAYMENT_PLANS[0], DISCOUNT_REASONS[0], "0"),
    discountReason: DISCOUNT_REASONS[0],
    paymentPlan: PAYMENT_PLANS[0],
    planTax: null,
    gateChecked: INJECTABLE_GATE_CHECKS.map(() => false),
  };
}

export function emptyPlanItem(): PlanDraftItem {
  return {
    procedureId: null,
    name: "",
    area: "",
    sessions: "1",
    interval: "—",
    rate: "0",
    catalogRate: null,
    gstPercent: 0,
    taxTreatment: "exempt",
    isInjectable: false,
  };
}

/** Lines with a name — blank rows a user added and abandoned are not a plan. */
export function usablePlanItems(draft: PlanDraft): PlanDraftItem[] {
  return draft.items.filter((item) => item.name.trim());
}

export function planNeedsGate(draft: PlanDraft): boolean {
  return usablePlanItems(draft).some((item) => item.isInjectable);
}

/** Package price when picked from a saved package, else the sum of the lines. */
export function planTotals(draft: PlanDraft) {
  return costPlanDraft(draft);
}

/** The name the plan is saved and printed under. */
export function planName(draft: PlanDraft): string {
  return planDisplayName({ ...draft, items: usablePlanItems(draft) });
}

/**
 * A package's price, broken down where the plan is written and where it is
 * costed: package price, room, GST, the final price in bold — and the included
 * services at their own prices struck through, with the saving, when the
 * package is the cheaper way to buy them.
 */
function PackagePriceBreakdown({
  pricing,
  className,
}: {
  pricing: PlanPackagePricing;
  className?: string;
}) {
  return (
    <div
      className={cn("w-full max-w-sm text-sm", className)}
      aria-label="Package price"
    >
      <div className="flex justify-between py-1">
        <span className="text-muted-foreground">Package price</span>
        <span className="font-mono">{formatRupees(pricing.packagePrice)}</span>
      </div>
      {/* Rooms are not charged any more (04-11-2026); only a plan saved
          before then still carries one in its price. */}
      {pricing.roomCharges > 0 ? (
        <div className="flex justify-between py-1">
          <span className="text-muted-foreground">Room charges</span>
          <span className="font-mono">{formatRupees(pricing.roomCharges)}</span>
        </div>
      ) : null}
      <div className="flex justify-between py-1 text-xs text-muted-foreground">
        <span>GST ({pricing.gstPercent}%)</span>
        <span className="font-mono">{formatRupees(pricing.gstAmount)}</span>
      </div>
      <div className="mt-1 flex justify-between border-t border-border pt-2 font-semibold">
        <span>Package final price</span>
        <span className="font-mono">{formatRupees(pricing.finalPrice)}</span>
      </div>
      {pricing.individualTotal > pricing.finalPrice ? (
        <div className="mt-1 flex justify-between text-xs">
          <span className="text-muted-foreground">
            Individually{" "}
            <span className="font-mono line-through">
              {formatRupees(pricing.individualTotal)}
            </span>
          </span>
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
            You save {formatRupees(pricing.savings)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 04 — Plan
// ---------------------------------------------------------------------------

export function ProcedureRecordPlanStep({
  draft,
  cautions,
  onChange,
  onBack,
  onContinue,
}: {
  draft: PlanDraft;
  /** Screening cautions from step 02, shown where the plan is being written. */
  cautions: string[];
  onChange: (patch: Partial<PlanDraft>) => void;
  /** Each omitted when this user cannot open the step it leads to. */
  onBack?: () => void;
  onContinue?: () => void;
}) {
  const needsGate = planNeedsGate(draft);
  const gateComplete = draft.gateChecked.every(Boolean);

  const patchItem = (index: number, changes: Partial<PlanDraftItem>) =>
    onChange({
      items: draft.items.map((item, i) =>
        i === index ? { ...item, ...changes } : item,
      ),
    });

  const costBlocker = planCostBlocker({
    items: draft.items,
    needsGate,
    gateComplete,
  });
  const canCost = costBlocker === null;
  // With the GST picked on the plan, if any (04-11-2026).
  const packagePricing = effectivePackagePricing(draft);

  return (
    <div className="space-y-4">
      <SectionCard
        n="4"
        title="Plan New Procedure / Package"
        hint="Written to the patient's advised plans"
      >
        <div className="inline-flex overflow-hidden rounded-lg border border-primary">
          {(["SINGLE", "PACKAGE"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => onChange({ planType: type })}
              className={cn(
                "px-6 py-2 text-[0.8125rem] font-semibold transition-colors",
                draft.planType === type
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-primary hover:bg-primary/5",
              )}
            >
              {type === "SINGLE" ? "Single Procedure" : "Package"}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {/* A single procedure has no name of its own to type: it is saved
              under the procedures on it ("Chemical Peel + MNRF"). */}
          {draft.planType === "PACKAGE" ? (
            <Field label="Package name">
              <PackagePicker
                value={draft.name}
                // A typed name is a package nobody has saved: it has no price
                // of its own, so the plan goes back to costing its lines.
                onChange={(name) => onChange({ name, packagePricing: null })}
                onPick={(picked) => onChange(picked)}
                canPrefill={canPrefillPlanItems(draft.items)}
              />
            </Field>
          ) : null}
          {draft.planType === "PACKAGE" ? (
            <Field label="Validity">
              <NativeSelect
                value={draft.packageValidity}
                placeholder="Select validity"
                options={PACKAGE_VALIDITIES.map((option) => ({
                  value: option,
                  label: option,
                }))}
                onChange={(value) => onChange({ packageValidity: value })}
              />
            </Field>
          ) : null}
          <Field
            label="Note"
            className={draft.planType === "SINGLE" ? "sm:col-span-3" : undefined}
          >
            <Input
              placeholder="e.g. sessions spaced to finish 2 weeks before the event"
              value={draft.note}
              onChange={(event) => onChange({ note: event.target.value })}
            />
          </Field>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                <th className="w-[32%] py-2 pr-2 font-medium">
                  Procedure (from Services catalogue)
                </th>
                <th className="py-2 pr-2 font-medium">Area</th>
                <th className="w-20 py-2 pr-2 font-medium">Sessions</th>
                <th className="w-32 py-2 pr-2 font-medium">Interval</th>
                <th className="w-32 py-2 pr-2 text-right font-medium">
                  Rate / session (₹)
                </th>
                <th className="w-10 py-2" />
              </tr>
            </thead>
            <tbody>
              {draft.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-4 text-center text-xs text-muted-foreground"
                  >
                    No procedures on this plan yet.
                  </td>
                </tr>
              ) : (
                draft.items.map((item, index) => (
                  <tr key={index} className="border-b border-border/60">
                    <td className="py-1.5 pr-2">
                      <CataloguePicker
                        value={item.name}
                        onPick={(picked) => patchItem(index, picked)}
                      />
                      {item.isInjectable ? (
                        <span className="mt-1 inline-block rounded-full bg-destructive/10 px-2 py-0.5 text-[0.625rem] font-medium text-destructive">
                          Injectable
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-2">
                      <Input
                        placeholder="e.g. Infraorbital"
                        value={item.area}
                        onChange={(event) =>
                          patchItem(index, { area: event.target.value })
                        }
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <Input
                        type="number"
                        min={1}
                        value={item.sessions}
                        onChange={(event) =>
                          patchItem(index, { sessions: event.target.value })
                        }
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <IntervalCombobox
                        value={item.interval}
                        onChange={(interval) => patchItem(index, { interval })}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      {packagePricing ? (
                        // Included in the package price, not charged on top:
                        // the service's own rate is shown only for reference.
                        <div className="flex h-9 flex-col items-end justify-center text-right leading-tight">
                          <span className="font-mono text-[0.6875rem] text-muted-foreground line-through">
                            {formatRupees(Number(item.rate) || 0)}
                          </span>
                          <span className="text-xs font-medium text-primary">
                            Included
                          </span>
                        </div>
                      ) : (
                        <>
                          <Input
                            type="number"
                            min={0}
                            className="text-right"
                            value={item.rate}
                            onChange={(event) =>
                              patchItem(index, { rate: event.target.value })
                            }
                          />
                          {item.catalogRate !== null &&
                          Number(item.rate) !== item.catalogRate ? (
                            <span className="mt-0.5 block text-right text-[0.625rem] text-muted-foreground">
                              catalogue {formatRupees(item.catalogRate)}
                            </span>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${item.name || "line"}`}
                        onClick={() =>
                          onChange({
                            items: draft.items.filter((_, i) => i !== index),
                          })
                        }
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => onChange({ items: [...draft.items, emptyPlanItem()] })}
        >
          <Plus className="mr-1 h-4 w-4" /> Add procedure
        </Button>

        {packagePricing ? (
          <PackagePriceBreakdown pricing={packagePricing} className="ml-auto mt-4" />
        ) : null}

        {cautions.length > 0 ? (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              Screening cautions carried from today&apos;s consultation
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-400">
              {cautions.map((caution) => (
                <li key={caution}>{caution}</li>
              ))}
            </ul>
            <p className="mt-2 text-[0.6875rem] text-amber-700/80 dark:text-amber-400/80">
              These are saved onto the plan and printed on the estimate.
            </p>
          </div>
        ) : null}

        {/* Raised by the catalogue's own injectable flag, and enforced again by
            the API — a plan with an injectable line is refused server-side
            without the four acknowledgements. */}
        {needsGate ? (
          <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3">
            <p className="mb-2 text-[0.8125rem] font-semibold text-destructive">
              Injectables safety gate — required before this plan can be costed
            </p>
            {INJECTABLE_GATE_CHECKS.map((check, index) => (
              <label
                key={check}
                className="mb-1.5 flex cursor-pointer items-start gap-2 text-xs text-destructive last:mb-0"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 shrink-0"
                  checked={draft.gateChecked[index]}
                  onChange={(event) =>
                    onChange({
                      gateChecked: draft.gateChecked.map((value, i) =>
                        i === index ? event.target.checked : value,
                      ),
                    })
                  }
                />
                <span>{check}</span>
              </label>
            ))}
          </div>
        ) : null}
      </SectionCard>

      <div className="flex justify-end gap-2">
        {onBack ? (
          <Button type="button" variant="outline" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Procedure record
          </Button>
        ) : null}
        {onContinue ? (
          <Button
            type="button"
            disabled={!canCost}
            title={costBlocker ?? undefined}
            onClick={onContinue}
          >
            Cost this plan
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 05 — Costs & printout
// ---------------------------------------------------------------------------

/**
 * What this sitting was booked for and where its bill stands.
 *
 * Costs used to show only the advised plan being typed in step 04, so a
 * patient who came for a procedure with no further plan read ₹0 — the booked
 * procedure and its extras were on the Procedure Record step and nowhere here.
 * Read-only on purpose: the sitting is billed on the visit's bill, and copying
 * it into the plan would bill it a second time when the plan is converted.
 */
export function ProcedureRecordSittingCosts({
  booking,
  visitBill,
  onCollectPayment,
  onCollectPackageBalance,
}: {
  booking: ProcedureRecordBookingContext;
  visitBill: BillingInvoice | null;
  /**
   * Opens the payment popup on the visit's bill — the same one the calendar's
   * ₹ button opens. Absent for roles that may not take money.
   */
  onCollectPayment?: () => void;
  /** Opens the payment popup on the package's own bill, for its balance. */
  onCollectPackageBalance?: () => void;
}) {
  // The visit's bill, or — booked without a consultation — the sitting's own.
  const bill = visitBill
    ? {
        invoiceNumber: visitBill.invoiceNumber ?? null,
        total: Number(visitBill.total) || 0,
        amountPaid: Number(visitBill.amountPaid) || 0,
        amountDue: Number(visitBill.amountDue) || 0,
      }
    : booking.ownBill;
  const due = bill ? bill.amountDue : null;
  const pkg = booking.packageBilling;
  const isFinalSitting =
    pkg !== null && pkg.sittingsCompleted >= pkg.sittingsPurchased;
  return (
    <SectionCard
      n="5"
      title="This sitting"
      hint={
        booking.includedInPackage
          ? "Procedure included in the patient's package"
          : "Booked today"
      }
    >
      <table className="w-full text-sm">
        <tbody>
          {booking.services.map((line, index) => (
            <tr key={`${line.name}-${index}`} className="border-b border-border">
              <td className="px-3 py-2">
                {line.name}
                {line.quantity > 1 ? ` × ${line.quantity}` : ""}
              </td>
              <td className="px-3 py-2 text-right">
                {index === 0 && booking.includedInPackage && line.amount <= 0
                  ? "Included in package"
                  : formatCurrencyAmount(line.amount)}
              </td>
            </tr>
          ))}
          <tr>
            <td className="px-3 py-2 font-medium">Sitting total</td>
            <td className="px-3 py-2 text-right font-medium">
              {formatCurrencyAmount(booking.total)}
            </td>
          </tr>
        </tbody>
      </table>
      {pkg ? (
        <div
          className={cn(
            "mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
            pkg.amountDue > 0
              ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30"
              : "border-border",
          )}
        >
          <div>
            <p className="font-medium">
              {pkg.packageName} · sitting{" "}
              {Math.min(pkg.sittingsCompleted, pkg.sittingsPurchased)} of{" "}
              {pkg.sittingsPurchased}
              {isFinalSitting ? " (final sitting)" : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Package {formatCurrencyAmount(pkg.total)}
              {pkg.invoiceNumber ? ` on ${pkg.invoiceNumber}` : ""} · paid{" "}
              {formatCurrencyAmount(pkg.amountPaid)} ·{" "}
              {pkg.amountDue > 0
                ? `${formatCurrencyAmount(pkg.amountDue)} balance due`
                : "fully paid"}
            </p>
          </div>
          {onCollectPackageBalance && pkg.invoiceId && pkg.amountDue > 0 ? (
            <Button type="button" size="sm" onClick={onCollectPackageBalance}>
              Collect package balance · {formatCurrencyAmount(pkg.amountDue)}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {bill
            ? `Billed on ${bill.invoiceNumber ?? "the visit bill"}${
                visitBill ? "" : " (its own bill)"
              } · total ${formatCurrencyAmount(bill.total)} · paid ${formatCurrencyAmount(
                bill.amountPaid,
              )} · ${
                due && due > 0
                  ? `${formatCurrencyAmount(due)} due`
                  : "nothing due"
              }`
            : booking.billingAppointmentId
              ? "The visit bill is raised when payment is first taken."
              : "Not linked to a bill yet."}

        </p>
        {onCollectPayment && (due === null || due > 0) ? (
          <Button type="button" size="sm" onClick={onCollectPayment}>
            Collect payment
            {due && due > 0 ? ` · ${formatCurrencyAmount(due)}` : ""}
          </Button>
        ) : null}
      </div>
    </SectionCard>
  );
}

export function ProcedureRecordCostsStep({
  booking = null,
  visitBill = null,
  onCollectPayment,
  onCollectPackageBalance,
  draft,
  cautions,
  saving,
  savedEstimateNo,
  onChange,
  onBack,
  onSave,
  onPrint,
}: {
  /** The sitting this record is for, shown above the plan estimate. */
  booking?: ProcedureRecordBookingContext | null;
  visitBill?: BillingInvoice | null;
  onCollectPayment?: () => void;
  onCollectPackageBalance?: () => void;
  draft: PlanDraft;
  cautions: string[];
  saving: boolean;
  /** Set once the plan has been written, so it is not saved twice by mistake. */
  savedEstimateNo: string | null;
  onChange: (patch: Partial<PlanDraft>) => void;
  /** Omitted when this user cannot open the Plan step. */
  onBack?: () => void;
  onSave: () => void;
  onPrint: () => void;
}) {
  const items = usablePlanItems(draft);
  const totals = planTotals(draft);
  const discountValue = Number(draft.discountPercent) || 0;
  const { rates: taxRates } = useTaxRates();
  // With the GST picked on the plan, if any (04-11-2026).
  const packagePricing = effectivePackagePricing(draft);
  // A package-priced plan's lines are not charged, so their rates cannot be an
  // override — only the discount can need the Director.
  const approvalWarning = advisedPlanNeedsApproval(
    packagePricing
      ? []
      : items.map((item) => ({
          rate: Number(item.rate) || 0,
          catalogRate: item.catalogRate,
        })),
    discountValue,
    { paymentPlan: draft.paymentPlan, discountReason: draft.discountReason },
  );
  // The discount a plan may carry depends on how the patient pays
  // (04-11-2026); past it only a Director-approved special may go.
  const discountCap = discountCapFor(draft.paymentPlan);
  const discountError = advisedDiscountError(
    discountValue,
    draft.paymentPlan,
    draft.discountReason,
  );

  return (
    <div className="space-y-4">
      {booking ? (
        <ProcedureRecordSittingCosts
          booking={booking}
          visitBill={visitBill}
          onCollectPayment={onCollectPayment}
          onCollectPackageBalance={onCollectPackageBalance}
        />


      ) : null}
      <SectionCard
        n={booking ? undefined : "5"}
        title={booking ? "Further treatment estimate" : "Costs & Printout"}

        hint={`${planName(draft)} · ${
          draft.planType === "PACKAGE" ? "Package" : "Single procedure"
        }`}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="bg-primary/5 text-left text-[0.6875rem] uppercase tracking-wide text-primary">
                <th className="px-3 py-2 font-medium">Procedure</th>
                <th className="px-3 py-2 font-medium">Area</th>
                <th className="px-3 py-2 text-right font-medium">Sessions</th>
                <th className="px-3 py-2 text-right font-medium">Rate (₹)</th>
                <th className="px-3 py-2 text-right font-medium">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={index} className="border-b border-border">
                  <td className="px-3 py-2">{item.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {item.area || "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {item.sessions}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {packagePricing ? (
                      <span className="text-muted-foreground line-through">
                        {(Number(item.rate) || 0).toLocaleString("en-IN")}
                      </span>
                    ) : (
                      (Number(item.rate) || 0).toLocaleString("en-IN")
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {packagePricing ? (
                      <span className="font-sans text-xs text-primary">
                        Included
                      </span>
                    ) : (
                      (
                        (Number(item.sessions) || 0) * (Number(item.rate) || 0)
                      ).toLocaleString("en-IN")
                    )}
                  </td>
                </tr>
              ))}
              {packagePricing ? (
                <>
                  <tr className="border-b border-border">
                    <td className="px-3 py-2 font-medium" colSpan={4}>
                      Package price
                      {packagePricing.packageCode ? (
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          {packagePricing.packageCode}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {packagePricing.packagePrice.toLocaleString("en-IN")}
                    </td>
                  </tr>
                  {/* Only a plan saved before rooms stopped being charged. */}
                  {packagePricing.roomCharges > 0 ? (
                    <tr className="border-b border-border">
                      <td className="px-3 py-2 font-medium" colSpan={4}>
                        Room charges
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {packagePricing.roomCharges.toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ) : null}
                </>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Field label="Discount %">
            <Input
              type="number"
              min={0}
              max={100}
              value={draft.discountPercent}
              onChange={(event) =>
                onChange({ discountPercent: event.target.value })
              }
            />
            <p
              className={cn(
                "mt-1 text-[0.6875rem]",
                discountError
                  ? "font-semibold text-destructive"
                  : discountValue > discountCap
                    ? "font-semibold text-amber-700 dark:text-amber-400"
                    : "text-muted-foreground",
              )}
            >
              {discountError
                ? discountError
                : discountValue > discountCap
                  ? `Above ${discountCap}% for this payment plan — the plan saves as provisional and the estimate prints "Pending Director approval".`
                  : `${discountCap}% applied for this payment plan (Full payment 25%, 50% now 15%, Per session 10%). Set 0 for no discount; more needs "${DIRECTOR_SPECIAL_DISCOUNT_REASON}".`}
            </p>
          </Field>
          <Field label="Discount reason">
            <NativeSelect
              value={draft.discountReason}
              placeholder="Select reason"
              options={DISCOUNT_REASONS.map((option) => ({
                value: option,
                label: option,
              }))}
              onChange={(value) =>
                onChange({
                  discountReason: value,
                  discountPercent: autoDiscountFor(
                    draft.paymentPlan,
                    value,
                    draft.discountPercent,
                  ),
                })
              }
            />
          </Field>
          <Field label="Payment plan">
            <NativeSelect
              value={draft.paymentPlan}
              placeholder="Select plan"
              options={PAYMENT_PLANS.map((option) => ({
                value: option,
                label: option,
              }))}
              onChange={(value) =>
                onChange({
                  paymentPlan: value,
                  discountPercent: autoDiscountFor(
                    value,
                    draft.discountReason,
                    draft.discountPercent,
                  ),
                })
              }
            />
          </Field>
          {/* A package carries no GST of its own; the plan selling it to the
              patient picks one from GST & Taxes (04-11-2026). */}
          {packagePricing ? (
            <Field label="GST">
              <TaxRateSelect
                rates={taxRates}
                ariaLabel="GST on this plan"
                value={
                  draft.planTax?.taxRateId ??
                  taxRateForMaster(taxRates, {
                    gstPercent: packagePricing.gstPercent,
                  })?.id ??
                  null
                }
                onPick={(rate) =>
                  onChange({
                    planTax: {
                      taxRateId: rate.id,
                      ratePercent: rate.ratePercent,
                      isExempt: rate.isExempt,
                    },
                  })
                }
              />
            </Field>
          ) : null}
        </div>

        <div className="mt-4 ml-auto w-full max-w-sm text-sm">
          <div className="flex justify-between py-1.5">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="font-mono">{formatRupees(totals.subtotal)}</span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-muted-foreground">
              Discount ({discountValue}%)
            </span>
            <span className="font-mono">
              – {formatRupees(totals.discountAmount)}
            </span>
          </div>
          {/* Shown per line by tax treatment, not as one blended rate: a plan
              can mix an exempt clinical procedure with a taxable aesthetic one. */}
          <div className="flex justify-between py-1.5 text-xs text-muted-foreground">
            <span>
              {packagePricing
                ? `GST (${packagePricing.gstPercent}%)`
                : "GST on taxable lines"}
            </span>
            <span className="font-mono">{formatRupees(totals.taxAmount)}</span>
          </div>
          <div className="mt-1.5 flex justify-between border-t-2 border-primary pt-2.5 text-base font-semibold text-primary">
            <span>Payable</span>
            <span className="font-mono">{formatRupees(totals.payable)}</span>
          </div>
          {packagePricing &&
          packagePricing.individualTotal > totals.payable ? (
            <div className="mt-1 flex justify-between text-xs">
              <span className="text-muted-foreground">
                Individually{" "}
                <span className="font-mono line-through">
                  {formatRupees(packagePricing.individualTotal)}
                </span>
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                You save{" "}
                {formatRupees(packagePricing.individualTotal - totals.payable)}
              </span>
            </div>
          ) : null}
        </div>

        {approvalWarning ? (
          <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            ⚠ {approvalWarning}
          </p>
        ) : null}

        {savedEstimateNo ? (
          <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            Saved as <span className="font-semibold">{savedEstimateNo}</span>.
            Further changes are made from the patient record, where a revision is
            versioned against a reason.
          </p>
        ) : null}
      </SectionCard>

      <div className="flex flex-wrap justify-end gap-2">
        {onBack ? (
          <Button type="button" variant="outline" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Edit plan
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={items.length === 0 || Boolean(discountError)}
          onClick={onPrint}
        >
          Print cost estimate
        </Button>
        <Button
          type="button"
          disabled={
            saving ||
            items.length === 0 ||
            Boolean(savedEstimateNo) ||
            Boolean(discountError)
          }
          onClick={onSave}
        >
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {savedEstimateNo ? "Plan saved" : "Save advised plan"}
        </Button>
      </div>

      {cautions.length > 0 ? (
        <p className="text-right text-[0.6875rem] text-muted-foreground">
          {cautions.length} screening caution{cautions.length === 1 ? "" : "s"}{" "}
          will be saved onto this plan.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Picker dropdown
// ---------------------------------------------------------------------------

/** How tall the list may get, and how much room it needs to open downwards. */
const MENU_MAX_HEIGHT = 224;
const MENU_GAP = 4;

/**
 * The list both pickers hang under their input.
 *
 * It is rendered into the body and placed from the input's own rect rather than
 * laid out inside the field, because every ancestor here clips: the plan table
 * scrolls horizontally — which makes the browser clip vertically too — and the
 * step card hides its overflow. A list positioned inside either one was being
 * drawn and then cut off at the row it belonged to, so typing a procedure name
 * looked like it had found nothing.
 */
function PickerMenu({
  anchorRef,
  children,
  id,
  label,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  /** Referenced by the field's `aria-controls`. */
  id: string;
  label: string;
}) {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  // Only the anchor's position feeds the placement, so a list that grows as
  // options arrive does not need re-measuring — scrolling and resizing do.
  useLayoutEffect(() => {
    const place = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const box = anchor.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - MENU_GAP;
      const above = box.top - MENU_GAP;
      const openUp = below < 160 && above > below;
      setStyle({
        left: box.left,
        width: box.width,
        maxHeight: Math.min(
          MENU_MAX_HEIGHT,
          Math.max(96, openUp ? above : below),
        ),
        ...(openUp
          ? { bottom: window.innerHeight - box.top + MENU_GAP }
          : { top: box.bottom + MENU_GAP }),
      });
    };

    place();
    // Capturing: the plan table and the page both scroll, and a scroll inside
    // either would otherwise leave the list behind at its old coordinates.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchorRef]);

  if (!style) return null;

  return createPortal(
    <ul
      id={id}
      role="listbox"
      aria-label={label}
      style={style}
      // `pointer-events-auto`: this record screen is also hosted in a modal,
      // and a Radix dialog turns pointer events off on the body around it — a
      // list left to inherit that would be visible and dead to the click.
      className="pointer-events-auto fixed z-50 overflow-auto rounded-md border border-border bg-popover shadow-md"
      // The same modal locks scrolling outside the dialog, which would leave
      // the list unable to scroll to its own last option, so the wheel is
      // applied here rather than left to the default the lock cancels.
      onWheel={(event) => {
        event.currentTarget.scrollTop += event.deltaY;
      }}
    >
      {children}
    </ul>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Interval
// ---------------------------------------------------------------------------

/** The presets offered under the interval field; anything else may be typed. */
const INTERVAL_PRESETS: readonly string[] = INTERVAL_OPTIONS;

/**
 * Time between sittings — pick a preset or type one ("10 days", "3 weeks",
 * "2 months"). It was a fixed dropdown, which could not say "10 days" at all.
 *
 * The typed text is held as is while the user types, and tidied to its
 * canonical form when they leave the field ("3w" → "3 weeks"). Text that is
 * not an interval stays as typed and is flagged, and the plan cannot be costed
 * until it is fixed — it is never silently saved as "no interval".
 */
function IntervalCombobox({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const listboxId = `interval-picker-${useId()}`;
  const error = planIntervalError(value);

  // The blur tidy-up runs a tick later, by when a preset may have been picked
  // and the plan re-rendered — so it reads the latest value and handler rather
  // than the ones it closed over, and never writes back a stale line.
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const pick = (option: string) => {
    onChange(option);
    setOpen(false);
  };

  const keyboard = usePickerKeyboard({
    open,
    setOpen,
    options: INTERVAL_PRESETS,
    selectable: true,
    onPick: pick,
    listboxId,
  });

  return (
    <div className="relative" ref={anchorRef}>
      <Input
        className={cn(
          "pr-7",
          error && "border-destructive focus-visible:ring-destructive/30",
        )}
        placeholder="e.g. 10 days"
        aria-label="Interval between sessions"
        aria-invalid={error ? true : undefined}
        title={error ?? undefined}
        {...keyboard.comboboxProps}
        value={value === "—" && open ? "" : value}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          keyboard.onKeyDown(event);
          // Enter on typed text, with no preset highlighted, settles it.
          if (event.key === "Enter" && keyboard.activeIndex < 0) {
            event.preventDefault();
            const tidy = normalisePlanInterval(value);
            if (tidy !== value) onChange(tidy);
            setOpen(false);
          }
        }}
        // Deferred so a click on a preset lands before the list closes.
        onBlur={() =>
          setTimeout(() => {
            setOpen(false);
            const current = latest.current;
            const tidy = normalisePlanInterval(current.value);
            if (tidy !== current.value) current.onChange(tidy);
          }, 150)
        }
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show interval presets"
        className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
      >
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {error ? (
        // Short, to fit the column; the full reason is the field's tooltip.
        <span className="mt-0.5 block text-[0.625rem] leading-tight text-destructive">
          Use days / weeks / months
        </span>
      ) : null}
      {open ? (
        <PickerMenu anchorRef={anchorRef} id={listboxId} label="Interval presets">
          {INTERVAL_PRESETS.map((option, index) => (
            <li key={option} role="presentation">
              <button
                type="button"
                id={keyboard.optionId(index)}
                role="option"
                aria-selected={index === keyboard.activeIndex}
                tabIndex={-1}
                className={cn(
                  "flex w-full px-3 py-1.5 text-left text-sm hover:bg-accent",
                  index === keyboard.activeIndex && "bg-accent",
                  option === value && "font-semibold",
                )}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => keyboard.setActiveIndex(index)}
                onClick={() => pick(option)}
              >
                {option === "—" ? "— (none)" : option}
              </button>
            </li>
          ))}
        </PickerMenu>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catalogue picker
// ---------------------------------------------------------------------------

interface CatalogueOption {
  procedureId: string;
  name: string;
  rate: number;
  gstPercent: number;
  taxTreatment: "exempt" | "taxable";
  isInjectable: boolean;
}

/**
 * Search the services catalogue. A line must come from here for the plan to
 * know it is an injectable — the safety gate keys off the catalogue's own flag,
 * so a hand-typed "Tear trough filler" is deliberately not enough to raise it,
 * and is priced as a free-text line the API treats as having no catalogue rate.
 */
function CataloguePicker({
  value,
  onPick,
}: {
  value: string;
  onPick: (patch: Partial<PlanDraftItem>) => void;
}) {
  const [query, setQuery] = useState(value);
  const [options, setOptions] = useState<CatalogueOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  const search = useCallback(async (term: string) => {
    const current = ++seq.current;
    setLoading(true);
    try {
      const response = await procedureCatalogService.listProcedures(
        { search: term || undefined, status: "Active" },
        { page: 1, pageSize: 10 },
        { field: "name", direction: "ASC" },
      );
      if (current !== seq.current) return;
      setOptions(
        response.data.map((row) => ({
          procedureId: row.id,
          name: row.name,
          rate: Number(row.baseCost) || 0,
          gstPercent: Number(row.gstPercent ?? 0),
          taxTreatment: Number(row.gstPercent ?? 0) > 0 ? "taxable" : "exempt",
          isInjectable: Boolean(row.isInjectable),
        })),
      );
    } catch {
      if (current === seq.current) setOptions([]);
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, []);

  // An empty query still searches: opening the field is the desk asking "what
  // does the catalogue have?", and it used to answer that with nothing until a
  // second character was typed.
  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => void search(query.trim()), 250);
    return () => clearTimeout(handle);
  }, [open, query, search]);

  const listboxId = `catalogue-picker-${useId()}`;

  // One path for the click and for Enter, so a keyboard pick fills the line
  // exactly as a mouse pick does — rate, tax treatment and injectable flag.
  const pickOption = (option: CatalogueOption) => {
    onPick({
      procedureId: option.procedureId,
      name: option.name,
      rate: String(option.rate),
      catalogRate: option.rate,
      gstPercent: option.gstPercent,
      taxTreatment: option.taxTreatment,
      isInjectable: option.isInjectable,
    });
    setQuery(option.name);
    setOpen(false);
  };

  const keyboard = usePickerKeyboard({
    open,
    setOpen,
    options,
    selectable: !loading,
    onPick: pickOption,
    listboxId,
  });

  return (
    <div className="relative" ref={anchorRef}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-8"
        placeholder="Search the catalogue…"
        aria-label="Procedure from the services catalogue"
        {...keyboard.comboboxProps}
        value={query}
        onFocus={() => setOpen(true)}
        onKeyDown={keyboard.onKeyDown}
        // A blur that fires before the option's click would close the list
        // first and swallow the pick, so the close is deferred one tick.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(event) => {
          setQuery(event.target.value);
          // Typing after a pick, or after Escape, must bring the matches back;
          // the list used to reopen only on focus.
          setOpen(true);
          // Typing over a catalogue pick makes it a free-text line again — the
          // injectable flag and catalogue rate belonged to the old service.
          onPick({
            name: event.target.value,
            procedureId: null,
            catalogRate: null,
            gstPercent: 0,
            taxTreatment: "exempt",
            isInjectable: false,
          });
        }}
      />
      {open ? (
        <PickerMenu
          anchorRef={anchorRef}
          id={listboxId}
          label="Catalogue procedures"
        >
          {loading ? (
            <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
              Searching…
            </li>
          ) : options.length === 0 ? (
            <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
              {query.trim()
                ? `No catalogue procedure matches “${query.trim()}”. It will be advised as typed.`
                : "No active procedures in the catalogue yet."}
            </li>
          ) : (
            options.map((option, index) => (
              <li key={option.procedureId} role="presentation">
                <button
                  type="button"
                  id={keyboard.optionId(index)}
                  role="option"
                  aria-selected={index === keyboard.activeIndex}
                  // Focus stays in the field; the highlight is announced through
                  // aria-activedescendant, so these never take a tab stop.
                  tabIndex={-1}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent",
                    index === keyboard.activeIndex && "bg-accent",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => keyboard.setActiveIndex(index)}
                  onClick={() => pickOption(option)}
                >
                  <span className="truncate">{option.name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {option.isInjectable ? "💉 " : ""}
                    {formatRupees(option.rate)}
                  </span>
                </button>
              </li>
            ))
          )}
        </PickerMenu>
      ) : null}
    </div>
  );
}

interface PackageOption {
  id: string;
  name: string;
  code: string;
  packagePrice: number;
  /** What the patient pays: package price + room + GST. */
  finalPrice: number;
  /** The included services at their own prices — shown struck through. */
  individualTotal: number;
  validityDays: number | null;
  sittings: number;
  procedures: Array<{
    procedureId: string;
    procedureName: string;
    baseCost: number;
    gstPercent?: number | null;
    count: number;
  }>;
  /** The breakdown the plan is costed from once this package is picked. */
  pricing: PlanPackagePricing;
}

/** A saved package as the picker lists it, and as it seeds the plan. */
function toPackageOption(row: ProcedurePackage): PackageOption {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    packagePrice: Number(row.packagePrice) || 0,
    finalPrice: Number(row.finalPrice) || 0,
    individualTotal: Number(row.individualTotal) || 0,
    // `mapPackage` renames the API's `validityDays` to `validity`.
    validityDays: typeof row.validity === "number" ? row.validity : null,
    sittings: (row.procedures ?? []).reduce(
      (total, procedure) => total + (Number(procedure.count) || 0),
      0,
    ),
    procedures: (row.procedures ?? []).map((procedure) => ({
      procedureId: procedure.procedureId,
      procedureName: procedure.name,
      baseCost: Number(procedure.baseCost) || 0,
      gstPercent: procedure.gstPercent ?? 0,
      count: Number(procedure.count) || 0,
    })),
    pricing: packagePricingFromPackage(row),
  };
}

/**
 * Names the plan from a package the clinic has already priced.
 *
 * The field stays a text box: a package nobody has saved yet is still typed in
 * and advised, which is how one-off plans are written. Picking a saved package
 * additionally fills the validity and, on a plan nobody has started, its lines
 * — otherwise the pick would name a package while leaving the desk to re-enter
 * the very procedures the package already defines.
 */
function PackagePicker({
  value,
  onChange,
  onPick,
  canPrefill,
}: {
  value: string;
  onChange: (name: string) => void;
  onPick: (patch: Partial<PlanDraft>) => void;
  canPrefill: boolean;
}) {
  const [query, setQuery] = useState(value);
  const [options, setOptions] = useState<PackageOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const { can } = useAuth();
  const canCreatePackage = can("procedure.packages", "create");
  const anchorRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const dashboard = useTenantDashboardContext();

  /*
   * `AddPackagePage` is a routed screen and navigates for its own endings —
   * Cancel returns to the packages list, a failed load bails to it. Opened from
   * here none of those are wanted: the plan is underneath and must still be
   * there afterwards, so every navigation out of that screen closes this dialog
   * instead. Same interception `useProcedureRouteModals` performs, narrowed to
   * the one screen this field opens.
   */
  const createDashboard = useMemo<TenantDashboardContextValue>(
    () => ({
      ...dashboard,
      navigateTo: () => setCreateOpen(false),
      goBack: () => setCreateOpen(false),
    }),
    [dashboard],
  );
  const createShell = useMemo(
    () => ({
      close: () => setCreateOpen(false),
      back: () => setCreateOpen(false),
      depth: 1,
    }),
    [],
  );

  useEffect(() => {
    setQuery(value);
  }, [value]);

  const search = useCallback(async (term: string) => {
    const current = ++seq.current;
    setLoading(true);
    try {
      const response = await procedurePackagesService.listPackages(
        { search: term || undefined, status: "Active" },
        { page: 1, pageSize: 10 },
        { field: "name", direction: "ASC" },
      );
      if (current !== seq.current) return;
      setOptions(response.data.map(toPackageOption));
    } catch {
      if (current === seq.current) setOptions([]);
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, []);

  // Unlike the procedure catalogue, an empty query still searches: a clinic has
  // a handful of packages, and "which packages do we sell?" is the question
  // this field is opened to answer.
  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => void search(query.trim()), 250);
    return () => clearTimeout(handle);
  }, [open, query, search]);

  /**
   * Selects the package that was just built, so the plan is left holding it.
   *
   * Read back rather than assembled from what was submitted: the saved record
   * is what carries the code, the priced total and the procedures as the server
   * stored them, and `applyPackage` already knows how to seed a plan from that
   * shape. A package that cannot be read back still names the plan — it exists
   * either way, and losing the name as well would be the worse failure.
   */
  const applyCreatedPackage = async (packageId: string) => {
    setCreateOpen(false);
    try {
      const saved = await procedurePackagesService.getPackageById(packageId);
      await applyPackage(toPackageOption(saved));
    } catch {
      toast.error(
        "Package created, but it could not be read back — select it from the list to fill the plan.",
      );
    }
  };

  const applyPackage = async (option: PackageOption) => {
    setQuery(option.name);
    setOpen(false);

    // The package's own price comes with it: from here the plan costs the
    // package (package + room + GST), not the services it includes.
    const patch: Partial<PlanDraft> = {
      name: option.name,
      packagePricing: option.pricing,
    };
    const validity = packageValidityOption(option.validityDays);
    if (validity) {
      patch.packageValidity = validity;
    }

    if (!canPrefill || option.procedures.length === 0) {
      onPick(patch);
      return;
    }

    // The package payload does not carry `isInjectable`, and that flag arms the
    // injectables gate. Rather than default it to false — which would disarm
    // the gate for a package containing a filler — every procedure is resolved
    // from the catalogue first, and the lines are skipped altogether if any
    // lookup fails. The name and validity still land either way.
    setPicking(true);
    try {
      const details = await Promise.all(
        option.procedures.map((procedure) =>
          procedureCatalogService.getProcedureById(procedure.procedureId),
        ),
      );
      const injectableByProcedureId = new Map(
        details.map((detail) => [detail.id, Boolean(detail.isInjectable)]),
      );
      patch.items = packagePlanItems(
        option.procedures,
        injectableByProcedureId,
      ).map((seed) => ({ ...emptyPlanItem(), ...seed }));
    } catch {
      toast.error(
        "Package added by name only — its procedures could not be read from the catalogue.",
      );
    } finally {
      setPicking(false);
      onPick(patch);
    }
  };

  const listboxId = `package-picker-${useId()}`;

  const keyboard = usePickerKeyboard({
    open,
    setOpen,
    options,
    selectable: !loading && !picking,
    onPick: (option: PackageOption) => void applyPackage(option),
    listboxId,
  });

  return (
    <div className="relative" ref={anchorRef}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-8 pr-9"
        placeholder="Search saved packages, or type a new name…"
        aria-label="Package name"
        {...keyboard.comboboxProps}
        value={query}
        onFocus={() => setOpen(true)}
        onKeyDown={keyboard.onKeyDown}
        // A blur that fires before the option's click would close the list
        // first and swallow the pick, so the close is deferred one tick.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange(event.target.value);
          // Typing after a pick, or after Escape, must bring the matches back.
          setOpen(true);
        }}
      />
      {/*
        Building the package the plan needs, without leaving the plan.
        A package that does not exist yet is a normal thing to hit here — the
        desk is pricing a course of sittings for the first time — and sending
        them to Procedure Master to make it would lose the consultation they
        are in the middle of. `onMouseDown` is prevented so opening this does
        not blur the field first and close the list out from under it.
      */}
      {canCreatePackage ? (
        <button
          type="button"
          title="Create a new package"
          aria-label="Create a new package"
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setOpen(false);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
        </button>
      ) : null}
      {createOpen ? (
        <RouteModal
          open
          onOpenChange={(next) => {
            if (!next) setCreateOpen(false);
          }}
          /*
            The real route for this screen, which is what RouteModal checks the
            caller's permissions against — a user who may not create packages
            is refused here exactly as they would be at the URL.
          */
          path="/procedure-master/packages/add"
          title="New Package"
          size="wide"
        >
          <RouteModalShellContext.Provider value={createShell}>
            <TenantDashboardContext.Provider value={createDashboard}>
              <AddPackagePage
                initialName={query.trim() || undefined}
                onCreated={(packageId) => void applyCreatedPackage(packageId)}
              />
            </TenantDashboardContext.Provider>
          </RouteModalShellContext.Provider>
        </RouteModal>
      ) : null}
      {open ? (
        <PickerMenu anchorRef={anchorRef} id={listboxId} label="Saved packages">
          {loading || picking ? (
            <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
              {picking ? "Loading package…" : "Searching…"}
            </li>
          ) : options.length === 0 ? (
            <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
              {query.trim()
                ? `No saved package matches “${query.trim()}”. It will be advised as typed.`
                : "No packages saved yet. Type a name to advise one."}
            </li>
          ) : (
            options.map((option, index) => (
              <li key={option.id} role="presentation">
                <button
                  type="button"
                  id={keyboard.optionId(index)}
                  role="option"
                  aria-selected={index === keyboard.activeIndex}
                  tabIndex={-1}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent",
                    index === keyboard.activeIndex && "bg-accent",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => keyboard.setActiveIndex(index)}
                  onClick={() => void applyPackage(option)}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{option.name}</span>
                    <span className="block truncate text-[0.6875rem] text-muted-foreground">
                      {option.code}
                      {option.sittings > 0
                        ? ` · ${option.sittings} sitting${
                            option.sittings === 1 ? "" : "s"
                          }`
                        : ""}
                    </span>
                  </span>
                  {/* The package's final price (package + room + GST); the
                      services' own total struck through beside it. */}
                  <span className="flex shrink-0 items-baseline gap-1.5 font-mono text-xs text-muted-foreground">
                    {option.individualTotal > option.finalPrice ? (
                      <span className="text-[0.6875rem] line-through opacity-70">
                        {formatRupees(option.individualTotal)}
                      </span>
                    ) : null}
                    <span>{formatRupees(option.finalPrice)}</span>
                  </span>
                </button>
              </li>
            ))
          )}
        </PickerMenu>
      ) : null}
    </div>
  );
}
