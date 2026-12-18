'use client';

import { buildApiUrl } from './http';

/**
 * The counter's live link to the consulting room.
 *
 * A prescription is finalised upstairs and the patient starts walking. Until
 * this existed the terminal polled, so "the prescription is with the pharmacy"
 * was true somewhere between now and the next refresh - and on that walk, the
 * gap is the whole feature.
 *
 * The API pushes these events over a WebSocket too, and the main tenant
 * frontend uses it. This app cannot: it reaches the API through its own Next
 * proxy, and a Next proxy forwards requests but not protocol upgrades. So it
 * takes the same events over Server-Sent Events, which is an ordinary GET and
 * rides the proxy - and therefore the session cookie and the tenant header -
 * exactly like every other call this app makes.
 *
 * Nothing clinical arrives here. An event names what happened and which record
 * it was; the listener refetches through the permission-gated endpoint.
 */

export type PharmacyQueueEvent =
  | { type: 'prescription.queued'; consultationId: string | null }
  | { type: 'prescription.dispensed'; consultationId: string | null }
  | { type: 'refill.confirmed'; reorderRequestId: string | null };

const QUEUE_STREAM_PATH = '/pharmacy/queue/stream';

/** Backoff between reconnects, in ms. A counter runs all day and networks blink. */
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

function isQueueEvent(value: unknown): value is PharmacyQueueEvent {
  if (!value || typeof value !== 'object') return false;
  const type = (value as { type?: unknown }).type;
  return (
    type === 'prescription.queued' ||
    type === 'prescription.dispensed' ||
    type === 'refill.confirmed'
  );
}

export interface QueueStreamHandlers {
  onEvent: (event: PharmacyQueueEvent) => void;
  /**
   * Whether the stream is currently carrying events. Screens use this to say
   * "live" honestly rather than claiming it while disconnected.
   */
  onStatusChange?: (isLive: boolean) => void;
}

/**
 * Subscribe until the returned function is called.
 *
 * Returns a no-op teardown when there is no `EventSource` - a server render,
 * or a browser old enough not to have it. A terminal that cannot stream is not
 * broken; it is the terminal we had last week, refreshing on its timer.
 */
export function subscribeToPharmacyQueue(handlers: QueueStreamHandlers): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  let source: EventSource | null = null;
  let retryTimer: number | null = null;
  let attempt = 0;
  let stopped = false;

  const setLive = (isLive: boolean) => {
    if (!stopped) handlers.onStatusChange?.(isLive);
  };

  const scheduleRetry = () => {
    if (stopped || retryTimer !== null) return;
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]!;
    attempt += 1;
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  };

  const connect = () => {
    if (stopped) return;

    try {
      source = new EventSource(buildApiUrl(QUEUE_STREAM_PATH));
    } catch {
      // Constructing it can throw on a malformed URL only; there is nothing to
      // retry into, so leave the screen on its refresh timer.
      setLive(false);
      return;
    }

    source.onopen = () => {
      // Reaching the server resets the backoff, so a day-long outage followed
      // by a blip does not start the next reconnect a minute out.
      attempt = 0;
      setLive(true);
    };

    source.onmessage = (message: MessageEvent<string>) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(message.data);
      } catch {
        // A frame we cannot read is not worth interrupting a sale for.
        return;
      }
      if (isQueueEvent(parsed)) {
        handlers.onEvent(parsed);
      }
    };

    source.onerror = () => {
      setLive(false);
      // `EventSource` retries transport errors itself, but closes for good on
      // an HTTP error - an expired session, most often. Reconnect by hand in
      // that case so the counter recovers once the operator signs in again,
      // slowly enough that a restarting API does not face a retry storm.
      if (source?.readyState === EventSource.CLOSED) {
        source.close();
        source = null;
        scheduleRetry();
      }
    };
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    source?.close();
    source = null;
  };
}
