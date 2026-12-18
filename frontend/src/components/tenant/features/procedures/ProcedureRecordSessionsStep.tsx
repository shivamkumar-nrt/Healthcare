"use client";

import { ArrowRight, FileClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/utils";
import { SectionCard } from "./procedure-record-ui";
import {
  sessionBadgeLabel,
  type PreviousSession,
  type SessionBadge,
} from "./procedure-record-consult.helpers";

const BADGE_STYLES: Record<SessionBadge, string> = {
  ongoing: "bg-primary/10 text-primary",
  completed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  draft: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

/**
 * Step 01 — every aesthetic sitting this patient has had, newest first.
 *
 * This is read before today's parameters are chosen: the last session's device
 * settings and how the skin reacted are what this session is titrated against.
 * Opening one loads that record read-only rather than navigating away, so the
 * clinician does not lose the draft they are part-way through.
 */
export function ProcedureRecordSessionsStep({
  sessions,
  loading,
  currentRecordId,
  draftDate,
  onResumeDraft,
  onOpen,
  onContinue,
}: {
  sessions: PreviousSession[];
  loading: boolean;
  currentRecordId: string | null;
  /** The date of the unfinished record already loaded, if there is one. */
  draftDate: string | null;
  /** Omitted when this user cannot open the Procedure Record step. */
  onResumeDraft?: () => void;
  onOpen: (sessionId: string) => void;
  /** Omitted when this user cannot open the Today's Consultation step. */
  onContinue?: () => void;
}) {
  return (
    <SectionCard
      n="1"
      title="Previous Sessions"
      hint="All aesthetic visits for this patient"
    >
      {/* An unfinished record is the likeliest reason this patient was opened
          at all, and it is not one of their previous sittings — so it is said
          here rather than left to be found by stepping through the wizard. */}
      {draftDate ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
          <FileClock
            className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden
          />
          <span className="text-xs text-amber-700 dark:text-amber-400">
            An unfinished record dated{" "}
            <span className="font-semibold">{draftDate}</span> is open and will
            be added to rather than replaced.
          </span>
          {onResumeDraft ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-auto h-7 text-xs"
              onClick={onResumeDraft}
            >
              Continue it
            </Button>
          ) : null}
        </div>
      ) : null}
      {loading ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          Loading sessions…
        </p>
      ) : sessions.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No previous procedure records for this patient. Today&apos;s sitting
          will be the first.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {sessions.map((session) => (
            <li key={session.id}>
              <button
                type="button"
                onClick={() => onOpen(session.id)}
                aria-current={
                  session.id === currentRecordId ? "true" : undefined
                }
                className={cn(
                  "flex w-full items-start gap-4 px-1 py-3 text-left transition-colors hover:bg-primary/5",
                  session.id === currentRecordId ? "bg-primary/5" : "",
                )}
              >
                <span className="w-24 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">
                  {session.date}
                  {/* A patient seen at more than one branch: say where. */}
                  {session.branchName ? (
                    <span className="mt-0.5 block truncate font-sans text-[0.6875rem]">
                      {session.branchName}
                    </span>
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.84375rem] font-semibold text-foreground">
                    {session.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {session.detail}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium",
                    BADGE_STYLES[session.badge],
                  )}
                >
                  {sessionBadgeLabel(session.badge)}
                  {session.id === currentRecordId ? " · open" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {onContinue ? (
        <div className="mt-4 flex justify-end">
          <Button type="button" onClick={onContinue}>
            Start today&apos;s consultation
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </SectionCard>
  );
}
