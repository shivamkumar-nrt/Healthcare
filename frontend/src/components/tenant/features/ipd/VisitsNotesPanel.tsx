"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Mic,
  Pencil,
  PenLine,
  Plus,
  RefreshCw,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import type { NursingNoteResponseDto } from "@/services/ipd-clinical.service";
import {
  ADDENDUM_MAX_LENGTH,
  IPD_VISIT_TYPES,
  ipdRoundsService,
  type ClinicalNote,
  type DoctorVisit,
  type IpdVisitType,
  type VisitSummary,
} from "@/services/ipd-rounds.service";
import { AiScribeDialog } from "./AiScribeDialog";
import {
  ClinicalNoteEditor,
  draftFromNote,
  emptyNoteDraft,
  type NoteDraftValues,
} from "./ClinicalNoteEditor";
import {
  buildTimeline,
  dayHeading,
  filledSoapSections,
  formatVisitDuration,
  type TimelineEntry,
  type TimelineFilter,
} from "./visits-notes.helpers";

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
const dateTimeOf = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** The browser's local calendar date as YYYY-MM-DD. */
function localDate(source: Date | string): string {
  const d = typeof source === "string" ? new Date(source) : source;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const FILTERS: { value: TimelineFilter; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "doctor", label: "Doctors" },
  { value: "nursing", label: "Nursing" },
];

type EditorState = { note: ClinicalNote | null; key: number };

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
      <div className="text-xs text-gray-500 dark:text-zinc-400">{label}</div>
      <div className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
        {value}
      </div>
      {hint && <div className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">{hint}</div>}
    </div>
  );
}

/**
 * Doctor visits and notes for one admission: how often the patient was seen
 * and by whom, and what was written, with the nurses' notes on the same
 * timeline.
 */
export function VisitsNotesPanel({
  admissionId,
  isActive,
  nursingNotes,
}: {
  admissionId: string;
  /** Visits and new notes can only be started while the patient is admitted. */
  isActive: boolean;
  nursingNotes: NursingNoteResponseDto[] | null;
}) {
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canVisit = has("tenant:ipd.rounds:visit");
  const canWrite = has("tenant:ipd.rounds:notes");
  const canSign = has("tenant:ipd.rounds:sign");
  const canDictate = canWrite && has("tenant:ipd.ai:use");
  const [dictating, setDictating] = useState(false);
  const userId = user?.id ?? null;

  const [summary, setSummary] = useState<VisitSummary | null>(null);
  const [visits, setVisits] = useState<DoctorVisit[]>([]);
  const [notes, setNotes] = useState<ClinicalNote[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<TimelineFilter>("all");

  const [startOpen, setStartOpen] = useState(false);
  const [visitType, setVisitType] = useState<IpdVisitType>("Round");
  const [visitRemarks, setVisitRemarks] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [signTarget, setSignTarget] = useState<ClinicalNote | null>(null);
  const [addendumTarget, setAddendumTarget] = useState<ClinicalNote | null>(null);
  const [addendumText, setAddendumText] = useState("");

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const [nextSummary, nextVisits, nextNotes] = await Promise.all([
        ipdRoundsService.getVisitSummary(admissionId),
        ipdRoundsService.listVisits(admissionId),
        ipdRoundsService.listNotes(admissionId),
      ]);
      setSummary(nextSummary);
      setVisits(nextVisits);
      setNotes(nextNotes);
    } catch (error) {
      console.error("Failed to load visits and notes", error);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const timeline = useMemo(
    () => buildTimeline({ visits, doctorNotes: notes, nursingNotes: nursingNotes ?? [] }, filter),
    [visits, notes, nursingNotes, filter],
  );
  const groups = useMemo(() => {
    const byDay = new Map<string, TimelineEntry[]>();
    for (const entry of timeline) {
      const day = localDate(entry.at);
      byDay.set(day, [...(byDay.get(day) ?? []), entry]);
    }
    return [...byDay.entries()];
  }, [timeline]);
  const today = localDate(new Date());

  // ── Actions ──

  const run = async (work: () => Promise<void>, failure: string) => {
    setIsBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setIsBusy(false);
    }
  };

  const startVisit = () =>
    run(async () => {
      await ipdRoundsService.startVisit(admissionId, {
        visitType,
        remarks: visitRemarks.trim() || undefined,
      });
      setStartOpen(false);
      setVisitRemarks("");
      toast.success("Visit started.");
      await load();
    }, "Could not start the visit.");

  const endVisit = (visit: DoctorVisit) =>
    run(async () => {
      await ipdRoundsService.endVisit(visit.id);
      toast.success("Visit ended.");
      await load();
    }, "Could not end the visit.");

  const saveNote = (values: NoteDraftValues, signAfter: boolean) =>
    run(async () => {
      const editing = editor?.note ?? null;
      const soap = {
        subjective: values.subjective,
        objective: values.objective,
        assessment: values.assessment,
        plan: values.plan,
      };
      const saved = editing
        ? await ipdRoundsService.updateNote(editing.id, { ...soap, isPrivate: values.isPrivate })
        : await ipdRoundsService.createNote(admissionId, {
            noteType: values.noteType,
            isPrivate: values.isPrivate,
            ...soap,
          });
      if (signAfter) {
        await ipdRoundsService.signNote(saved.id);
        toast.success("Note signed into the record.");
      } else {
        toast.success("Draft saved.");
      }
      setEditor(null);
      await load();
    }, "Could not save the note.");

  const confirmSign = () =>
    run(async () => {
      if (!signTarget) return;
      await ipdRoundsService.signNote(signTarget.id);
      setSignTarget(null);
      toast.success("Note signed into the record.");
      await load();
    }, "Could not sign the note.");

  const discardDraft = async (note: ClinicalNote) => {
    const confirmed = await confirmAction({
      title: "Discard this draft note?",
      description: "The draft will be removed. This cannot be undone.",
      confirmLabel: "Discard draft",
      cancelLabel: "Keep it",
    });
    if (!confirmed) return;
    await run(async () => {
      await ipdRoundsService.discardDraft(note.id);
      toast.success("Draft discarded.");
      await load();
    }, "Could not discard the draft.");
  };

  const saveAddendum = () =>
    run(async () => {
      if (!addendumTarget) return;
      await ipdRoundsService.addAddendum(addendumTarget.id, addendumText.trim());
      setAddendumTarget(null);
      setAddendumText("");
      toast.success("Addendum added.");
      await load();
    }, "Could not add the addendum.");

  const openEditor = (note: ClinicalNote | null) => setEditor({ note, key: Date.now() });

  // ── Render ──

  if (isLoading && !summary) {
    return (
      <div className="flex items-center gap-2 px-6 py-10 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading visits and notes...
      </div>
    );
  }

  if (loadFailed && !summary) {
    return (
      <div className="px-6 py-10 text-center">
        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          Could not load visits and notes
        </p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
        </Button>
      </div>
    );
  }

  const open = summary?.myOpenVisit ?? null;

  return (
    <div className="space-y-5 px-4 py-4 md:px-6 md:py-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Visits today" value={summary?.visitsToday ?? 0} />
        <Stat label="Total visits" value={summary?.totalVisits ?? 0} />
        <Stat label="Doctors who saw the patient" value={summary?.distinctDoctors ?? 0} />
        <Stat
          label="Last seen"
          value={summary?.lastVisit ? dateTimeOf(summary.lastVisit.startedAt) : "Not yet"}
          hint={summary?.lastVisit ? `${summary.lastVisit.doctorName} · ${summary.lastVisit.visitType}` : undefined}
        />
      </div>

      {(canVisit || canWrite) && isActive && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
          {open ? (
            <>
              <span className="flex items-center gap-2 text-xs text-gray-700 dark:text-zinc-300">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                You are with this patient since {timeOf(open.startedAt)} ({open.visitType})
              </span>
              <div className="ml-auto flex gap-2">
                {canDictate && (
                  <Button size="sm" variant="outline" onClick={() => setDictating(true)} disabled={isBusy}>
                    <Mic className="mr-1 h-3.5 w-3.5" /> Dictate note
                  </Button>
                )}
                {canWrite && (
                  <Button size="sm" variant="outline" onClick={() => openEditor(null)} disabled={isBusy}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> Write note
                  </Button>
                )}
                <Button size="sm" onClick={() => void endVisit(open)} disabled={isBusy} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                  End visit
                </Button>
              </div>
            </>
          ) : (
            <>
              <span className="text-xs text-gray-600 dark:text-zinc-400">
                {canVisit ? "Log your visit when you see the patient, then write your note." : "Write a note for this patient."}
              </span>
              <div className="ml-auto flex gap-2">
                {canDictate && (
                  <Button size="sm" variant="outline" onClick={() => setDictating(true)} disabled={isBusy}>
                    <Mic className="mr-1 h-3.5 w-3.5" /> Dictate note
                  </Button>
                )}
                {canWrite && (
                  <Button size="sm" variant="outline" onClick={() => openEditor(null)} disabled={isBusy}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> Write note
                  </Button>
                )}
                {canVisit && (
                  <Button size="sm" onClick={() => setStartOpen(true)} disabled={isBusy} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                    <Stethoscope className="mr-1 h-3.5 w-3.5" /> Start visit
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {summary && summary.days.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            VISITS BY DAY
          </h4>
          <ul className="space-y-1.5">
            {summary.days.slice(0, 7).map((day) => (
              <li key={day.date} className="flex flex-wrap items-baseline gap-x-2 text-xs text-gray-700 dark:text-zinc-300">
                <span className="w-20 shrink-0 text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {dayHeading(day.date, today)}
                </span>
                <span>
                  {day.count} visit{day.count === 1 ? "" : "s"}
                </span>
                <span className="text-gray-500 dark:text-zinc-400">
                  {day.visits.map((v) => `${v.doctorName} ${timeOf(v.startedAt)}`).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
          {summary.visitsToday === 0 && summary.totalVisits > 0 && isActive && (
            <p className="mt-2 flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" /> No doctor has seen this patient today.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800">
          {FILTERS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`rounded px-3 py-1 text-xs ${
                filter === value ? "bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white" : "text-gray-500 dark:text-zinc-400"
              }`}
              style={filter === value ? { fontWeight: 600 } : undefined}
            >
              {label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" className="ml-auto h-8 text-xs" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`mr-1 h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-10 text-center dark:border-zinc-700">
          <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Nothing recorded yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-gray-500 dark:text-zinc-400">
            Doctor visits and notes, and nursing notes, will appear here as they are recorded.
          </p>
        </div>
      ) : (
        groups.map(([day, entries]) => (
          <section key={day}>
            <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
              {dayHeading(day, today).toUpperCase()}
            </h4>
            <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
              {entries.map((entry) => (
                <TimelineRow
                  key={`${entry.kind}-${entry.id}`}
                  entry={entry}
                  userId={userId}
                  canWrite={canWrite}
                  canSign={canSign}
                  isBusy={isBusy}
                  onEdit={(note) => openEditor(note)}
                  onSign={setSignTarget}
                  onDiscard={(note) => void discardDraft(note)}
                  onAddendum={(note) => {
                    setAddendumText("");
                    setAddendumTarget(note);
                  }}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {/* Start a visit */}
      <Dialog open={startOpen} onOpenChange={(next) => !isBusy && setStartOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start a visit</DialogTitle>
            <DialogDescription>
              Records that you are seeing this patient now. End the visit when you are done.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs">Type of visit</Label>
              <Select value={visitType} onValueChange={(next) => setVisitType(next as IpdVisitType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IPD_VISIT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Remarks (optional)</Label>
              <Textarea
                rows={2}
                maxLength={500}
                value={visitRemarks}
                onChange={(e) => setVisitRemarks(e.target.value)}
                placeholder="e.g. Called by nurse for chest pain"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStartOpen(false)} disabled={isBusy}>
              Cancel
            </Button>
            <Button onClick={() => void startVisit()} disabled={isBusy} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              Start visit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {dictating && (
        <AiScribeDialog
          admissionId={admissionId}
          useCase="ipd_round_note"
          open
          onClose={() => setDictating(false)}
          onSaved={() => void load()}
        />
      )}

      {/* Write or edit a note */}
      {editor && (
        <ClinicalNoteEditor
          key={editor.key}
          open
          initial={editor.note ? draftFromNote(editor.note) : emptyNoteDraft()}
          isEditing={editor.note !== null}
          canSign={canSign}
          isSaving={isBusy}
          onClose={() => setEditor(null)}
          onSave={(values, signAfter) => void saveNote(values, signAfter)}
        />
      )}

      {/* Sign */}
      <AlertDialog open={signTarget !== null} onOpenChange={(next) => !next && !isBusy && setSignTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign this note?</AlertDialogTitle>
            <AlertDialogDescription>
              Once signed it becomes part of the patient&apos;s record and cannot be edited or deleted. If
              something needs correcting you can add an addendum beneath it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Not yet</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void confirmSign();
              }}
              disabled={isBusy}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              Sign note
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Addendum */}
      <Dialog open={addendumTarget !== null} onOpenChange={(next) => !next && !isBusy && setAddendumTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add an addendum</DialogTitle>
            <DialogDescription>
              A correction or addition to a signed note. It is shown beneath the note with your name and the time; the original stays as it was.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={4}
            autoFocus
            maxLength={ADDENDUM_MAX_LENGTH}
            value={addendumText}
            onChange={(e) => setAddendumText(e.target.value)}
            placeholder="e.g. Antibiotic is amoxicillin 500 mg, not 250 mg."
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddendumTarget(null)} disabled={isBusy}>
              Cancel
            </Button>
            <Button
              onClick={() => void saveAddendum()}
              disabled={isBusy || addendumText.trim().length < 3}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              Add addendum
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TimelineRow({
  entry,
  userId,
  canWrite,
  canSign,
  isBusy,
  onEdit,
  onSign,
  onDiscard,
  onAddendum,
}: {
  entry: TimelineEntry;
  userId: string | null;
  canWrite: boolean;
  canSign: boolean;
  isBusy: boolean;
  onEdit: (note: ClinicalNote) => void;
  onSign: (note: ClinicalNote) => void;
  onDiscard: (note: ClinicalNote) => void;
  onAddendum: (note: ClinicalNote) => void;
}) {
  if (entry.kind === "visit") {
    const { visit } = entry;
    return (
      <div className="flex items-start gap-3 px-4 py-3">
        <Stethoscope className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
        <div className="min-w-0 flex-1 text-xs">
          <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {visit.doctorName}
          </span>{" "}
          <span className="text-gray-600 dark:text-zinc-400">
            · {visit.visitType} · {timeOf(visit.startedAt)}
            {visit.endedAt ? ` to ${timeOf(visit.endedAt)} (${formatVisitDuration(visit.durationMinutes)})` : ""}
          </span>
          {!visit.endedAt && (
            <Badge variant="outline" className="ml-2 border-emerald-200 bg-emerald-500/10 px-1.5 py-0 text-[0.625rem] text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
              In progress
            </Badge>
          )}
          {visit.remarks && <p className="mt-0.5 text-gray-500 dark:text-zinc-400">{visit.remarks}</p>}
        </div>
      </div>
    );
  }

  if (entry.kind === "nursing-note") {
    const { note } = entry;
    return (
      <div className="px-4 py-3">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-sky-200 px-1.5 py-0 text-[0.625rem] text-sky-700 dark:border-sky-900 dark:text-sky-400">
            Nursing · {note.category}
          </Badge>
          {note.priority === "High" && (
            <Badge variant="outline" className="border-red-200 bg-red-500/10 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-800 dark:text-red-400">
              <AlertTriangle className="mr-0.5 h-3 w-3" /> High priority
            </Badge>
          )}
          <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {note.nurseName}
          </span>
          <span className="ml-auto text-[0.625rem] text-gray-400 dark:text-zinc-500">{timeOf(note.recordedAt)}</span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700 dark:text-zinc-300">{note.note}</p>
      </div>
    );
  }

  const { note } = entry;
  const mine = userId !== null && note.authorId === userId;
  const sections = filledSoapSections(note);
  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="border-gray-200 px-1.5 py-0 text-[0.625rem] text-gray-700 dark:border-zinc-700 dark:text-zinc-300">
          {note.noteType} note
        </Badge>
        {note.status === "Signed" ? (
          <Badge variant="outline" className="border-emerald-200 bg-emerald-500/10 px-1.5 py-0 text-[0.625rem] text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
            <CheckCircle2 className="mr-0.5 h-3 w-3" /> Signed
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-200 bg-amber-500/10 px-1.5 py-0 text-[0.625rem] text-amber-700 dark:border-amber-900 dark:text-amber-400">
            Draft, only you can see it
          </Badge>
        )}
        {note.isPrivate && (
          <Badge variant="outline" className="border-gray-200 px-1.5 py-0 text-[0.625rem] text-gray-600 dark:border-zinc-700 dark:text-zinc-400">
            <Lock className="mr-0.5 h-3 w-3" /> Private
          </Badge>
        )}
        <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
          {note.authorName}
        </span>
        <span className="ml-auto text-[0.625rem] text-gray-400 dark:text-zinc-500">
          {dateTimeOf(note.signedAt ?? note.createdAt)}
        </span>
      </div>

      <dl className="space-y-1.5">
        {sections.map((section) => (
          <div key={section.label}>
            <dt className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500">{section.label}</dt>
            <dd className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700 dark:text-zinc-300">{section.text}</dd>
          </div>
        ))}
      </dl>

      {note.addenda.length > 0 && (
        <div className="mt-3 space-y-2 border-l-2 border-gray-200 pl-3 dark:border-zinc-700">
          {note.addenda.map((addendum) => (
            <div key={addendum.id}>
              <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                Addendum · {addendum.authorName} · {dateTimeOf(addendum.createdAt)}
              </div>
              <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300">{addendum.text}</p>
            </div>
          ))}
        </div>
      )}

      {note.status === "Draft" && mine && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canWrite && (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onEdit(note)} disabled={isBusy}>
              <Pencil className="mr-1 h-3 w-3" /> Edit
            </Button>
          )}
          {canSign && (
            <Button size="sm" className="h-7 text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => onSign(note)} disabled={isBusy}>
              <PenLine className="mr-1 h-3 w-3" /> Sign
            </Button>
          )}
          {canWrite && (
            <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => onDiscard(note)} disabled={isBusy}>
              <Trash2 className="mr-1 h-3 w-3" /> Discard
            </Button>
          )}
        </div>
      )}
      {note.status === "Signed" && canSign && (
        <div className="mt-3">
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onAddendum(note)} disabled={isBusy}>
            <Plus className="mr-1 h-3 w-3" /> Add addendum
          </Button>
        </div>
      )}
    </div>
  );
}
