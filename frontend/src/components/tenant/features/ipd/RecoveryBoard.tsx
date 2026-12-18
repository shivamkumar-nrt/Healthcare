"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, BedDouble } from "lucide-react";
import { ipdOtRecoveryService, type RecoveryStay } from "@/services/ipd-ot-recovery.service";
import { ALDRETE_TONE_CLASS, aldreteTone, formatStay, sortBoard } from "./recovery.helpers";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

/**
 * BR-08.4: who is in the recovery room right now, overdue observations first.
 * Shown above the theatre list; a row opens the surgery on its Recovery tab.
 * Renders nothing when the room is empty or the board cannot be read.
 */
export function RecoveryBoard({ reloadKey, onOpen }: { reloadKey: number; onOpen: (caseId: string) => void }) {
  const [stays, setStays] = useState<RecoveryStay[]>([]);

  useEffect(() => {
    let alive = true;
    ipdOtRecoveryService
      .board()
      .then((list) => alive && setStays(sortBoard(list)))
      .catch(() => alive && setStays([]));
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  if (stays.length === 0) return null;

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 dark:border-zinc-800 dark:bg-black" aria-label="In recovery">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        <BedDouble className="h-4 w-4" /> In recovery now ({stays.length})
      </h3>
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {stays.map((stay) => (
          <li key={stay.id}>
            <button
              type="button"
              onClick={() => onOpen(stay.caseId)}
              className="w-full rounded-lg border border-gray-200 p-2.5 text-left hover:border-gray-400 dark:border-zinc-800"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {stay.patientName}
                </span>
                <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${ALDRETE_TONE_CLASS[aldreteTone(stay.latestAldrete)]}`}>
                  {stay.latestAldrete === null ? "Not scored" : `Aldrete ${stay.latestAldrete}/10`}
                </span>
              </div>
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {stay.procedureName} · {formatStay(stay.minutesInRecovery)}
              </div>
              {stay.nextObservationDue && (
                <div
                  className={`mt-0.5 flex items-center gap-1 text-[0.6875rem] ${
                    stay.observationOverdue ? "text-rose-600 dark:text-rose-400" : "text-gray-500 dark:text-zinc-400"
                  }`}
                >
                  {stay.observationOverdue && <AlertTriangle className="h-3 w-3" />}
                  {stay.observationOverdue ? "Observations overdue since" : "Next observations"} {clock(stay.nextObservationDue)}
                </div>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
