"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertOctagon, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getAppointmentGradings,
  getGradingTemplate,
  saveAppointmentGradings,
  type DiagnosisGrading,
  type GradingField,
  type GradingFieldKind,
  type GradingScore,
  type GradingTemplate,
} from "@/services/diagnosis-grading.service";
import {
  bandPhrase,
  buildGradedDiagnosisSentence,
  buildGradedExaminationNote,
  SCALE_MAX,
  scoreFor,
  setScore,
} from "../diagnosis-grading.helpers";
import { AutosaveIndicator } from "../AutosaveIndicator";
import { useDebouncedAutosave } from "../use-debounced-autosave";

/** A diagnosis added on the consultation, as the grading panel needs it. */
export interface GradableDiagnosis {
  id: string;
  code: string;
  description: string;
  category?: string | null;
  severeByDefinition?: boolean;
}

const KIND_LABELS: Record<GradingFieldKind, string> = {
  lesion: "Lesion type",
  location: "Location",
  associated: "Associated findings",
};

const KIND_ORDER: GradingFieldKind[] = ["lesion", "location", "associated"];

/**
 * The 0-N scale as clickable buttons. Clicking the current value again clears
 * it back to zero, so a mis-click does not force the doctor to hunt for "0".
 */
function ScaleRow({
  field,
  value,
  onChange,
}: {
  field: GradingField;
  value: number;
  onChange: (next: number) => void;
}) {
  const steps = Array.from({ length: field.max + 1 }, (_, index) => index);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
      <span className="min-w-[150px] flex-1 text-xs text-gray-700 dark:text-zinc-300">
        {field.field}
      </span>
      <div className="flex flex-wrap gap-1">
        {steps.map((step) => {
          const active = value === step;
          return (
            <button
              key={step}
              type="button"
              aria-pressed={active}
              aria-label={`${field.field}: ${step}`}
              onClick={() => onChange(active ? 0 : step)}
              className={`h-6 w-6 rounded text-[0.6875rem] font-medium transition-colors ${
                active
                  ? "bg-[var(--brand-primary)] text-white"
                  : step === 0
                    ? "bg-gray-100 text-gray-400 hover:bg-gray-200 dark:bg-zinc-800 dark:text-zinc-500"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              }`}
            >
              {step}
            </button>
          );
        })}
      </div>
      <span className="w-16 text-right text-[0.6875rem] text-gray-400 dark:text-zinc-500">
        {value > 0 ? bandPhrase(field.kind, value) : ""}
      </span>
    </div>
  );
}

function DiagnosisGradingCard({
  diagnosis,
  scores,
  onScoresChange,
}: {
  diagnosis: GradableDiagnosis;
  scores: GradingScore[];
  onScoresChange: (next: GradingScore[]) => void;
}) {
  const category = diagnosis.category;
  // One settled fetch per category (template `null` means it failed). Holding
  // the category alongside the result lets both `template` and `loading` be
  // derived below, so the effect never sets state synchronously — doing that
  // would cascade an extra render on every diagnosis change.
  const [fetched, setFetched] = useState<{
    category: string;
    template: GradingTemplate | null;
  } | null>(null);

  const isSettled = Boolean(category) && fetched?.category === category;
  const template = isSettled ? (fetched?.template ?? null) : null;
  const loading = Boolean(category) && !isSettled;

  useEffect(() => {
    if (!category) {
      return;
    }
    let cancelled = false;
    getGradingTemplate(category)
      .then((result) => {
        if (!cancelled) setFetched({ category, template: result });
      })
      .catch(() => {
        if (cancelled) return;
        toast.error(`Could not load grading for ${category}`);
        setFetched({ category, template: null });
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  const sentence = useMemo(
    () =>
      buildGradedDiagnosisSentence({
        description: diagnosis.description,
        severeByDefinition: diagnosis.severeByDefinition,
        scores,
      }),
    [diagnosis.description, diagnosis.severeByDefinition, scores],
  );

  const grouped = useMemo(() => {
    if (!template) return null;
    return KIND_ORDER.map((kind) => ({
      kind,
      fields: template.fields.filter((field) => field.kind === kind),
    })).filter((group) => group.fields.length > 0);
  }, [template]);

  return (
    <div className="rounded-md border border-gray-100 p-3 dark:border-zinc-800">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="text-sm font-medium text-gray-900 dark:text-white">
            {diagnosis.description}
          </span>
          <span className="ml-2 text-xs text-gray-400 dark:text-zinc-500">
            ({diagnosis.code})
          </span>
        </div>
        {diagnosis.category ? (
          <span className="rounded-full bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[0.625rem] font-medium text-[var(--brand-primary)]">
            {diagnosis.category}
          </span>
        ) : null}
      </div>

      {diagnosis.severeByDefinition ? (
        <div className="flex gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            Severe by definition — this diagnosis routes to an urgent referral
            regardless of grading. Scores are still recorded.
          </span>
        </div>
      ) : loading ? (
        <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          Loading grading fields…
        </p>
      ) : !diagnosis.category ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          No grading template for this diagnosis — it is outside the
          dermatology grading schema.
        </p>
      ) : grouped && grouped.length > 0 ? (
        <div className="space-y-3">
          {grouped.map((group) => (
            <div key={group.kind}>
              <p className="mb-1 text-[0.625rem] font-semibold tracking-wider text-gray-400 uppercase dark:text-zinc-500">
                {KIND_LABELS[group.kind]} (0–{SCALE_MAX[group.kind]})
              </p>
              <div className="divide-y divide-gray-50 dark:divide-zinc-800/60">
                {group.fields.map((field) => (
                  <ScaleRow
                    key={`${field.kind}:${field.field}`}
                    field={field}
                    value={scoreFor(scores, field.kind, field.field)}
                    onChange={(next) =>
                      onScoresChange(
                        setScore(scores, field.kind, field.field, next),
                      )
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          No grading fields configured for {diagnosis.category}.
        </p>
      )}

      {sentence ? (
        <p className="mt-3 rounded-md bg-gray-50 p-2 text-xs leading-relaxed text-gray-700 dark:bg-zinc-900/50 dark:text-zinc-300">
          {sentence}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The Diagnosis Grading section of the consultation.
 *
 * Clicking a grade updates the preview locally; saving sends the whole set to
 * the backend, which is authoritative for the stored sentence and hands back the
 * examination note the consultation writes into its Examination field.
 */
export function DiagnosisGradingPanel({
  appointmentId,
  diagnoses,
  onExaminationNote,
}: {
  appointmentId: string;
  diagnoses: GradableDiagnosis[];
  /** Called with the compiled note so the consultation can fill Examination. */
  onExaminationNote: (note: string) => void;
}) {
  const [scoresByDiagnosis, setScoresByDiagnosis] = useState<
    Record<string, GradingScore[]>
  >({});
  const [saving, setSaving] = useState(false);
  // What was graded before — on an earlier visit to this screen. Null until
  // it has loaded; auto-save waits for it, so a failed load never overwrites
  // the stored grading with an empty one.
  const [savedGradings, setSavedGradings] = useState<DiagnosisGrading[] | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    getAppointmentGradings(appointmentId)
      .then((gradings) => {
        if (!cancelled) setSavedGradings(gradings);
      })
      .catch(() => {
        // Left null: grading still works, it just is not auto-saved.
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  // The doctor's change if there is one, otherwise what was saved for the same
  // diagnosis (by code, else by name).
  const scoresFor = useCallback(
    (id: string) => {
      if (scoresByDiagnosis[id]) return scoresByDiagnosis[id];
      const diagnosis = diagnoses.find((item) => item.id === id);
      if (!diagnosis || !savedGradings) return [];
      const match = savedGradings.find((grading) =>
        grading.diagnosisCode && diagnosis.code
          ? grading.diagnosisCode === diagnosis.code
          : grading.diagnosisDescription.trim().toLowerCase() ===
            diagnosis.description.trim().toLowerCase(),
      );
      return match?.scores ?? [];
    },
    [diagnoses, savedGradings, scoresByDiagnosis],
  );

  const gradingPayload = () =>
    diagnoses.map((diagnosis) => ({
      diagnosisDescription: diagnosis.description,
      diagnosisCode: diagnosis.code || undefined,
      category: diagnosis.category ?? undefined,
      severeByDefinition: diagnosis.severeByDefinition,
      scores: scoresFor(diagnosis.id),
    }));

  // Saved on its own a moment after a change. Writing into Examination stays
  // a deliberate press: doing it on every save would add the note again each
  // time.
  const autosave = useDebouncedAutosave({
    signature: JSON.stringify(
      diagnoses.map((diagnosis) => [
        diagnosis.description,
        scoresFor(diagnosis.id),
      ]),
    ),
    enabled: savedGradings !== null && diagnoses.length > 0,
    paused: saving,
    delayMs: 1500,
    save: async () => {
      await saveAppointmentGradings(appointmentId, gradingPayload());
    },
  });

  const previewNote = useMemo(
    () =>
      buildGradedExaminationNote(
        diagnoses.map((diagnosis) => ({
          description: diagnosis.description,
          severeByDefinition: diagnosis.severeByDefinition,
          scores: scoresFor(diagnosis.id),
        })),
      ),
    [diagnoses, scoresFor],
  );

  const gradedCount = diagnoses.filter(
    (diagnosis) => scoresFor(diagnosis.id).length > 0,
  ).length;

  const save = async () => {
    setSaving(true);
    try {
      const result = await saveAppointmentGradings(
        appointmentId,
        gradingPayload(),
      );
      onExaminationNote(result.examinationNote);
      toast.success("Grading saved and written into Examination");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the grading",
      );
    } finally {
      setSaving(false);
    }
  };

  if (diagnoses.length === 0) {
    return (
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        Add a diagnosis first — grading fields load from the diagnosis&apos;s
        category.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {diagnoses.map((diagnosis) => (
        <DiagnosisGradingCard
          key={diagnosis.id}
          diagnosis={diagnosis}
          scores={scoresFor(diagnosis.id)}
          onScoresChange={(next) =>
            setScoresByDiagnosis((current) => ({
              ...current,
              [diagnosis.id]: next,
            }))
          }
        />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-zinc-800">
        <p className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          {gradedCount} of {diagnoses.length} graded
          <AutosaveIndicator status={autosave.status} error={autosave.error} />
        </p>
        <Button size="sm" onClick={save} disabled={saving} className="h-7 text-xs">
          {saving ? (
            <Loader2 className="mr-1.5 h-3 w-3 animate-spin" aria-hidden />
          ) : (
            <Sparkles className="mr-1.5 h-3 w-3" aria-hidden />
          )}
          Save &amp; write to Examination
        </Button>
      </div>

      {previewNote ? (
        <div>
          <p className="mb-1 text-[0.625rem] font-semibold tracking-wider text-gray-400 uppercase dark:text-zinc-500">
            Examination note preview
          </p>
          <p className="rounded-md border border-gray-100 bg-gray-50/60 p-2.5 text-xs leading-relaxed text-gray-700 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-300">
            {previewNote}
          </p>
        </div>
      ) : null}
    </div>
  );
}
