"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptyQueue,
  enqueueBill,
  isRetryable,
  markFailed,
  markSynced,
  markSyncing,
  nextToSync,
  retryBill,
  summarise,
  type QueueState,
  type QueueSummary,
} from "@/components/tenant/features/pharmacy/pharmacy-offline-queue";
import {
  pharmacyService,
  type PharmacyPosCheckoutPayload,
} from "@/services/pharmacy.service";

const STORAGE_KEY = "klinivate.pharmacy.offlineBills.v1";
const TERMINAL_KEY = "klinivate.pharmacy.terminalId";

/**
 * A stable id for this browser, so two counters cannot mint the same local
 * reference during the same outage.
 *
 * Persisted rather than generated per session: a terminal that reloads
 * mid-outage must keep its identity, or its references collide with its own.
 */
function resolveTerminalId(): string {
  if (typeof window === "undefined") return "T0";
  const existing = window.localStorage.getItem(TERMINAL_KEY);
  if (existing) return existing;
  const minted = `T${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  window.localStorage.setItem(TERMINAL_KEY, minted);
  return minted;
}

function loadQueue(): QueueState {
  if (typeof window === "undefined") return emptyQueue();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyQueue();
    const parsed = JSON.parse(raw) as QueueState;
    return Array.isArray(parsed?.bills) ? parsed : emptyQueue();
  } catch {
    console.warn("Offline bill queue could not be read; starting empty.");
    return emptyQueue();
  }
}

function saveQueue(state: QueueState): boolean {
  if (typeof window === "undefined") return true;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    // Storage full or blocked. The caller must know, because a bill it thinks
    // is queued would not survive a refresh.
    return false;
  }
}

export interface OfflineBillsApi {
  isOnline: boolean;
  summary: QueueSummary;
  bills: QueueState["bills"];
  terminalId: string;
  /** Queue a bill taken while the connection was down. */
  queueBill: (
    payload: PharmacyPosCheckoutPayload,
    localReference: string,
  ) => { accepted: boolean; reason: string | null; id: string };
  /** Send whatever is queued, oldest first. */
  syncNow: () => Promise<void>;
  retry: (id: string) => void;
  isSyncing: boolean;
}

/**
 * Billing through an outage.
 *
 * The queue is persisted to `localStorage` rather than held in memory: an
 * outage that outlasts a browser refresh is exactly the case this exists for,
 * and a queue that evaporates on reload would lose real money.
 *
 * Sending is strictly one at a time and oldest first. Bills reach the server in
 * the order they were taken, so the invoice numbers they are given run in the
 * same order as the sales — which is the whole reason the server keeps sole
 * ownership of the series.
 */
export function useOfflineBills(): OfflineBillsApi {
  const [queue, setQueue] = useState<QueueState>(emptyQueue);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const terminalIdRef = useRef<string>("T0");
  /** Guards against two syncs running at once and sending a bill twice. */
  const syncingRef = useRef(false);

  useEffect(() => {
    terminalIdRef.current = resolveTerminalId();
    setQueue(loadQueue());
    setIsOnline(navigator.onLine);

    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const persist = useCallback((next: QueueState) => {
    setQueue(next);
    return saveQueue(next);
  }, []);

  const queueBill = useCallback(
    (payload: PharmacyPosCheckoutPayload, localReference: string) => {
      // The id is also the clientRequestId, so however many times this bill is
      // retried the server recognises it as one sale.
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const current = loadQueue();
      const result = enqueueBill(current, {
        id,
        payload: { ...payload, clientRequestId: id },
        takenAt: new Date().toISOString(),
        localReference,
      });

      if (!result.accepted) {
        return { accepted: false, reason: result.reason, id };
      }

      const stored = persist(result.state);
      if (!stored) {
        return {
          accepted: false,
          reason:
            "This bill could not be saved for later — browser storage is full or blocked.",
          id,
        };
      }

      return { accepted: true, reason: null, id };
    },
    [persist],
  );

  const syncNow = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);

    try {
      let state = loadQueue();

      // One at a time and oldest first. Sending in parallel would hand the
      // server bills out of order, and the invoice numbers with them.
      for (;;) {
        const bill = nextToSync(state);
        if (!bill) break;

        state = markSyncing(state, bill.id);
        persist(state);

        try {
          await pharmacyService.createPosCheckout({
            ...bill.payload,
            clientRequestId: bill.id,
            takenOfflineAt: bill.takenAt,
          });
          state = markSynced(state, bill.id);
          persist(state);
        } catch (error) {
          const rawStatus =
            typeof error === "object" && error !== null && "status" in error
              ? Number((error as { status?: unknown }).status)
              : null;
          const status =
            rawStatus === null || Number.isNaN(rawStatus) ? null : rawStatus;
          const message =
            error instanceof Error ? error.message : "Failed to sync";

          state = markFailed(state, bill.id, message);
          persist(state);

          // A bill the server refused will be refused identically forever.
          // Stopping here keeps it visible instead of burying it under retries
          // of everything behind it.
          if (!isRetryable(status)) {
            break;
          }
        }
      }
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [persist]);

  const pendingCount = queue.bills.length;

  // Drain whatever is waiting as soon as the connection returns.
  useEffect(() => {
    if (!isOnline) return;
    if (pendingCount === 0) return;
    void syncNow();
    // Keyed on the count rather than the array: re-running on every status
    // change inside a bill would restart the drain mid-flight.
  }, [isOnline, pendingCount, syncNow]);

  return {
    isOnline,
    summary: summarise(queue),
    bills: queue.bills,
    terminalId: terminalIdRef.current,
    queueBill,
    syncNow,
    retry: (id: string) => persist(retryBill(loadQueue(), id)),
    isSyncing,
  };
}
