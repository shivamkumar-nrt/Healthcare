"use client";

import type { AutosaveStatus } from "./use-debounced-autosave";

/**
 * Where auto-save stands, in a few words: "Saving…", "All changes saved",
 * "Not saved — retrying". On a failure, hovering shows the server's reason.
 */
export function AutosaveIndicator({
  status,
  error = null,
}: {
  status: AutosaveStatus;
  error?: string | null;
}) {
  if (status === "idle") {
    return null;
  }
  const text =
    status === "saving"
      ? "Saving…"
      : status === "pending"
        ? "Unsaved changes"
        : status === "error"
          ? "Not saved — retrying"
          : "All changes saved";
  return (
    <span
      role="status"
      aria-live="polite"
      title={status === "error" && error ? error : undefined}
      className={`text-xs ${
        status === "error"
          ? "cursor-help text-red-600 dark:text-red-400"
          : "text-gray-500 dark:text-zinc-400"
      }`}
    >
      {text}
    </span>
  );
}
