"use client";

import { CheckCircle2, UserRound } from "lucide-react";
import type { PatientPhoneProfile } from "./patient-identifier";

/**
 * "Who is this for?" - shown after a mobile number is verified when more than
 * one family member is registered on it. Members who cannot be chosen for
 * this step (already have a password, on first-time setup) are listed but
 * disabled, so the patient sees why their name is not selectable.
 */
export function PatientProfileChooser({
  profiles,
  selectableIds,
  selectedId,
  onSelect,
  disabledNote,
}: {
  profiles: readonly PatientPhoneProfile[];
  selectableIds: readonly string[];
  selectedId: string | null;
  onSelect: (patientId: string) => void;
  disabledNote: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-700 dark:text-zinc-300">
        Who is this for? <span className="text-red-500">*</span>
      </p>
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        This mobile number is registered for more than one person.
      </p>
      <div className="space-y-2" role="radiogroup">
        {profiles.map((profile) => {
          const selectable = selectableIds.includes(profile.patientId);
          const chosen = selectedId === profile.patientId;
          return (
            <button
              key={profile.patientId}
              type="button"
              role="radio"
              aria-checked={chosen}
              disabled={!selectable}
              onClick={() => onSelect(profile.patientId)}
              className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                chosen
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-1 ring-[var(--brand-primary)]/30"
                  : selectable
                    ? "border-gray-200 bg-white hover:border-[var(--brand-primary)]/50 dark:border-zinc-800 dark:bg-zinc-900"
                    : "cursor-not-allowed border-gray-100 bg-gray-50 opacity-60 dark:border-zinc-800 dark:bg-zinc-900/50"
              }`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                <UserRound className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-gray-900 dark:text-white">
                  {profile.fullName}
                </span>
                <span className="block text-xs text-gray-500 dark:text-zinc-400">
                  {[
                    profile.relation,
                    profile.patientNumber
                      ? `UHID ${profile.patientNumber}`
                      : null,
                    selectable ? null : disabledNote,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {chosen ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--brand-primary)]" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
