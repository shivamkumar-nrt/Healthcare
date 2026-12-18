import type { PharmacyPosCheckoutPayload } from "@/services/pharmacy.service";

/**
 * Bills taken while the connection was down.
 *
 * §14 asks that billing continue through an outage and that transactions queue
 * and sync on reconnection. The queue is the easy half. The hard half is what
 * happens to the invoice number, and the decision this module encodes is:
 *
 *   **The server keeps sole ownership of the invoice series.**
 *
 * A queued bill carries no invoice number. It gets one when it reaches the
 * server, from the same locked counter every online bill uses, so the series is
 * gap-free by construction rather than by reconciliation. The alternative —
 * leasing blocks of numbers to each terminal — makes the number real
 * immediately, but a terminal that never returns its unused block leaves a
 * permanent hole in a statutory series, and that hole is discovered by an
 * auditor rather than by us.
 *
 * The cost is stated plainly: during an outage the customer's slip carries a
 * local reference and is not yet a numbered tax invoice. For short outages that
 * is the better trade; for a clinic that expects to be offline for days, it is
 * not, and they should be told so rather than surprised.
 */

export type QueuedBillStatus = "pending" | "syncing" | "failed";

export interface QueuedBill {
  /** Also the `clientRequestId`, so a retry cannot become a second sale. */
  id: string;
  /** What the counter would have sent, verbatim. */
  payload: PharmacyPosCheckoutPayload;
  /** When the counter actually took the money. */
  takenAt: string;
  /** A human reference for the slip, since there is no invoice number yet. */
  localReference: string;
  status: QueuedBillStatus;
  attempts: number;
  lastError: string | null;
}

export interface QueueState {
  bills: QueuedBill[];
}

export const emptyQueue = (): QueueState => ({ bills: [] });

/**
 * How many attempts before a bill stops retrying on its own.
 *
 * A bill that has failed this many times is not going to succeed by being sent
 * again — something about it is wrong, and hammering the server hides that.
 * It stays in the queue, visibly failed, for a person to look at.
 */
export const MAX_SYNC_ATTEMPTS = 5;

/**
 * The most bills to hold before refusing to take more offline.
 *
 * Storage is finite and a silently truncated queue loses money. A counter that
 * hits this ceiling is told to stop rather than allowed to keep billing into a
 * queue that will drop the earliest entries.
 */
export const MAX_QUEUE_LENGTH = 200;

export interface EnqueueResult {
  state: QueueState;
  accepted: boolean;
  reason: string | null;
}

export function enqueueBill(
  state: QueueState,
  bill: Omit<QueuedBill, "status" | "attempts" | "lastError">,
): EnqueueResult {
  if (state.bills.some((queued) => queued.id === bill.id)) {
    // Already queued. Silently accepting would let a double-submit become two
    // bills the moment the connection returns.
    return { state, accepted: true, reason: null };
  }

  if (state.bills.length >= MAX_QUEUE_LENGTH) {
    return {
      state,
      accepted: false,
      reason: `The offline queue is full at ${MAX_QUEUE_LENGTH} bills. Restore the connection before taking more.`,
    };
  }

  return {
    state: {
      bills: [
        ...state.bills,
        { ...bill, status: "pending", attempts: 0, lastError: null },
      ],
    },
    accepted: true,
    reason: null,
  };
}

/**
 * The next bill to send.
 *
 * Oldest first, and never one that has exhausted its attempts. Order matters
 * beyond tidiness: bills reach the server in the sequence they were taken, so
 * the invoice numbers they receive run in the same order as the sales.
 */
export function nextToSync(state: QueueState): QueuedBill | null {
  return (
    state.bills.find(
      (bill) =>
        bill.status !== "syncing" && bill.attempts < MAX_SYNC_ATTEMPTS,
    ) ?? null
  );
}

export function markSyncing(state: QueueState, id: string): QueueState {
  return {
    bills: state.bills.map((bill) =>
      bill.id === id
        ? { ...bill, status: "syncing", attempts: bill.attempts + 1 }
        : bill,
    ),
  };
}

/** A bill that reached the server leaves the queue entirely. */
export function markSynced(state: QueueState, id: string): QueueState {
  return { bills: state.bills.filter((bill) => bill.id !== id) };
}

export function markFailed(
  state: QueueState,
  id: string,
  error: string,
): QueueState {
  return {
    bills: state.bills.map((bill) =>
      bill.id === id ? { ...bill, status: "failed", lastError: error } : bill,
    ),
  };
}

/** Put a stuck bill back in line, which is the only way past the attempt cap. */
export function retryBill(state: QueueState, id: string): QueueState {
  return {
    bills: state.bills.map((bill) =>
      bill.id === id
        ? { ...bill, status: "pending", attempts: 0, lastError: null }
        : bill,
    ),
  };
}

export interface QueueSummary {
  total: number;
  pending: number;
  failed: number;
  /** Bills that will not retry without someone intervening. */
  stuck: number;
  oldestTakenAt: string | null;
}

export function summarise(state: QueueState): QueueSummary {
  const stuck = state.bills.filter(
    (bill) => bill.attempts >= MAX_SYNC_ATTEMPTS,
  );
  return {
    total: state.bills.length,
    pending: state.bills.filter((bill) => bill.status === "pending").length,
    failed: state.bills.filter((bill) => bill.status === "failed").length,
    stuck: stuck.length,
    oldestTakenAt:
      state.bills.reduce<string | null>(
        (oldest, bill) =>
          oldest === null || bill.takenAt < oldest ? bill.takenAt : oldest,
        null,
      ) ?? null,
  };
}

/**
 * The reference printed on an offline slip.
 *
 * Deliberately not shaped like an invoice number: `OFF-` says on its face that
 * this is not yet a tax invoice, so nobody files it as one. The terminal
 * segment keeps two counters from minting the same reference during the same
 * outage.
 */
export function buildLocalReference(
  terminalId: string,
  sequence: number,
): string {
  return `OFF-${terminalId}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Whether a failure is worth retrying.
 *
 * A rejected bill — bad data, a batch that no longer exists — will be rejected
 * identically forever, and retrying it buries the one thing a person needs to
 * see. Only a transport failure is worth sending again.
 */
export function isRetryable(status: number | null): boolean {
  if (status === null) return true; // never reached the server
  if (status >= 500) return true; // the server broke, not the bill
  if (status === 408 || status === 429) return true; // timeout or backpressure
  return false;
}
