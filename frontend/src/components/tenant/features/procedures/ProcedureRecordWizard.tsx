"use client";

import { AlertTriangle, Check, Package, ShieldCheck } from "lucide-react";
import { cn } from "@/components/ui/utils";
import { normalizeAssetUrl } from "@/lib/asset-url";
import type { JourneySidebar, JourneyHeader } from "@/services/patient-journey.service";

/**
 * The five steps an aesthetic sitting is documented across, and the patient
 * banner that sits above them.
 *
 * The steps are a route through work already in the system, not a form that
 * must be completed front to back: a clinician writing up yesterday's sitting
 * opens step 3 directly, and the nav lets them. What the order buys is that
 * "what happened last time" and "is this safe" are one click from the record
 * rather than in a different module.
 */

export const WIZARD_STEPS = [
  { id: "sessions", n: "01", title: "Previous Sessions" },
  { id: "consult", n: "02", title: "Today's Consultation" },
  { id: "record", n: "03", title: "Procedure Record" },
  { id: "plan", n: "04", title: "Plan Procedure / Package" },
  { id: "costs", n: "05", title: "Costs & Printout" },
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

/**
 * The permission that shows each step (28-10-2026). Holding it only opens the
 * step; what may be changed there is still decided by the record, sign-off,
 * advised-plan and billing permissions.
 */
export const WIZARD_STEP_PERMISSIONS: Record<WizardStepId, string> = {
  sessions: "tenant:procedure.record:sessions",
  consult: "tenant:procedure.record:consultation",
  record: "tenant:procedure.record:record",
  plan: "tenant:procedure.record:plan",
  costs: "tenant:procedure.record:costs",
};

/**
 * Whether a `?step=` value names a real step. A deep link is user-controlled
 * input, so an unrecognised value falls back to step 01 rather than putting the
 * wizard into a state that renders nothing.
 */
export function isWizardStep(value: string): value is WizardStepId {
  return WIZARD_STEPS.some((step) => step.id === value);
}

export function ProcedureRecordSteps({
  active,
  disabled,
  available,
  onChange,
}: {
  active: WizardStepId;
  disabled?: boolean;
  /**
   * The steps this user can actually complete. A therapist who cannot advise a
   * plan is not shown one — a step that ends in a 403 on save reads as a broken
   * screen, and the work of filling it in is lost either way.
   */
  available?: readonly WizardStepId[];
  onChange: (step: WizardStepId) => void;
}) {
  const steps = available
    ? WIZARD_STEPS.filter((step) => available.includes(step.id))
    : WIZARD_STEPS;
  // Position within the *shown* steps, so a hidden one does not leave a gap in
  // what is marked done. The printed numbers stay the canonical 01–05.
  const activeIndex = steps.findIndex((step) => step.id === active);

  return (
    <nav
      aria-label="Procedure record steps"
      className="mb-4 grid gap-1.5 sm:grid-cols-3 lg:grid-cols-5"
    >
      {steps.map((step, index) => {
        const isActive = step.id === active;
        const isDone = index < activeIndex;
        return (
          <button
            key={step.id}
            type="button"
            disabled={disabled}
            aria-current={isActive ? "step" : undefined}
            onClick={() => onChange(step.id)}
            className={cn(
              "rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              isActive
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:border-primary hover:bg-primary/5",
              isDone && !isActive ? "border-primary/40" : "",
            )}
          >
            <span
              className={cn(
                "flex items-center gap-1 font-mono text-[0.6875rem]",
                isActive ? "text-primary-foreground/75" : "text-muted-foreground",
              )}
            >
              {step.n}
              {isDone && !isActive ? (
                <Check className="h-3 w-3 text-primary" aria-label="visited" />
              ) : null}
            </span>
            <span className="mt-0.5 block text-[0.8125rem] font-semibold">
              {step.title}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Allergies, the package being worked through, and what the patient has agreed
 * to be contacted on — the three things that change what may be done today and
 * that nobody should have to leave the screen to find.
 */
export function ProcedureRecordPatientBar({
  header,
  sidebar,
  fallbackName,
}: {
  header: JourneyHeader | null;
  sidebar: JourneySidebar | null;
  fallbackName: string;
}) {
  const name = header?.fullName ?? fallbackName;
  const allergies = sidebar?.allergies ?? [];
  const activePackage = sidebar?.activePackage ?? null;
  const consent = header?.consent ?? null;

  const meta = [
    header?.uhid,
    header?.age != null ? `${header.age} yrs` : null,
    header?.gender,
    header?.phone,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-sm font-semibold text-primary">
        {initials(name) || "—"}
        {/* The patient's own photo over the initials, as on the Journey
            header; if it cannot load, the initials underneath still show. */}
        {header?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={normalizeAssetUrl(header.avatar)}
            alt={name}
            className="absolute inset-0 h-full w-full object-cover"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : null}
      </span>
      <div className="mr-2">
        <div className="text-sm font-semibold text-foreground">{name}</div>
        {meta ? (
          <div className="font-mono text-[0.6875rem] text-muted-foreground">
            {meta}
          </div>
        ) : null}
      </div>

      {/* Allergies read as a warning or not at all. A quiet grey "None recorded"
          beside a red one is the difference between checked and not checked. */}
      {allergies.length > 0 ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-[0.6875rem] font-medium text-destructive">
          <AlertTriangle className="h-3 w-3" aria-hidden />
          Allergy: {allergies.join(", ")}
        </span>
      ) : (
        <span className="rounded-full bg-muted px-3 py-1 text-[0.6875rem] text-muted-foreground">
          No allergies recorded
        </span>
      )}

      {activePackage ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[0.6875rem] font-medium text-primary">
          <Package className="h-3 w-3" aria-hidden />
          {activePackage.packageName} ({activePackage.sittingsCompleted} of{" "}
          {activePackage.sittingsPurchased} done)
          {activePackage.nextDueDate ? ` · next ${activePackage.nextDueDate}` : ""}
        </span>
      ) : null}

      {consent ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[0.6875rem] font-medium text-accent-foreground">
          <ShieldCheck className="h-3 w-3" aria-hidden />
          Consent: WhatsApp {consent.whatsapp ? "✓" : "✕"} · Promotional{" "}
          {consent.promotional ? "✓" : "✕"}
        </span>
      ) : null}
    </div>
  );
}
