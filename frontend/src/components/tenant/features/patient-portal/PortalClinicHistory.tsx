"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { JourneyAiHistory } from "@/components/tenant/features/patients/journey/JourneyAiHistory";
import { journeyFontClass } from "@/components/tenant/features/patients/journey/journey-fonts";
import type { PatientPortalAdvisedPlan } from "@/services/patient-portal.service";
import {
  advisedPlanEstimate,
  advisedPlanStatusLabel,
  describeSittingInterval,
} from "./patient-health-record.helpers";

/**
 * Above Home's register on "All": the clinic's AI-generated history and the
 * plans the doctor advised — the two parts of the clinic's Patient Detail
 * that are not a card (the rail has those) or a register row (the feed has
 * those). Read-only: regenerating, advising and billing stay at the clinic.
 */
export function PortalClinicHistory() {
  const searchParams = useSearchParams();
  const { portalData, healthRecords } = usePatientPortalData();
  const tenantSlug = searchParams.get("tenantSlug");

  const record = useMemo(() => {
    const preferredId = portalData.clinics.find(
      (clinic) => clinic.slug === tenantSlug,
    )?.id;
    return (
      healthRecords.find((item) => item.tenantId === preferredId) ??
      healthRecords[0] ??
      null
    );
  }, [healthRecords, portalData.clinics, tenantSlug]);

  if (!record) {
    return null;
  }

  const currency =
    portalData.clinics.find((clinic) => clinic.id === record.tenantId)
      ?.currency || "INR";

  return (
    <div
      className={`journey-scope mb-3.5 text-[var(--journey-ink)] ${journeyFontClass} [&>section]:mb-3.5`}
    >
      <JourneyAiHistory
        patientId={record.journey.header.id}
        history={record.journey.aiHistory}
        // Patients cannot regenerate, and the source records live in the
        // register below rather than in the clinic's own register.
        onHistoryChange={() => undefined}
        onPointSelect={() => undefined}
      />
      <PortalAdvisedPlans plans={record.advisedPlans} currency={currency} />
    </div>
  );
}

/**
 * What the doctor advised, read-only: the plan, its sittings and the quoted
 * price. Revising, withdrawing and billing a plan happen at the clinic.
 */
function PortalAdvisedPlans({
  plans,
  currency,
}: {
  plans: PatientPortalAdvisedPlan[];
  currency: string;
}) {
  if (plans.length === 0) {
    return null;
  }
  const money = (amount: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);

  return (
    <section className="mb-4 rounded-[var(--journey-radius)] border border-[var(--journey-line)] bg-card px-[18px] py-4">
      <h3 className="journey-display text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
        Advised procedures &amp; packages
      </h3>
      <p className="mt-1 mb-3 text-[0.6875rem] text-[var(--journey-ink-soft)]">
        What your doctor advised. Speak to the clinic to book or pay for a
        plan.
      </p>
      <div className="flex flex-col gap-3">
        {plans.map((plan) => {
          const estimate = advisedPlanEstimate(plan);
          return (
            <article
              key={plan.id}
              className="rounded-[10px] border border-[var(--journey-line)] px-3.5 py-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[0.84375rem] font-semibold text-[var(--journey-ink)]">
                    {plan.name}
                  </p>
                  <p className="text-[0.6875rem] text-[var(--journey-ink-soft)]">
                    {[
                      plan.estimateNo,
                      plan.advisedByName,
                      plan.advisedOn ? `Advised ${plan.advisedOn}` : null,
                      plan.status === "ADVISED" && plan.validTill
                        ? `Valid till ${plan.validTill}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span className="rounded-full border border-[var(--journey-line)] bg-[var(--journey-plum-tint)] px-2 py-0.5 text-[0.65625rem] font-semibold text-[var(--journey-plum-dark)]">
                  {advisedPlanStatusLabel(plan.status)}
                </span>
              </div>
              <ul className="mt-2 divide-y divide-dashed divide-[var(--journey-line)]">
                {plan.items.map((item, index) => (
                  <li
                    key={`${item.name}-${index}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-1.5 text-[0.75rem]"
                  >
                    <span className="text-[var(--journey-ink)]">
                      {item.name}
                      {item.area ? (
                        <span className="text-[var(--journey-ink-soft)]">
                          {" "}
                          · {item.area}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[var(--journey-ink-soft)]">
                      {[
                        `${item.sessions} sitting${item.sessions === 1 ? "" : "s"}`,
                        describeSittingInterval(item),
                        `${money(item.rate)} each`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--journey-line)] pt-2 text-[0.75rem]">
                <span className="text-[var(--journey-ink-soft)]">
                  {estimate.discountPercent > 0
                    ? `Estimate after ${estimate.discountPercent}% discount, before tax`
                    : "Estimate before tax"}
                  {plan.invoiceNumber ? ` · Billed on ${plan.invoiceNumber}` : ""}
                </span>
                <b className="journey-mono font-semibold text-[var(--journey-ink)]">
                  {money(estimate.total)}
                </b>
              </div>
              {plan.note ? (
                <p className="mt-1.5 text-[0.71875rem] text-[var(--journey-ink-soft)]">
                  {plan.note}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
