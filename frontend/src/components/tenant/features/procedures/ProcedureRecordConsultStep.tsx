"use client";

import { AlertTriangle, ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Chip,
  ChipRow,
  Field,
  NativeSelect,
  SectionCard,
  YesNo,
} from "./procedure-record-ui";
import {
  CONCERN_ZONES,
  FITZPATRICK_HINTS,
  FITZPATRICK_TYPES,
  GLOGAU_HINTS,
  GLOGAU_TYPES,
  SCREENING_QUESTIONS,
  positiveScreeningCautions,
  screeningAnsweredCount,
} from "./procedure-record-consult.helpers";

export interface ConsultFormState {
  concernZones: string[];
  patientExpectation: string;
  treatmentsTried: string;
  timelineDriver: string;
  fitzpatrickType: string;
  glogauType: string;
  attachedReports: string;
  areaFindings: string;
  screeningFlags: Record<string, boolean>;
}

/**
 * Step 02 — what the patient came in wanting, what skin is being treated, and
 * what in the history constrains the plan.
 *
 * The screening is the point of the step. Any Yes becomes a caution that is
 * carried onto the plan in step 4, so the estimate a patient signs carries the
 * reason a procedure was spaced, deferred or refused — rather than that reason
 * living only in the head of whoever asked the question.
 */
export function ProcedureRecordConsultStep({
  value,
  disabled,
  onChange,
  onBack,
  onContinue,
}: {
  value: ConsultFormState;
  disabled?: boolean;
  onChange: (patch: Partial<ConsultFormState>) => void;
  /** Each omitted when this user cannot open the step it leads to. */
  onBack?: () => void;
  onContinue?: () => void;
}) {
  const cautions = positiveScreeningCautions(value.screeningFlags);
  const answered = screeningAnsweredCount(value.screeningFlags);

  const toggleZone = (zone: string) =>
    onChange({
      concernZones: value.concernZones.includes(zone)
        ? value.concernZones.filter((item) => item !== zone)
        : [...value.concernZones, zone],
    });

  return (
    <div className="space-y-4">
      <SectionCard n="A" title="Concern & Goals">
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label="Areas of concern">
            <ChipRow>
              {CONCERN_ZONES.map((zone) => (
                <Chip
                  key={zone}
                  active={value.concernZones.includes(zone)}
                  disabled={disabled}
                  onClick={() => toggleZone(zone)}
                >
                  {zone}
                </Chip>
              ))}
            </ChipRow>
          </Field>
          {/* Quoted rather than summarised: "wants to look less tired" and
              "wants the tear trough filled" lead to different plans, and the
              second is the clinician's word, not the patient's. */}
          <Field label="Patient's expectation (in their own words)">
            <Textarea
              rows={4}
              placeholder="What the patient asked for, quoted…"
              value={value.patientExpectation}
              disabled={disabled}
              onChange={(event) =>
                onChange({ patientExpectation: event.target.value })
              }
            />
          </Field>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Treatments tried before">
            <Input
              placeholder="e.g. home retinol, one peel elsewhere in 2024"
              value={value.treatmentsTried}
              disabled={disabled}
              onChange={(event) =>
                onChange({ treatmentsTried: event.target.value })
              }
            />
          </Field>
          <Field label="Event / timeline driver">
            <Input
              placeholder="e.g. family wedding — 22 Nov 2026"
              value={value.timelineDriver}
              disabled={disabled}
              onChange={(event) =>
                onChange({ timelineDriver: event.target.value })
              }
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard n="B" title="Assessment">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Fitzpatrick type">
            <NativeSelect
              value={value.fitzpatrickType}
              disabled={disabled}
              placeholder="Not assessed"
              options={FITZPATRICK_TYPES.map((type) => ({
                value: type,
                label: `${type} — ${FITZPATRICK_HINTS[type]}`,
              }))}
              onChange={(next) => onChange({ fitzpatrickType: next })}
            />
          </Field>
          <Field label="Glogau photoageing">
            <NativeSelect
              value={value.glogauType}
              disabled={disabled}
              placeholder="Not assessed"
              options={GLOGAU_TYPES.map((type) => ({
                value: type,
                label: `${type} — ${GLOGAU_HINTS[type]}`,
              }))}
              onChange={(next) => onChange({ glogauType: next })}
            />
          </Field>
          <Field label="Attached reports">
            <Input
              placeholder="e.g. 3D skin analysis (10 May 26)"
              value={value.attachedReports}
              disabled={disabled}
              onChange={(event) =>
                onChange({ attachedReports: event.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Area-specific findings" className="mt-4">
          <Textarea
            rows={3}
            placeholder="Findings by area — texture, pigmentation grade, volume, active lesions…"
            value={value.areaFindings}
            disabled={disabled}
            onChange={(event) => onChange({ areaFindings: event.target.value })}
          />
        </Field>
      </SectionCard>

      <SectionCard
        n="C"
        title="Medical Screening"
        hint={`${answered} of ${SCREENING_QUESTIONS.length} answered`}
      >
        <div className="space-y-2">
          {SCREENING_QUESTIONS.map((item) => {
            const answer = value.screeningFlags[item.question];
            return (
              <div
                key={item.question}
                className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
              >
                <span className="text-sm text-foreground">{item.question}</span>
                <YesNo
                  value={answer}
                  disabled={disabled}
                  onChange={(next) => {
                    const flags = { ...value.screeningFlags };
                    // Cleared leaves the map entirely — a `false` sitting in it
                    // would read downstream as "asked, and the answer was No".
                    if (next === undefined) {
                      delete flags[item.question];
                    } else {
                      flags[item.question] = next;
                    }
                    onChange({ screeningFlags: flags });
                  }}
                />
              </div>
            );
          })}
        </div>

        {cautions.length > 0 ? (
          <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              {cautions.length} screening caution
              {cautions.length === 1 ? "" : "s"} — carried onto the plan
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-400">
              {cautions.map((caution) => (
                <li key={caution}>{caution}</li>
              ))}
            </ul>
          </div>
        ) : answered === SCREENING_QUESTIONS.length ? (
          <p className="mt-3 rounded-lg bg-muted/60 px-4 py-2.5 text-xs text-muted-foreground">
            Screening complete — nothing flagged.
          </p>
        ) : null}
      </SectionCard>

      <div className="flex justify-end gap-2">
        {onBack ? (
          <Button type="button" variant="outline" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Previous sessions
          </Button>
        ) : null}
        {onContinue ? (
          <Button type="button" onClick={onContinue}>
            Procedure record — today&apos;s sitting
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
