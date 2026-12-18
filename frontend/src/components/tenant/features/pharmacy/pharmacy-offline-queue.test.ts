import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildLocalReference,
  emptyQueue,
  enqueueBill,
  isRetryable,
  markFailed,
  markSynced,
  markSyncing,
  MAX_QUEUE_LENGTH,
  MAX_SYNC_ATTEMPTS,
  nextToSync,
  retryBill,
  summarise,
  type QueueState,
} from "./pharmacy-offline-queue.ts";

const bill = (id: string, takenAt = "2026-08-20T10:00:00.000Z") => ({
  id,
  payload: {
    customerType: "walkin" as const,
    paymentMethod: "Cash" as const,
    items: [{ medicineId: "med-1", qty: 1 }],
  },
  takenAt,
  localReference: `OFF-T1-${id}`,
});

const queueOf = (...ids: string[]): QueueState =>
  ids.reduce(
    (state, id) => enqueueBill(state, bill(id)).state,
    emptyQueue(),
  );

describe("enqueueBill", () => {
  it("takes a bill and marks it pending", () => {
    const { state, accepted } = enqueueBill(emptyQueue(), bill("a"));
    assert.equal(accepted, true);
    assert.equal(state.bills.length, 1);
    assert.equal(state.bills[0].status, "pending");
    assert.equal(state.bills[0].attempts, 0);
  });

  it("refuses to queue the same bill twice", () => {
    // A double-submit while offline must not become two sales on reconnect.
    const once = enqueueBill(emptyQueue(), bill("a")).state;
    const twice = enqueueBill(once, bill("a"));
    assert.equal(twice.state.bills.length, 1);
    assert.equal(twice.accepted, true);
  });

  it("refuses new bills once the queue is full, rather than dropping old ones", () => {
    let state = emptyQueue();
    for (let index = 0; index < MAX_QUEUE_LENGTH; index += 1) {
      state = enqueueBill(state, bill(`b${index}`)).state;
    }

    const overflow = enqueueBill(state, bill("one-too-many"));
    assert.equal(overflow.accepted, false);
    assert.match(overflow.reason ?? "", /queue is full/i);
    // The earliest bills are still there: silently dropping them loses money.
    assert.equal(overflow.state.bills.length, MAX_QUEUE_LENGTH);
    assert.equal(overflow.state.bills[0].id, "b0");
  });
});

describe("nextToSync", () => {
  it("sends the oldest bill first, so numbers follow the sales", () => {
    const state = queueOf("first", "second");
    assert.equal(nextToSync(state)?.id, "first");
  });

  it("skips a bill already in flight", () => {
    const state = markSyncing(queueOf("first", "second"), "first");
    assert.equal(nextToSync(state)?.id, "second");
  });

  it("stops offering a bill that has exhausted its attempts", () => {
    let state = queueOf("stuck");
    for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
      state = markSyncing(state, "stuck");
      state = markFailed(state, "stuck", "boom");
    }
    // Hammering the server hides the one thing a person needs to look at.
    assert.equal(nextToSync(state), null);
  });

  it("returns null on an empty queue", () => {
    assert.equal(nextToSync(emptyQueue()), null);
  });
});

describe("markSynced", () => {
  it("removes the bill entirely", () => {
    const state = markSynced(queueOf("a", "b"), "a");
    assert.deepEqual(
      state.bills.map((entry) => entry.id),
      ["b"],
    );
  });

  it("is harmless for a bill that is not there", () => {
    const state = markSynced(queueOf("a"), "ghost");
    assert.equal(state.bills.length, 1);
  });
});

describe("retryBill", () => {
  it("puts a stuck bill back in line", () => {
    let state = queueOf("stuck");
    for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
      state = markSyncing(state, "stuck");
      state = markFailed(state, "stuck", "boom");
    }
    assert.equal(nextToSync(state), null);

    state = retryBill(state, "stuck");
    assert.equal(nextToSync(state)?.id, "stuck");
    assert.equal(state.bills[0].attempts, 0);
    assert.equal(state.bills[0].lastError, null);
  });
});

describe("summarise", () => {
  it("counts what a counter needs to see", () => {
    let state = queueOf("a", "b", "c");
    state = markSyncing(state, "b");
    state = markFailed(state, "b", "network");

    const summary = summarise(state);
    assert.equal(summary.total, 3);
    assert.equal(summary.pending, 2);
    assert.equal(summary.failed, 1);
    assert.equal(summary.stuck, 0);
  });

  it("counts a bill that will not retry itself as stuck", () => {
    let state = queueOf("stuck");
    for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt += 1) {
      state = markSyncing(state, "stuck");
      state = markFailed(state, "stuck", "boom");
    }
    assert.equal(summarise(state).stuck, 1);
  });

  it("reports the oldest bill, which is how long the outage has run", () => {
    let state = emptyQueue();
    state = enqueueBill(state, bill("late", "2026-08-20T12:00:00.000Z")).state;
    state = enqueueBill(state, bill("early", "2026-08-20T09:00:00.000Z")).state;

    assert.equal(summarise(state).oldestTakenAt, "2026-08-20T09:00:00.000Z");
  });

  it("reports nothing outstanding on an empty queue", () => {
    const summary = summarise(emptyQueue());
    assert.equal(summary.total, 0);
    assert.equal(summary.oldestTakenAt, null);
  });
});

describe("buildLocalReference", () => {
  it("does not look like an invoice number", () => {
    // Anything shaped like the real series invites someone to file it as one.
    const reference = buildLocalReference("T1", 7);
    assert.equal(reference, "OFF-T1-0007");
    assert.ok(reference.startsWith("OFF-"));
  });

  it("keeps two terminals apart during the same outage", () => {
    assert.notEqual(
      buildLocalReference("T1", 3),
      buildLocalReference("T2", 3),
    );
  });
});

describe("isRetryable", () => {
  it("retries a request that never reached the server", () => {
    assert.equal(isRetryable(null), true);
  });

  it("retries a server fault or backpressure", () => {
    assert.equal(isRetryable(500), true);
    assert.equal(isRetryable(503), true);
    assert.equal(isRetryable(408), true);
    assert.equal(isRetryable(429), true);
  });

  it("does not retry a bill the server refused", () => {
    // A rejected bill is rejected identically forever; retrying buries it.
    assert.equal(isRetryable(400), false);
    assert.equal(isRetryable(401), false);
    assert.equal(isRetryable(404), false);
    assert.equal(isRetryable(409), false);
  });

  it("does not retry a success, which should never be asked", () => {
    assert.equal(isRetryable(200), false);
  });
});
