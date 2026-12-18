"use client";

import { useCallback, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, Mic, Search, Square } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ipdAiService,
  type AiInstructionLine,
  type AiMedicineLine,
  type AiDischargeResult,
  type AiHandoverResult,
  type AiNursingResult,
  type AiOrdersResult,
  type IpdAiDraft,
  type IpdAiUseCase,
} from "@/services/ipd-ai.service";
import {
  IPD_DOSE_UNITS,
  IPD_FREQUENCIES,
  IPD_ROUTES,
  ipdOrdersService,
  type MedicineSearchResult,
  type OrderSafety,
} from "@/services/ipd-orders.service";
import { ipdRoundsService } from "@/services/ipd-rounds.service";
import { blockingAlerts } from "./ipd-orders.helpers";
import {
  formatElapsed,
  lineStateFromDraft,
  linePlacementProblem,
  matchBadge,
  placementPayload,
  type MedicineLineState,
} from "./ipd-ai.helpers";
import { useDictationRecorder } from "./use-dictation-recorder";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const TITLES: Record<IpdAiUseCase, { title: string; hint: string }> = {
  ipd_round_note: {
    title: "Dictate a round note",
    hint: "Speak your findings, assessment and plan, and any medicines or orders. You review everything before it is saved.",
  },
  ipd_orders: {
    title: "Dictate orders",
    hint: "Say the medicines and other orders, for example: start ceftriaxone 1 g IV twice a day for 5 days. You review each one before it is placed.",
  },
  ipd_nursing_note: {
    title: "Dictate a nursing note",
    hint: "Say what you observed or did. Only what you say is written down; no orders are suggested.",
  },
  ipd_handover: {
    title: "Dictate a handover",
    hint: "Say how the patient is now, what has happened, your assessment and what the next nurse should do. Only what you say is written down.",
  },
  ipd_discharge_summary: {
    title: "Dictate the discharge summary",
    hint: "Say what to add or change: final diagnosis, condition, medicines to take home, follow-up and advice. What the chart already holds is kept; you review everything.",
  },
};

const NURSING_NOTE_CATEGORIES = ["Assessment", "Medication", "Post-Op", "Alert", "Handover", "Progress"] as const;

type Phase = "capture" | "processing" | "review";

export interface HandoverDraftValues {
  draftId: string;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
}

export interface DischargeDraftValues extends Omit<AiDischargeResult, "warnings"> {
  draftId: string;
}

export interface NursingDraftValues {
  draftId: string;
  category: string;
  priority: string;
  note: string;
}

/**
 * Mount it when the clinician starts dictating and unmount it on close: each
 * mount is a fresh dictation.
 *
 * Record a dictation, then review what the assistant understood. Nothing is
 * saved by the assistant: a note or an order exists only when the clinician
 * saves it here (through the same endpoints as typing it), and a line the
 * assistant was unsure of cannot be saved until they have chosen and checked it.
 */
export function AiScribeDialog({
  admissionId,
  useCase,
  open,
  onClose,
  onSaved,
  onNursingNote,
  onHandover,
  onDischargeSummary,
}: {
  admissionId: string;
  useCase: IpdAiUseCase;
  open: boolean;
  onClose: () => void;
  /** A note or order was saved from the draft. */
  onSaved?: () => void;
  /** Nursing dictations hand their text to the caller's own note form. */
  onNursingNote?: (values: NursingDraftValues) => void;
  /** Handover dictations hand their text to the caller's own handover form. */
  onHandover?: (values: HandoverDraftValues) => void;
  /** Discharge dictations hand what was said to the caller's summary form. */
  onDischargeSummary?: (values: DischargeDraftValues) => void;
}) {
  const recorder = useDictationRecorder();
  const [phase, setPhase] = useState<Phase>("capture");
  const [draft, setDraft] = useState<IpdAiDraft | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const savedSomething = useRef(false);

  const finish = useCallback(
    async (handedOver = false) => {
      // A draft nobody used is thrown away so open drafts do not pile up.
      const unused = !savedSomething.current && !handedOver ? draft : null;
      if (unused) {
        const confirmed = await confirmAction({
          title: "Discard this dictation?",
          description:
            "Nothing from it has been saved. The draft is thrown away and cannot be recovered.",
          confirmLabel: "Discard dictation",
          cancelLabel: "Keep reviewing",
        });
        if (!confirmed) return;
      }
      recorder.cancel();
      if (unused) {
        void ipdAiService.discard(unused.id).catch(() => undefined);
      }
      onClose();
    },
    [draft, onClose, recorder],
  );

  const process = async () => {
    const dictation = await recorder.stop();
    if (!dictation) {
      setFailure("Nothing was recorded. Try again.");
      return;
    }
    setPhase("processing");
    setFailure(null);
    try {
      setDraft(await ipdAiService.process(admissionId, useCase, dictation.blob, dictation.fileName));
      setPhase("review");
    } catch (error) {
      setFailure(errorText(error, "Could not read the dictation. Try again."));
      setPhase("capture");
    }
  };

  const saved = () => {
    savedSomething.current = true;
    onSaved?.();
  };

  const info = TITLES[useCase];
  return (
    <Dialog open={open} onOpenChange={(next) => !next && phase !== "processing" && void finish()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{info.title}</DialogTitle>
          <DialogDescription>{info.hint}</DialogDescription>
        </DialogHeader>

        {phase === "capture" && (
          <div className="flex flex-col items-center gap-3 py-8">
            {recorder.phase === "recording" ? (
              <>
                <span className="flex items-center gap-2 text-sm text-gray-800 dark:text-zinc-200">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
                  </span>
                  Recording {formatElapsed(recorder.elapsed)}
                </span>
                <Button onClick={() => void process()} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                  <Square className="mr-1.5 h-4 w-4" /> Stop and read it
                </Button>
              </>
            ) : (
              <Button onClick={() => void recorder.start()} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                <Mic className="mr-1.5 h-4 w-4" /> Start dictating
              </Button>
            )}
            {(failure || recorder.error) && (
              <p role="alert" className="max-w-md text-center text-xs text-red-600 dark:text-red-400">
                {failure ?? recorder.error}
              </p>
            )}
          </div>
        )}

        {phase === "processing" && (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading the dictation...
          </p>
        )}

        {phase === "review" && draft && (
          <>
            <details className="rounded-md border border-gray-200 p-3 text-xs dark:border-zinc-800">
              <summary className="cursor-pointer text-gray-700 dark:text-zinc-300">What was heard</summary>
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-zinc-400">{draft.transcript}</p>
            </details>
            {useCase === "ipd_nursing_note" ? (
              <NursingReview
                draft={draft as IpdAiDraft<AiNursingResult>}
                onUse={(values) => {
                  onNursingNote?.(values);
                  void finish(true);
                }}
              />
            ) : useCase === "ipd_handover" ? (
              <HandoverReview
                draft={draft as IpdAiDraft<AiHandoverResult>}
                onUse={(values) => {
                  onHandover?.(values);
                  void finish(true);
                }}
              />
            ) : useCase === "ipd_discharge_summary" ? (
              <DischargeReview
                draft={draft as IpdAiDraft<AiDischargeResult>}
                onUse={(values) => {
                  onDischargeSummary?.(values);
                  void finish(true);
                }}
              />
            ) : (
              <OrdersReview
                admissionId={admissionId}
                draft={draft as IpdAiDraft<AiOrdersResult>}
                showNote={useCase === "ipd_round_note"}
                onSaved={saved}
              />
            )}
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => void finish()} disabled={phase === "processing"}>
            {phase === "review" ? "Done" : "Cancel"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Nursing note ──

function NursingReview({
  draft,
  onUse,
}: {
  draft: IpdAiDraft<AiNursingResult>;
  onUse: (values: NursingDraftValues) => void;
}) {
  const [category, setCategory] = useState(draft.result.category);
  const [priority, setPriority] = useState(draft.result.priority);
  const [note, setNote] = useState(draft.result.note);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="mb-1.5 block text-xs">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NURSING_NOTE_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Priority</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Normal">Normal</SelectItem>
              <SelectItem value="High">High (a colleague must acknowledge)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Note</Label>
        <Textarea className="min-h-28 text-sm" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button
        disabled={!note.trim()}
        onClick={() => onUse({ draftId: draft.id, category, priority, note: note.trim() })}
        className="text-white"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        Use this note
      </Button>
      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        It fills the note form. Nothing is saved until you save the note there.
      </p>
    </div>
  );
}

// ── Handover ──

function HandoverReview({
  draft,
  onUse,
}: {
  draft: IpdAiDraft<AiHandoverResult>;
  onUse: (values: HandoverDraftValues) => void;
}) {
  const [form, setForm] = useState({
    situation: draft.result.situation,
    background: draft.result.background,
    assessment: draft.result.assessment,
    recommendation: draft.result.recommendation,
  });
  const fields = [
    ["situation", "Situation"],
    ["background", "Background"],
    ["assessment", "Assessment"],
    ["recommendation", "Recommendation"],
  ] as const;
  return (
    <div className="space-y-3">
      {fields.map(([key, label]) => (
        <div key={key}>
          <Label className="mb-1.5 block text-xs">{label}</Label>
          <Textarea className="min-h-16 text-sm" value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
        </div>
      ))}
      <Button
        disabled={form.situation.trim().length < 3}
        onClick={() => onUse({ draftId: draft.id, ...form })}
        className="text-white"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        Use this handover
      </Button>
      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">It fills the handover form. Nothing is saved until you hand over there.</p>
    </div>
  );
}

// ── Discharge summary ──

const DISCHARGE_CONDITIONS = ["Improved", "Stable", "Guarded", "Critical"] as const;

function DischargeReview({
  draft,
  onUse,
}: {
  draft: IpdAiDraft<AiDischargeResult>;
  onUse: (values: DischargeDraftValues) => void;
}) {
  const [form, setForm] = useState<Omit<AiDischargeResult, "warnings">>({
    finalDiagnosis: draft.result.finalDiagnosis,
    hospitalCourse: draft.result.hospitalCourse,
    proceduresDone: draft.result.proceduresDone,
    conditionAtDischarge: draft.result.conditionAtDischarge,
    medicines: draft.result.medicines,
    followUp: draft.result.followUp,
    instructions: draft.result.instructions,
    redFlags: draft.result.redFlags,
  });
  const texts = [
    ["finalDiagnosis", "Final diagnosis"],
    ["hospitalCourse", "Hospital course"],
    ["proceduresDone", "Procedures done"],
    ["followUp", "Follow-up"],
    ["instructions", "Advice for the patient"],
    ["redFlags", "Come back at once if"],
  ] as const;
  return (
    <div className="space-y-3">
      {draft.result.warnings.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {draft.result.warnings.map((warning) => (
            <li key={warning} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {warning}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-gray-600 dark:text-zinc-400">
        Only what you dictated is shown. Anything left empty keeps what the summary already holds.
      </p>
      {texts.map(([key, label]) => (
        <div key={key}>
          <Label className="mb-1.5 block text-xs">{label}</Label>
          <Textarea className="min-h-14 text-sm" value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
        </div>
      ))}
      <div className="max-w-60">
        <Label className="mb-1.5 block text-xs">Condition at discharge</Label>
        <Select
          value={form.conditionAtDischarge ?? ""}
          onValueChange={(value) => setForm((f) => ({ ...f, conditionAtDischarge: value as AiDischargeResult["conditionAtDischarge"] }))}
        >
          <SelectTrigger>
            <SelectValue placeholder="Not dictated" />
          </SelectTrigger>
          <SelectContent>
            {DISCHARGE_CONDITIONS.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {form.medicines.length > 0 && (
        <div>
          <Label className="mb-1.5 block text-xs">Medicines to take home ({form.medicines.length}). These replace the list in the summary.</Label>
          <ul className="space-y-1 text-xs text-gray-700 dark:text-zinc-300">
            {form.medicines.map((m, index) => (
              <li key={index}>{[m.name, m.dose, m.route, m.frequency, m.duration].filter(Boolean).join(" · ")}</li>
            ))}
          </ul>
        </div>
      )}
      <Button onClick={() => onUse({ draftId: draft.id, ...form })} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
        Use in the summary
      </Button>
      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">It fills the summary form. Nothing is saved until you save the draft there.</p>
    </div>
  );
}

// ── Round note and orders ──

function OrdersReview({
  admissionId,
  draft,
  showNote,
  onSaved,
}: {
  admissionId: string;
  draft: IpdAiDraft<AiOrdersResult>;
  showNote: boolean;
  onSaved: () => void;
}) {
  const { result } = draft;
  const [soap, setSoap] = useState(
    result.note ?? { subjective: "", objective: "", assessment: "", plan: "" },
  );
  const [noteSaved, setNoteSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasNote = Object.values(soap).some((value) => value.trim());

  const saveNote = async () => {
    setBusy(true);
    try {
      await ipdRoundsService.createNote(admissionId, {
        noteType: "Progress",
        subjective: soap.subjective.trim() || undefined,
        objective: soap.objective.trim() || undefined,
        assessment: soap.assessment.trim() || undefined,
        plan: soap.plan.trim() || undefined,
        aiDraftId: draft.id,
      });
      setNoteSaved(true);
      onSaved();
      toast.success("Saved as a draft note. Review it and sign it in Visits & Notes.");
    } catch (error) {
      toast.error(errorText(error, "Could not save the note."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {result.warnings.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {result.warnings.map((warning) => (
            <li key={warning} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {warning}
            </li>
          ))}
        </ul>
      )}

      {showNote && (
        <section className="space-y-2">
          <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Note
          </h4>
          {(["subjective", "objective", "assessment", "plan"] as const).map((key) => (
            <div key={key}>
              <Label className="mb-1 block text-xs capitalize">{key}</Label>
              <Textarea
                className="min-h-16 text-sm"
                value={soap[key]}
                disabled={noteSaved}
                onChange={(e) => setSoap((current) => ({ ...current, [key]: e.target.value }))}
              />
            </div>
          ))}
          <Button size="sm" onClick={() => void saveNote()} disabled={busy || noteSaved || !hasNote}>
            {noteSaved ? (
              <>
                <Check className="mr-1.5 h-4 w-4" /> Saved as a draft note
              </>
            ) : (
              "Save as a draft note"
            )}
          </Button>
        </section>
      )}

      <section className="space-y-3">
        <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          Medicines heard ({result.medicines.length})
        </h4>
        {result.medicines.length === 0 && <p className="text-xs text-gray-500 dark:text-zinc-400">No medicine was ordered in this dictation.</p>}
        {result.medicines.map((line, index) => (
          <MedicineLineCard key={index} admissionId={admissionId} draftId={draft.id} line={line} onPlaced={onSaved} />
        ))}
      </section>

      {result.instructions.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Other orders heard ({result.instructions.length})
          </h4>
          {result.instructions.map((line, index) => (
            <InstructionCard key={index} admissionId={admissionId} draftId={draft.id} line={line} onPlaced={onSaved} />
          ))}
        </section>
      )}

      {result.investigations.length > 0 && (
        <section className="space-y-1">
          <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Tests mentioned
          </h4>
          <ul className="text-xs text-gray-700 dark:text-zinc-300">
            {result.investigations.map((test, index) => (
              <li key={index}>
                {test.name}
                {test.candidates.length > 0 ? ` — in the lab list as ${test.candidates.map((c) => c.name).join(", ")}` : " — not found in the lab list"}
              </li>
            ))}
          </ul>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">Order tests from the Orders tab (Lab).</p>
        </section>
      )}
    </div>
  );
}

function InstructionCard({
  admissionId,
  draftId,
  line,
  onPlaced,
}: {
  admissionId: string;
  draftId: string;
  line: AiInstructionLine;
  onPlaced: () => void;
}) {
  const [text, setText] = useState(line.instruction);
  const [placed, setPlaced] = useState(false);
  const [busy, setBusy] = useState(false);
  const place = async () => {
    setBusy(true);
    try {
      await ipdOrdersService.placeInstruction(admissionId, { orderType: line.orderType, instruction: text.trim(), aiDraftId: draftId });
      setPlaced(true);
      onPlaced();
      toast.success("Order placed.");
    } catch (error) {
      toast.error(errorText(error, "Could not place the order."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-gray-200 p-2 dark:border-zinc-800">
      <Badge variant="outline">{line.orderType}</Badge>
      <Input className="min-w-48 flex-1 text-sm" aria-label={`${line.orderType} instruction`} value={text} disabled={placed} onChange={(e) => setText(e.target.value)} />
      <Button size="sm" onClick={() => void place()} disabled={busy || placed || text.trim().length < 3}>
        {placed ? <Check className="h-4 w-4" /> : "Place order"}
      </Button>
    </div>
  );
}

const TONE_CLASS = {
  ok: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  warn: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  bad: "border-rose-200 bg-rose-500/10 text-rose-700 dark:border-rose-900 dark:text-rose-400",
} as const;

function Pick({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="text-sm">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function MedicineLineCard({
  admissionId,
  draftId,
  line,
  onPlaced,
}: {
  admissionId: string;
  draftId: string;
  line: AiMedicineLine;
  onPlaced: () => void;
}) {
  const [state, setState] = useState<MedicineLineState>(() => lineStateFromDraft(line));
  const [chosenName, setChosenName] = useState<string | null>(
    line.match.status === "matched" ? (line.match.candidates[0]?.name ?? null) : null,
  );
  const [safety, setSafety] = useState<OrderSafety | null>(line.safety);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MedicineSearchResult[]>([]);
  const [changing, setChanging] = useState(line.match.status !== "matched");
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState(false);
  const set = (patch: Partial<MedicineLineState>) => setState((current) => ({ ...current, ...patch }));

  const choose = async (id: string, name: string) => {
    set({ medicineId: id, overrideReason: "" });
    setChosenName(name);
    setChanging(false);
    setSafety(null);
    try {
      setSafety(await ipdOrdersService.checkSafety(admissionId, id));
    } catch (error) {
      toast.error(errorText(error, "Could not check this medicine against the chart."));
    }
  };

  const search = async () => {
    if (query.trim().length < 2) return;
    try {
      setResults(await ipdOrdersService.searchMedicines(query.trim()));
    } catch {
      setResults([]);
    }
  };

  // The safety check must have run before an order can go ahead.
  const waitingForSafety = !!state.medicineId && safety === null;
  const problem = waitingForSafety ? "Checking the chart..." : linePlacementProblem(state, safety);
  const badge = matchBadge(line, state.medicineId);

  const place = async () => {
    setBusy(true);
    try {
      await ipdOrdersService.placeMedication(admissionId, placementPayload(state, draftId, safety));
      setPlaced(true);
      onPlaced();
      toast.success("Order placed.");
    } catch (error) {
      toast.error(errorText(error, "Could not place the order."));
    } finally {
      setBusy(false);
    }
  };

  const alerts = safety ? blockingAlerts(safety) : [];
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          &ldquo;{line.spokenName}&rdquo;{line.strength ? ` ${line.strength}` : ""}
        </span>
        <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${TONE_CLASS[badge.tone]}`}>{badge.label}</span>
        {line.unclear && <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${TONE_CLASS.warn}`}>Audio unclear</span>}
        {safety?.isHighAlert && <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${TONE_CLASS.warn}`}>High alert</span>}
      </div>

      {state.medicineId && !changing ? (
        <p className="text-xs text-gray-700 dark:text-zinc-300">
          Medicine: <b style={{ fontWeight: 600 }}>{chosenName}</b>
          {!placed && (
            <Button variant="link" size="sm" className="h-auto px-2 text-xs" onClick={() => setChanging(true)}>
              Change
            </Button>
          )}
        </p>
      ) : (
        <div className="space-y-2">
          {line.match.candidates.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {line.match.candidates.map((candidate) => (
                <Button key={candidate.id} size="sm" variant="outline" className="text-xs" onClick={() => void choose(candidate.id, candidate.name)}>
                  {candidate.name}
                </Button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Input
              className="text-sm"
              placeholder="Search the pharmacy medicines"
              aria-label={`Search medicine for ${line.spokenName}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void search()}
            />
            <Button size="sm" variant="outline" onClick={() => void search()} aria-label="Search">
              <Search className="h-4 w-4" />
            </Button>
          </div>
          {results.length > 0 && (
            <ul className="max-h-32 overflow-y-auto rounded-md border border-gray-200 text-sm dark:border-zinc-800">
              {results.map((result) => (
                <li key={result.id}>
                  <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-zinc-800" onClick={() => void choose(result.id, result.name)}>
                    {result.name} <span className="text-xs text-gray-500">{result.strength}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Input className="text-sm" inputMode="decimal" aria-label="Dose" placeholder="Dose" value={state.doseAmount} disabled={placed} onChange={(e) => set({ doseAmount: e.target.value })} />
        <Pick label="Unit" value={state.doseUnit} options={IPD_DOSE_UNITS} disabled={placed} onChange={(value) => set({ doseUnit: value })} />
        <Pick label="Route" value={state.route} options={IPD_ROUTES} disabled={placed} onChange={(value) => set({ route: value })} />
        <Pick label="Frequency" value={state.frequency} options={IPD_FREQUENCIES} disabled={placed} onChange={(value) => set({ frequency: value })} />
        <Input className="text-sm" inputMode="numeric" aria-label="Days" placeholder="Days" value={state.durationDays} disabled={placed} onChange={(e) => set({ durationDays: e.target.value })} />
      </div>
      {state.frequency === "PRN" && (
        <Input className="text-sm" aria-label="When to give" placeholder="When to give it (as needed)" value={state.prnIndication} disabled={placed} onChange={(e) => set({ prnIndication: e.target.value })} />
      )}

      {line.problems.length > 0 && !placed && (
        <ul className="space-y-0.5 text-[0.6875rem] text-amber-700 dark:text-amber-400">
          {line.problems.map((p) => (
            <li key={p}>• {p}</li>
          ))}
        </ul>
      )}

      {alerts.length > 0 && (
        <div className="space-y-1 rounded-md border border-rose-300 bg-rose-50 p-2 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          {alerts.map((alert) => (
            <p key={alert} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {alert}
            </p>
          ))}
          {safety?.requiresOverride && !placed && (
            <Textarea
              className="mt-1 min-h-14 text-sm"
              aria-label="Reason for going ahead"
              placeholder="Why does this order go ahead? (kept on the record)"
              value={state.overrideReason}
              onChange={(e) => set({ overrideReason: e.target.value })}
            />
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        <Button size="sm" onClick={() => void place()} disabled={busy || placed || problem !== null} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
          {placed ? (
            <>
              <Check className="mr-1.5 h-4 w-4" /> Order placed
            </>
          ) : (
            "Place order"
          )}
        </Button>
        {!placed && problem && <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{problem}</span>}
      </div>
    </div>
  );
}
