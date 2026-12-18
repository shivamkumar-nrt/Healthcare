"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Whether there is work to save: saving is allowed, what was loaded is known,
 * and the work differs from what was last saved (or, before any save, from
 * what was loaded).
 */
export function isAutosaveDirty(input: {
  enabled: boolean;
  baseline: string | null;
  lastSaved: string | null;
  signature: string;
}): boolean {
  const reference = input.lastSaved ?? input.baseline;
  return input.enabled && input.baseline !== null && input.signature !== reference;
}

/** The one word the screen shows. A failure outranks unsaved changes. */
export function autosaveStatus(input: {
  saving: boolean;
  failed: boolean;
  dirty: boolean;
  savedAt: Date | null;
}): AutosaveStatus {
  if (input.saving) return "saving";
  if (input.failed) return "error";
  if (input.dirty) return "pending";
  return input.savedAt ? "saved" : "idle";
}

/**
 * Saves on its own a moment after the doctor stops typing, so leaving the page
 * by mistake does not lose what was written.
 *
 * `signature` is the work as one string (JSON of the fields that matter). The
 * first signature seen once `enabled` is the baseline — what was loaded — so
 * opening a consultation never saves anything by itself. After that, a
 * different signature schedules a save `delayMs` later; typing again pushes it
 * back.
 *
 * One save runs at a time. A change made while one is in flight is saved right
 * after it, so two requests never race (two racing lab-order saves would
 * create the order twice). Leaving the screen with something unsaved fires the
 * save without waiting, and closing the tab asks first.
 *
 * `save` must not write the server's answer back into the form: the doctor may
 * have typed more while it was in flight.
 */
export function useDebouncedAutosave({
  signature,
  enabled,
  paused = false,
  delayMs,
  save,
}: {
  signature: string;
  /** False until the data is loaded (and while it must not be saved at all). */
  enabled: boolean;
  /** True while a manual save runs; the change is saved once it is over. */
  paused?: boolean;
  delayMs: number;
  save: () => Promise<void>;
}): { status: AutosaveStatus; savedAt: Date | null; error: string | null } {
  // What was loaded: captured once, while rendering, the first time saving is
  // allowed. Adjusting state during render is React's own pattern for this.
  const [baseline, setBaseline] = useState<string | null>(null);
  if (enabled && baseline === null) {
    setBaseline(signature);
  }

  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const dirty = isAutosaveDirty({ enabled, baseline, lastSaved, signature });

  // The latest of everything, for the timer and the unmount flush.
  const saveRef = useRef(save);
  const signatureRef = useRef(signature);
  const dirtyRef = useRef(dirty);
  const inFlightRef = useRef(false);
  useEffect(() => {
    saveRef.current = save;
    signatureRef.current = signature;
    dirtyRef.current = dirty;
  });

  const run = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    const attempted = signatureRef.current;
    setSaving(true);
    try {
      await saveRef.current();
      setLastSaved(attempted);
      setFailed(false);
      setError(null);
      setSavedAt(new Date());
    } catch (caught) {
      // Kept dirty, so the next change (or the retry below) tries again.
      setFailed(true);
      setError(caught instanceof Error ? caught.message : "Could not save");
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    if (!dirty || paused || saving) {
      return;
    }
    // A failed save waits longer before trying again.
    const timer = window.setTimeout(() => void run(), failed ? delayMs * 4 : delayMs);
    return () => window.clearTimeout(timer);
  }, [dirty, paused, saving, failed, signature, delayMs, run]);

  // Leaving the screen: send what is unsaved without waiting for the timer.
  useEffect(
    () => () => {
      if (dirtyRef.current && !inFlightRef.current) {
        void saveRef.current().catch(() => undefined);
      }
    },
    [],
  );

  // Closing or reloading the tab: the browser asks before it goes.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current || inFlightRef.current) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return {
    status: autosaveStatus({ saving, failed, dirty, savedAt }),
    savedAt,
    error,
  };
}
