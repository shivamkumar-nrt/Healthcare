"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ipdAdmissionsService,
  type SaveAdmissionDraftPayload,
} from "@/services/ipd-admissions.service";

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

/** How long typing must pause before a save goes out. */
const SAVE_DELAY_MS = 1200;
/** A failed save is retried after this long, even without new typing. */
const RETRY_DELAY_MS = 5000;

/**
 * Saves the New Admission form to the server as a private draft while it is
 * being filled in.
 *
 * - Saves once typing pauses, and straight away when `saveImmediately` changes
 *   (the step), so moving on never loses the step just finished.
 * - One request at a time: later changes wait for the save in flight, then go
 *   out together, so writes never arrive out of order.
 * - A failed save shows as an error and is retried on its own.
 * - `flush()` saves anything pending and returns the draft id; call it before
 *   admitting so the admission can delete the right draft.
 */
export function useAdmissionAutosave({
  payload,
  enabled,
  saveImmediately,
}: {
  payload: SaveAdmissionDraftPayload;
  /** False until there is something worth keeping, and after admitting. */
  enabled: boolean;
  /** A value whose change triggers an immediate save (e.g. the step). */
  saveImmediately: unknown;
}) {
  const [draftId, setDraftId] = useState<string | null>(null);
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const serialized = JSON.stringify(payload);
  const latest = useRef({ payload, serialized });
  latest.current = { payload, serialized };

  const draftIdRef = useRef<string | null>(null);
  const lastSaved = useRef<string | null>(null);
  const inFlight = useRef<Promise<string | null> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Set when a draft is resumed: what is on screen is already saved. */
  const syncOnNextRender = useRef(false);
  const stopped = useRef(false);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const saveNow = useCallback(async (): Promise<string | null> => {
    // Wait for the save already going out; it may have covered our changes.
    while (inFlight.current) {
      await inFlight.current.catch(() => null);
    }
    const { payload: body, serialized: key } = latest.current;
    if (stopped.current || key === lastSaved.current) return draftIdRef.current;

    setStatus("saving");
    const request = (async () => {
      const id = draftIdRef.current;
      const saved = id
        ? await ipdAdmissionsService.updateAdmissionDraft(id, body)
        : await ipdAdmissionsService.createAdmissionDraft(body);
      draftIdRef.current = saved.id;
      setDraftId(saved.id);
      lastSaved.current = key;
      setSavedAt(new Date());
      setStatus("saved");
      return saved.id;
    })();
    inFlight.current = request;
    try {
      return await request;
    } catch (error) {
      setStatus("error");
      throw error;
    } finally {
      inFlight.current = null;
    }
  }, []);

  const schedule = useCallback(
    (delay: number) => {
      clearTimer();
      timer.current = setTimeout(() => {
        saveNow().catch(() => schedule(RETRY_DELAY_MS));
      }, delay);
    },
    [saveNow],
  );

  // Debounced save whenever the form changes.
  useEffect(() => {
    if (syncOnNextRender.current) {
      syncOnNextRender.current = false;
      lastSaved.current = serialized;
      return;
    }
    if (!enabled || stopped.current || serialized === lastSaved.current) return;
    schedule(SAVE_DELAY_MS);
  }, [serialized, enabled, schedule]);

  // Moving to another step saves at once.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    if (enabled && !stopped.current && latest.current.serialized !== lastSaved.current) {
      schedule(0);
    }
    // Only the step itself should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveImmediately]);

  useEffect(() => clearTimer, []);

  const hasUnsavedChanges = enabled && serialized !== lastSaved.current;

  // Closing the browser tab with unsaved typing asks first.
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedChanges]);

  /** Saves anything pending now; resolves to the draft id (null if none). */
  const flush = useCallback(async (): Promise<string | null> => {
    clearTimer();
    if (!enabled) {
      while (inFlight.current) await inFlight.current.catch(() => null);
      return draftIdRef.current;
    }
    return saveNow();
  }, [enabled, saveNow]);

  /** Takes over a resumed draft without saving it straight back. */
  const adopt = useCallback((id: string) => {
    clearTimer();
    stopped.current = false;
    draftIdRef.current = id;
    setDraftId(id);
    syncOnNextRender.current = true;
    setStatus("saved");
    setSavedAt(new Date());
  }, []);

  /** Stops saving and forgets the draft (the admission has deleted it). */
  const forget = useCallback(() => {
    clearTimer();
    stopped.current = true;
    draftIdRef.current = null;
    lastSaved.current = null;
    setDraftId(null);
    setStatus("idle");
  }, []);

  /** Deletes the draft on the server and starts afresh. */
  const discard = useCallback(async () => {
    clearTimer();
    while (inFlight.current) await inFlight.current.catch(() => null);
    const id = draftIdRef.current;
    draftIdRef.current = null;
    lastSaved.current = null;
    setDraftId(null);
    setStatus("idle");
    setSavedAt(null);
    if (id) await ipdAdmissionsService.deleteAdmissionDraft(id);
  }, []);

  return { draftId, status, savedAt, hasUnsavedChanges, flush, adopt, forget, discard };
}
