"use client";

import type { RequestProgress } from "./request.helpers";

/** Issued (solid) and reserved (lighter) units against the requested quantity. */
export function BloodBankRequestProgress({ progress }: { progress: RequestProgress }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-gray-600 dark:text-zinc-400">
        <span style={{ fontWeight: 600 }}>
          {progress.issued} issued · {progress.reserved} reserved · {progress.requested} requested
        </span>
        <span>{progress.remaining} still to allocate</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.requested}
        aria-valuenow={progress.issued + progress.reserved}
        aria-label="Units issued and reserved"
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800"
      >
        <div
          className="h-full bg-emerald-500"
          style={{ width: `${progress.issuedPercent}%` }}
        />
        <div
          className="h-full bg-blue-400"
          style={{ width: `${progress.reservedPercent}%` }}
        />
      </div>
    </div>
  );
}
