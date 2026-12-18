import assert from "node:assert/strict";
import test, { beforeEach, afterEach } from "node:test";

/**
 * The counter's live link, tested through a stand-in `EventSource`.
 *
 * What matters here is not that a stream works - the browser's does - but that
 * this terminal survives the two things a counter machine actually meets: a
 * session that expires while the till is idle, and an API that restarts under
 * it. Both close the stream for good, and both must end with the queue moving
 * again rather than a screen that has quietly stopped updating.
 */

type Listener = (() => void) | null;

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static readonly CONNECTING = CONNECTING;
  static readonly OPEN = OPEN;
  static readonly CLOSED = CLOSED;

  readonly url: string;
  readyState = CONNECTING;
  closed = false;
  onopen: Listener = null;
  onerror: Listener = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
    this.readyState = CLOSED;
  }

  /** The server accepted the subscription. */
  open(): void {
    this.readyState = OPEN;
    this.onopen?.();
  }

  emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  emitRaw(data: string): void {
    this.onmessage?.({ data });
  }

  /** A transport blip: the browser retries this one by itself. */
  stumble(): void {
    this.readyState = CONNECTING;
    this.onerror?.();
  }

  /** An HTTP error - an expired session, most often. This one stays dead. */
  fail(): void {
    this.readyState = CLOSED;
    this.onerror?.();
  }
}

type TimerCallback = () => void;

/** Scheduled reconnects, run on demand so the suite never actually waits. */
const pendingTimers = new Map<number, TimerCallback>();
let nextTimerId = 1;

function runPendingTimers(): void {
  const due = [...pendingTimers.entries()];
  pendingTimers.clear();
  for (const [, callback] of due) callback();
}

let subscribeToPharmacyQueue: typeof import("./queueStream").subscribeToPharmacyQueue;

beforeEach(async () => {
  FakeEventSource.instances = [];
  pendingTimers.clear();
  nextTimerId = 1;

  const fakeWindow = {
    setTimeout: (callback: TimerCallback) => {
      const id = nextTimerId++;
      pendingTimers.set(id, callback);
      return id;
    },
    clearTimeout: (id: number) => {
      pendingTimers.delete(id);
    },
  };

  Object.assign(globalThis, {
    window: fakeWindow,
    EventSource: FakeEventSource,
  });

  ({ subscribeToPharmacyQueue } = await import("./queueStream"));
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "EventSource");
});

const latest = () => FakeEventSource.instances.at(-1)!;

test("subscribes to the queue stream through the app's own proxy", () => {
  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  // A relative URL, so the request carries the session cookie and the tenant
  // header this app's proxy adds. An absolute backend URL would carry neither.
  assert.equal(latest().url, "/api/v1/pharmacy/queue/stream");
  stop();
});

test("hands a queued prescription to the caller", () => {
  const seen: unknown[] = [];
  const stop = subscribeToPharmacyQueue({ onEvent: (event) => seen.push(event) });

  latest().emit({ type: "prescription.queued", consultationId: "appt-1" });

  assert.deepEqual(seen, [
    { type: "prescription.queued", consultationId: "appt-1" },
  ]);
  stop();
});

test("passes on every event the queue publishes", () => {
  const seen: string[] = [];
  const stop = subscribeToPharmacyQueue({
    onEvent: (event) => seen.push(event.type),
  });

  latest().emit({ type: "prescription.queued", consultationId: "a" });
  latest().emit({ type: "prescription.dispensed", consultationId: "a" });
  latest().emit({ type: "refill.confirmed", reorderRequestId: "r" });

  assert.deepEqual(seen, [
    "prescription.queued",
    "prescription.dispensed",
    "refill.confirmed",
  ]);
  stop();
});

// A frame we cannot read must not interrupt a sale.
test("ignores a frame that is not a queue event", () => {
  const seen: unknown[] = [];
  const stop = subscribeToPharmacyQueue({ onEvent: (event) => seen.push(event) });

  latest().emitRaw("not json at all");
  latest().emit({ type: "something.else" });
  latest().emit({ hello: "world" });
  latest().emitRaw("null");

  assert.deepEqual(seen, []);
  stop();
});

test("reports live only while the stream is actually carrying events", () => {
  const status: boolean[] = [];
  const stop = subscribeToPharmacyQueue({
    onEvent: () => {},
    onStatusChange: (isLive) => status.push(isLive),
  });

  latest().open();
  latest().fail();

  assert.deepEqual(status, [true, false]);
  stop();
});

/**
 * The session expired overnight. `EventSource` gives up for good on an HTTP
 * error, so without a manual retry the counter would come back to a screen
 * that never updates again.
 */
test("reconnects after the stream is closed for good", () => {
  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  latest().open();
  latest().fail();
  assert.equal(FakeEventSource.instances.length, 1);

  runPendingTimers();

  assert.equal(FakeEventSource.instances.length, 2);
  stop();
});

// The browser retries these itself; a second connection of ours would leave
// two streams open on one counter.
test("leaves a transport blip to the browser", () => {
  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  latest().open();
  latest().stumble();
  runPendingTimers();

  assert.equal(FakeEventSource.instances.length, 1);
  stop();
});

// A restarting API must not be met with a retry storm from every till.
test("backs off further on each failed reconnect", () => {
  const delays: number[] = [];
  (globalThis as unknown as { window: { setTimeout: unknown } }).window.setTimeout =
    (callback: TimerCallback, delay: number) => {
      delays.push(delay);
      const id = nextTimerId++;
      pendingTimers.set(id, callback);
      return id;
    };

  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  for (let i = 0; i < 3; i += 1) {
    latest().fail();
    runPendingTimers();
  }

  assert.deepEqual(delays, [2_000, 5_000, 15_000]);
  stop();
});

// Otherwise a counter that blinks once an hour would creep out to the longest
// delay and stay there.
test("resets the backoff once a connection succeeds", () => {
  const delays: number[] = [];
  (globalThis as unknown as { window: { setTimeout: unknown } }).window.setTimeout =
    (callback: TimerCallback, delay: number) => {
      delays.push(delay);
      const id = nextTimerId++;
      pendingTimers.set(id, callback);
      return id;
    };

  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  latest().fail();
  runPendingTimers();
  latest().fail();
  runPendingTimers();

  latest().open();
  latest().fail();
  runPendingTimers();

  assert.deepEqual(delays, [2_000, 5_000, 2_000]);
  stop();
});

test("closes the stream and cancels any pending retry when told to stop", () => {
  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });
  const source = latest();

  source.fail();
  stop();
  runPendingTimers();

  assert.equal(source.closed, true);
  assert.equal(FakeEventSource.instances.length, 1);
});

test("delivers nothing to a caller that has unsubscribed", () => {
  const seen: unknown[] = [];
  const stop = subscribeToPharmacyQueue({
    onEvent: () => {},
    onStatusChange: (isLive) => seen.push(isLive),
  });

  stop();
  latest().open();

  assert.deepEqual(seen, []);
});

test("does nothing where there is no EventSource to use", () => {
  Reflect.deleteProperty(globalThis, "EventSource");

  const stop = subscribeToPharmacyQueue({ onEvent: () => {} });

  assert.equal(FakeEventSource.instances.length, 0);
  assert.doesNotThrow(() => stop());
});
