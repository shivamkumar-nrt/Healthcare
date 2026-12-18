"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  regeneratePatientHistory,
  type JourneyAiHistory as JourneyAiHistoryData,
} from "@/services/patient-journey.service";

/**
 * The point-wise history above the register. Points are cached server-side and
 * rewritten when a consultation closes, so this renders instantly; the manual
 * regenerate is for when the team wants it refreshed sooner.
 */
export function JourneyAiHistory({
  patientId,
  history,
  onHistoryChange,
  onPointSelect,
}: {
  patientId: string;
  history: JourneyAiHistoryData | null;
  onHistoryChange: (history: JourneyAiHistoryData) => void;
  onPointSelect: (recordId: string) => void;
}) {
  const [regenerating, setRegenerating] = useState(false);
  // POST .../journey/history/regenerate needs the EMR permission.
  const { can } = useAuth();
  const canRegenerate = can("opd.consultation", "emr");

  const regenerate = async () => {
    setRegenerating(true);
    try {
      onHistoryChange(await regeneratePatientHistory(patientId));
      toast.success("History regenerated");
    } catch {
      toast.error("Could not regenerate the history");
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <section className="mb-4 rounded-[var(--journey-radius)] border border-[#e3d3e0] bg-[linear-gradient(135deg,#fdfbf7,var(--journey-plum-tint))] px-[22px] py-[18px]">
      <div className="journey-display mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[0.65625rem] font-semibold tracking-[1.2px] text-[var(--journey-plum-dark)] uppercase">
        <span>✦ AI-generated history · point-wise</span>
        <span className="text-[0.6875rem] font-normal tracking-normal text-[var(--journey-ink-soft)] normal-case">
          {history?.stale
            ? "New records since this was written · tap any point to jump to its source"
            : "Regenerated after every visit · tap any point to jump to its source"}
          {canRegenerate ? (
            <button
              type="button"
              onClick={regenerate}
              disabled={regenerating}
              className="ml-2 inline-flex cursor-pointer items-center gap-1 align-middle text-[var(--journey-plum)] hover:underline disabled:opacity-60"
            >
              {regenerating ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3 w-3" aria-hidden />
              )}
              Regenerate
            </button>
          ) : null}
        </span>
      </div>

      {!history || history.points.length === 0 ? (
        <p className="text-[0.8125rem] text-[#48404f]">
          No history has been generated yet. It is written automatically when a
          consultation closes{canRegenerate ? ", or you can generate it now" : ""}.
        </p>
      ) : (
        <ul>
          {history.points.map((point) => {
            const openItem = point.sourceType === "OPEN_ITEMS";
            const linked = Boolean(point.sourceRecordId);
            return (
              <li
                key={point.id}
                className={`flex gap-3 border-b border-dashed border-[#e6d8e3] py-[7px] text-[0.8125rem] leading-[1.55] last:border-none ${
                  openItem ? "text-[#8a6a1e]" : "text-[#48404f]"
                }`}
              >
                <span
                  className={`journey-mono min-w-[66px] shrink-0 pt-0.5 text-[0.6875rem] font-medium ${
                    openItem ? "text-[#7a5c17]" : "text-[var(--journey-plum)]"
                  }`}
                >
                  {point.monthTag}
                </span>
                {linked ? (
                  <button
                    type="button"
                    onClick={() => onPointSelect(point.sourceRecordId as string)}
                    className="min-w-0 flex-1 cursor-pointer text-left hover:underline"
                  >
                    {point.text}
                  </button>
                ) : (
                  <span className="min-w-0 flex-1">{point.text}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
