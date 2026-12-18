"use client";

import { cn } from "@/components/ui/utils";
import { Button } from "@/components/ui/button";
import type { StaffOnboardingValues } from "../staff-onboarding.schema";
import { summariseConsents } from "../staff-onboarding.schema";

interface Props {
  values: StaffOnboardingValues;
  fullName: string;
  branchName: string;
  consultationFee: string;
}

const initialsOf = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

/**
 * What a patient would see, rendered from the consents actually granted.
 *
 * Every line is gated on its own switch, so the panel doubles as a check that
 * the consent step does what the member expects — a field that is off here is
 * genuinely absent from the booking page.
 */
export function StaffWizardPreview({
  values,
  fullName,
  branchName,
  consultationFee,
}: Props) {
  const consents = values.consents;
  const tally = summariseConsents(values);

  const showName = Boolean(consents.display_name);
  const displayName = values.displayName?.trim() || fullName.trim();
  const publishedConditions = consents.conditions_treated
    ? values.conditionsTreated
    : [];
  const publishedLanguages = consents.languages
    ? values.consultationLanguages
    : [];

  return (
    <div className="flex flex-col gap-3.5">
      <section className="overflow-hidden rounded-[11px] border border-border bg-card">
        <header className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
            Patient view
          </span>
          <span className="ml-auto flex items-center gap-1.5 text-[10px] text-emerald-600 dark:text-emerald-400">
            <span className="size-1.5 rounded-full bg-current" />
            Live
          </span>
        </header>

        <div className="p-4">
          <div className="rounded-[10px] border border-border p-4">
            <div className="flex gap-3.5">
              <div
                className={cn(
                  "grid size-[58px] shrink-0 place-items-center rounded-full text-lg font-medium",
                  consents.photograph
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-[10px] text-muted-foreground",
                )}
              >
                {consents.photograph
                  ? initialsOf(displayName) || "—"
                  : "no photo"}
              </div>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-[15.5px] font-medium leading-[1.25]",
                    showName ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {showName ? displayName || "Your name" : "Name withheld"}
                </p>
                {consents.designation_qualifications &&
                values.professionalHeadline ? (
                  <p className="mt-0.5 text-[11.5px] leading-[1.4] text-muted-foreground">
                    {values.professionalHeadline}
                  </p>
                ) : null}
                <p className="mt-1 text-[11px] leading-[1.5] text-muted-foreground">
                  {consents.branch && branchName ? branchName : "Clinic"}
                  {consents.years_in_practice && values.yearsInPractice
                    ? ` · ${values.yearsInPractice} yrs`
                    : ""}
                </p>
              </div>
            </div>

            {consents.profile_summary && values.profileSummary ? (
              <div className="mt-3 border-t border-border pt-3">
                <h5 className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.13em] text-primary">
                  About
                </h5>
                <p className="text-[11.5px] leading-[1.55] text-muted-foreground [overflow-wrap:anywhere]">
                  {values.profileSummary}
                </p>
              </div>
            ) : null}

            {publishedConditions.length > 0 ? (
              <div className="mt-3 border-t border-border pt-3">
                <h5 className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.13em] text-primary">
                  Treats
                </h5>
                <div className="flex flex-wrap gap-1.5">
                  {publishedConditions.slice(0, 6).map((condition) => (
                    <span
                      key={condition}
                      className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] text-primary"
                    >
                      {condition}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {publishedLanguages.length > 0 ? (
              <p className="mt-2.5 text-[11px] text-muted-foreground">
                Speaks {publishedLanguages.join(", ")}
              </p>
            ) : null}

            <div className="mt-3.5 flex items-center gap-2.5">
              {consents.consultation_fee && consultationFee ? (
                <span className="font-mono text-xs text-muted-foreground">
                  ₹{consultationFee}
                </span>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled
                className="ml-auto h-auto px-3 py-1.5 text-xs"
              >
                {consents.live_availability
                  ? "See open slots"
                  : "Request a callback"}
              </Button>
            </div>
          </div>

          {!showName ? (
            <p className="mt-3 text-[11.5px] italic leading-[1.5] text-muted-foreground">
              Without the display name consent this member cannot hold a
              bookable profile and can be booked only by the front desk.
            </p>
          ) : null}
        </div>
      </section>

      <section className="rounded-[11px] border border-border bg-card px-4 py-3.5 text-[11.5px]">
        <h4 className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
          Consent summary
        </h4>
        <TallyLine label="Fields published" value={tally.published} tone="on" />
        <TallyLine label="Fields withheld" value={tally.withheld} tone="off" />
        <TallyLine
          label="Locked private"
          value={tally.lockedPrivate}
          tone="off"
        />
        <TallyLine
          label="Extra consents given"
          value={`${tally.extraGranted} of ${tally.extraTotal}`}
          tone={tally.extraGranted > 0 ? "on" : "off"}
        />
        <TallyLine
          label="Consent record"
          value={tally.recordLogged ? "Logged" : "Not signed"}
          tone={tally.recordLogged ? "on" : "off"}
        />
      </section>
    </div>
  );
}

function TallyLine({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: "on" | "off";
}) {
  return (
    <div className="flex justify-between border-b border-border py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <b
        className={cn(
          "font-mono font-medium",
          tone === "on"
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-muted-foreground",
        )}
      >
        {value}
      </b>
    </div>
  );
}
