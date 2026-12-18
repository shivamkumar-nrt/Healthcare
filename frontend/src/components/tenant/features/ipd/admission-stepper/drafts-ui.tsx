"use client";

import { AlertCircle, BedDouble, Check, CloudUpload, FileClock, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdmissionDraftSummary } from "@/services/ipd-admissions.service";
import type { AutosaveStatus } from "./use-admission-autosave";
import { NEW_ADMISSION_STEPS } from "./steps";

/** "Saving…", "Draft saved 10:42" or a retry notice, beside the close button. */
export function DraftStatus({ status, savedAt }: { status: AutosaveStatus; savedAt: Date | null }) {
  if (status === "idle") return null;
  const time = savedAt?.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  return (
    <span
      role="status"
      aria-live="polite"
      className={`mr-1 hidden items-center gap-1 text-xs sm:flex ${
        status === "error" ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-zinc-400"
      }`}
    >
      {status === "saving" && (
        <>
          <Loader2 className="h-3 w-3 animate-spin" /> Saving…
        </>
      )}
      {status === "saved" && (
        <>
          <Check className="h-3 w-3 text-emerald-500" /> Draft saved{time ? ` ${time}` : ""}
        </>
      )}
      {status === "error" && (
        <>
          <AlertCircle className="h-3 w-3" /> Couldn&apos;t save · retrying
        </>
      )}
    </span>
  );
}

const ago = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
};

/** The user's unfinished admissions, offered on the first step. */
export function DraftResumeList({
  drafts,
  resumingId,
  onResume,
  onDelete,
}: {
  drafts: AdmissionDraftSummary[];
  resumingId: string | null;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/20">
      <div className="mb-2 flex items-center gap-2 text-sm text-amber-900 dark:text-amber-200" style={{ fontWeight: 700 }}>
        <FileClock className="h-4 w-4" />
        {drafts.length === 1 ? "You have an unfinished admission" : `You have ${drafts.length} unfinished admissions`}
      </div>
      <ul className="space-y-2">
        {drafts.map((draft) => {
          const busy = resumingId === draft.id;
          return (
            <li
              key={draft.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2.5 dark:border-amber-900 dark:bg-black"
            >
              <CloudUpload className="h-4 w-4 shrink-0 text-gray-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {draft.patientName ?? "Patient not chosen yet"}
                  {draft.patientUhid ? <span className="ml-2 text-xs text-gray-500">UHID {draft.patientUhid}</span> : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 text-xs text-gray-500 dark:text-zinc-400">
                  <span>
                    Step {draft.step + 1} of {NEW_ADMISSION_STEPS.length} · {NEW_ADMISSION_STEPS[Math.min(draft.step, NEW_ADMISSION_STEPS.length - 1)].title}
                  </span>
                  {draft.admissionType && <span>{draft.admissionType}</span>}
                  {draft.provisionalDiagnosis && <span className="truncate">{draft.provisionalDiagnosis}</span>}
                  {draft.bedLabel && (
                    <span className="flex items-center gap-1">
                      <BedDouble className="h-3 w-3" /> {draft.bedLabel}
                    </span>
                  )}
                  <span>Saved {ago(draft.updatedAt)}</span>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => onResume(draft.id)}
                className="text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Resume
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-gray-400 hover:text-red-500"
                disabled={busy}
                aria-label="Delete draft"
                onClick={() => onDelete(draft.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[0.6875rem] text-amber-800/80 dark:text-amber-300/70">
        Drafts are private to you and are removed automatically after 3 days.
      </p>
    </section>
  );
}
