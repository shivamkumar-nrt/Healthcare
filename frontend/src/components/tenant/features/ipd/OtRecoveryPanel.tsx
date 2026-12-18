"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BedDouble, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ipdOtRecoveryService,
  RECOVERY_DESTINATIONS,
  type RecoveryDestination,
  type RecoveryStay,
} from "@/services/ipd-ot-recovery.service";
import {
  ALDRETE_DISCHARGE_MIN,
  ALDRETE_ITEMS,
  ALDRETE_TONE_CLASS,
  aldreteTone,
  bloodPressure,
  DESTINATION_LABELS,
  dischargeError,
  dischargeNeedsReason,
  emptyObservationForm,
  formAldreteTotal,
  formatStay,
  observationErrors,
  observationPayload,
  type AldreteKey,
  type ObservationForm,
} from "./recovery.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

function ScoreChip({ score, label }: { score: number | null; label?: string }) {
  return (
    <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${ALDRETE_TONE_CLASS[aldreteTone(score)]}`}>
      {label === "" ? "" : `${label ?? "Aldrete"} `}
      {score === null ? "not scored" : `${score}/10`}
    </span>
  );
}

/**
 * BR-08.4: the recovery room for one completed surgery. Receive the patient,
 * record observations (vitals and the modified Aldrete score) every 15
 * minutes, then discharge them to the ward, HDU or ICU. A score under 9 needs
 * a written reason to leave. Once discharged the record is final.
 */
export function OtRecoveryPanel({
  caseId,
  canRecord,
  onChanged,
}: {
  caseId: string;
  canRecord: boolean;
  onChanged?: () => void;
}) {
  const [stay, setStay] = useState<RecoveryStay | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [arrivalNote, setArrivalNote] = useState("");

  const load = useCallback(async () => {
    try {
      setStay(await ipdOtRecoveryService.forCase(caseId));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoaded(true);
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<RecoveryStay>, success: string) => {
    setBusy(true);
    try {
      setStay(await work());
      toast.success(success);
      onChanged?.();
      return true;
    } catch (error) {
      toast.error(errorText(error, "That did not work."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the recovery record...
      </p>
    );
  }
  if (failed && !stay) {
    return (
      <Button variant="outline" size="sm" onClick={() => void load()}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load the recovery record. Try again
      </Button>
    );
  }

  if (!stay) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-700 dark:text-zinc-300">The patient has not been received into recovery for this surgery.</p>
        {canRecord ? (
          <>
            <div>
              <Label className="mb-1.5 block text-xs">Handover from theatre (optional)</Label>
              <Textarea
                aria-label="Handover from theatre"
                className="min-h-14 text-sm"
                maxLength={1000}
                value={arrivalNote}
                onChange={(e) => setArrivalNote(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              disabled={busy}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() =>
                void run(
                  () => ipdOtRecoveryService.receive(caseId, arrivalNote.trim() ? { arrivalNote: arrivalNote.trim() } : {}),
                  "Patient received into recovery.",
                )
              }
            >
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <BedDouble className="mr-1 h-3.5 w-3.5" />}
              Receive into recovery
            </Button>
          </>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">Theatre staff receive the patient into recovery.</p>
        )}
      </div>
    );
  }

  const inRecovery = stay.status === "InRecovery";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
        <span
          className={`rounded-full border px-2 py-px text-[0.6875rem] ${
            inRecovery ? ALDRETE_TONE_CLASS.watch : ALDRETE_TONE_CLASS.good
          }`}
        >
          {inRecovery ? "In recovery" : "Left recovery"}
        </span>
        <ScoreChip score={stay.latestAldrete} label="Latest Aldrete" />
        <span>
          Arrived {when(stay.arrivedAt)} ({stay.receivedByName}) · {formatStay(stay.minutesInRecovery)} in recovery
        </span>
      </div>
      {stay.arrivalNote && <p className="text-xs text-gray-600 dark:text-zinc-400">Handover from theatre: {stay.arrivalNote}</p>}
      {inRecovery && stay.nextObservationDue && (
        <p
          className={`flex items-center gap-1.5 text-xs ${
            stay.observationOverdue ? "text-rose-600 dark:text-rose-400" : "text-gray-600 dark:text-zinc-400"
          }`}
        >
          {stay.observationOverdue && <AlertTriangle className="h-3.5 w-3.5" />}
          {stay.observationOverdue ? "Observations overdue since" : "Next observations due at"} {clock(stay.nextObservationDue)}
        </p>
      )}

      <ObservationTable stay={stay} />

      {inRecovery && canRecord && (
        <ObservationFormSection
          busy={busy}
          onSave={(form) => run(() => ipdOtRecoveryService.observe(stay.id, observationPayload(form)), "Observations recorded.")}
        />
      )}

      {inRecovery && canRecord && (
        <DischargeSection
          stay={stay}
          busy={busy}
          onDischarge={async (destination, handoverNote, overrideReason) => {
            const confirmed = await confirmAction({
              title: `Discharge ${stay.patientName} from recovery?`,
              description: `${DESTINATION_LABELS[destination]}. ${
                dischargeNeedsReason(stay)
                  ? `The Aldrete score is ${stay.latestAldrete ?? "not recorded"}, below ${ALDRETE_DISCHARGE_MIN}; your reason is kept on the record. `
                  : ""
              }The recovery record becomes final and cannot be edited.`,
              confirmLabel: "Discharge from recovery",
              cancelLabel: "Keep in recovery",
            });
            if (!confirmed) return;
            await run(
              () =>
                ipdOtRecoveryService.discharge(stay.id, {
                  destination,
                  ...(handoverNote.trim() ? { handoverNote: handoverNote.trim() } : {}),
                  ...(dischargeNeedsReason(stay) && overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
                }),
              "Patient discharged from recovery.",
            );
          }}
        />
      )}

      {!inRecovery && (
        <div className="space-y-1 rounded-lg border border-gray-200 p-3 text-sm dark:border-zinc-800">
          <p className="text-gray-900 dark:text-white">
            {stay.destination ? DESTINATION_LABELS[stay.destination] : "Discharged"}
            {stay.dischargedAt ? ` · ${when(stay.dischargedAt)}` : ""}
            {stay.dischargedByName ? ` · ${stay.dischargedByName}` : ""}
          </p>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            Left with an Aldrete score of {stay.dischargeAldrete ?? "-"}/10 after {formatStay(stay.minutesInRecovery)}.
          </p>
          {stay.overrideReason && (
            <p className="text-xs text-amber-700 dark:text-amber-400">Discharged below the threshold: {stay.overrideReason}</p>
          )}
          {stay.handoverNote && <p className="text-xs text-gray-600 dark:text-zinc-400">Handover: {stay.handoverNote}</p>}
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">This record is final.</p>
        </div>
      )}
    </div>
  );
}

function ObservationTable({ stay }: { stay: RecoveryStay }) {
  if (stay.observations.length === 0) {
    return <p className="text-xs text-gray-500 dark:text-zinc-400">No observations recorded yet.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <table className="w-full text-left text-xs">
        <thead className="bg-gray-50 text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className="px-2 py-1.5">Time</th>
            <th className="px-2 py-1.5">BP</th>
            <th className="px-2 py-1.5">Pulse</th>
            <th className="px-2 py-1.5">SpO2</th>
            <th className="px-2 py-1.5">RR</th>
            <th className="px-2 py-1.5">Temp</th>
            <th className="px-2 py-1.5">Pain</th>
            <th className="px-2 py-1.5">Nausea</th>
            <th className="px-2 py-1.5">Aldrete</th>
            <th className="px-2 py-1.5">By</th>
          </tr>
        </thead>
        <tbody>
          {[...stay.observations].reverse().map((o) => (
            <tr key={o.id} className="border-t border-gray-100 text-gray-900 dark:border-zinc-800 dark:text-white">
              <td className="px-2 py-1.5 whitespace-nowrap">{clock(o.recordedAt)}</td>
              <td className="px-2 py-1.5">{bloodPressure(o)}</td>
              <td className="px-2 py-1.5">{o.pulse ?? "-"}</td>
              <td className="px-2 py-1.5">{o.spo2 === null ? "-" : `${o.spo2}%`}</td>
              <td className="px-2 py-1.5">{o.respiratoryRate ?? "-"}</td>
              <td className="px-2 py-1.5">{o.temperature ?? "-"}</td>
              <td className="px-2 py-1.5">{o.painScore ?? "-"}</td>
              <td className="px-2 py-1.5">{o.nausea ? "Yes" : "No"}</td>
              <td className="px-2 py-1.5" title={o.notes ?? undefined}>
                <ScoreChip score={o.aldreteScore} label="" />
              </td>
              <td className="px-2 py-1.5">{o.recordedByName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const VITAL_FIELDS: { key: keyof ObservationForm; label: string; hint: string }[] = [
  { key: "systolic", label: "Systolic", hint: "mmHg" },
  { key: "diastolic", label: "Diastolic", hint: "mmHg" },
  { key: "pulse", label: "Pulse", hint: "/min" },
  { key: "spo2", label: "SpO2", hint: "%" },
  { key: "respiratoryRate", label: "Resp. rate", hint: "/min" },
  { key: "temperature", label: "Temp", hint: "°F" },
  { key: "painScore", label: "Pain", hint: "0-10" },
];

function ObservationFormSection({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (form: ObservationForm) => Promise<boolean>;
}) {
  const [form, setForm] = useState<ObservationForm>(emptyObservationForm);
  const [showErrors, setShowErrors] = useState(false);
  const errors = observationErrors(form);
  const total = formAldreteTotal(form);

  const setScore = (key: AldreteKey, value: string) =>
    setForm((current) => ({ ...current, scores: { ...current.scores, [key]: Number(value) } }));

  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-800" aria-label="Record observations">
      <div className="flex items-center justify-between">
        <h4 className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          RECORD OBSERVATIONS
        </h4>
        <ScoreChip score={total} label="Total" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {VITAL_FIELDS.map((field) => (
          <div key={field.key}>
            <Label className="mb-1 block text-[0.6875rem]">
              {field.label} <span className="text-gray-400">{field.hint}</span>
            </Label>
            <Input
              aria-label={field.label}
              inputMode="decimal"
              className="h-8 text-sm"
              value={String(form[field.key])}
              onChange={(e) => setForm((current) => ({ ...current, [field.key]: e.target.value }))}
            />
            {showErrors && errors[field.key] && <p className="mt-0.5 text-[0.6875rem] text-rose-600">{errors[field.key]}</p>}
          </div>
        ))}
        <label className="flex items-end gap-2 pb-1.5 text-xs text-gray-700 dark:text-zinc-300">
          <Checkbox checked={form.nausea} onCheckedChange={(checked) => setForm((current) => ({ ...current, nausea: checked === true }))} />
          Nausea or vomiting
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {ALDRETE_ITEMS.map((item) => (
          <div key={item.key}>
            <Label className="mb-1 block text-[0.6875rem]">{item.label}</Label>
            <Select value={form.scores[item.key] === null ? "" : String(form.scores[item.key])} onValueChange={(value) => setScore(item.key, value)}>
              <SelectTrigger aria-label={`Aldrete ${item.label}`} className="h-8 text-xs">
                <SelectValue placeholder="Score 0-2" />
              </SelectTrigger>
              <SelectContent>
                {item.levels.map((level, score) => (
                  <SelectItem key={score} value={String(score)}>
                    {score} · {level}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
      {showErrors && errors.aldrete && <p className="text-[0.6875rem] text-rose-600">{errors.aldrete}</p>}
      <div>
        <Label className="mb-1 block text-[0.6875rem]">Notes</Label>
        <Input aria-label="Observation notes" className="h-8 text-sm" maxLength={1000} value={form.notes} onChange={(e) => setForm((current) => ({ ...current, notes: e.target.value }))} />
      </div>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          if (Object.keys(errors).length > 0) {
            setShowErrors(true);
            return;
          }
          if (await onSave(form)) {
            setForm(emptyObservationForm());
            setShowErrors(false);
          }
        }}
      >
        {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
        Save observations
      </Button>
    </section>
  );
}

function DischargeSection({
  stay,
  busy,
  onDischarge,
}: {
  stay: RecoveryStay;
  busy: boolean;
  onDischarge: (destination: RecoveryDestination, handoverNote: string, overrideReason: string) => Promise<void>;
}) {
  const [destination, setDestination] = useState<RecoveryDestination>("Ward");
  const [handoverNote, setHandoverNote] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const needsReason = dischargeNeedsReason(stay);
  const problem = dischargeError(stay, overrideReason);

  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-800" aria-label="Discharge from recovery">
      <h4 className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
        DISCHARGE FROM RECOVERY
      </h4>
      <p className="text-xs text-gray-600 dark:text-zinc-400">
        {stay.meetsDischargeCriteria
          ? `The latest Aldrete score is ${stay.latestAldrete}/10: the patient meets the criteria to leave.`
          : `The patient leaves at an Aldrete score of ${ALDRETE_DISCHARGE_MIN} or more, from observations taken in the last 30 minutes.`}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="mb-1.5 block text-xs">Going to</Label>
          <Select value={destination} onValueChange={(value) => setDestination(value as RecoveryDestination)}>
            <SelectTrigger aria-label="Going to">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RECOVERY_DESTINATIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {DESTINATION_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Handover to the receiving team</Label>
          <Input aria-label="Handover note" className="text-sm" maxLength={2000} value={handoverNote} onChange={(e) => setHandoverNote(e.target.value)} />
        </div>
      </div>
      {needsReason && stay.observations.length > 0 && (
        <div>
          <Label className="mb-1.5 block text-xs">Why is the patient leaving below the threshold?</Label>
          <Textarea aria-label="Reason for leaving below the threshold" className="min-h-14 text-sm" maxLength={1000} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
        </div>
      )}
      {problem && <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{problem}</p>}
      <Button size="sm" variant="outline" disabled={busy || problem !== null} onClick={() => void onDischarge(destination, handoverNote, overrideReason)}>
        Discharge from recovery
      </Button>
    </section>
  );
}
