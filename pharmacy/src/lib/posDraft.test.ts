import assert from "node:assert/strict";
import test from "node:test";

import {
  hasFreshCookie,
  isEmptyDraft,
  isHardReload,
  isHardReloadKey,
  parseDraft,
  serializeDraft,
  type PosDraft,
} from "./posDraft";

const owner = { userId: "u1", pharmacyId: "p1" };

function draft(overrides: Partial<PosDraft> = {}): PosDraft {
  return {
    items: [],
    customer: { patientId: null, name: "", phone: "", doctorName: "" },
    isPatientPicked: false,
    fefoReasons: {},
    substitutedFor: {},
    remark: "",
    paymentMode: "Cash",
    linkedRx: null,
    rxAlerts: null,
    editing: null,
    ...overrides,
  };
}

const withLine = draft({ items: [{ key: "b1#1", quantity: 2 } as unknown as PosDraft["items"][number]] });

test("an empty counter saves nothing", () => {
  assert.equal(isEmptyDraft(draft()), true);
  assert.equal(serializeDraft(draft(), owner), null);
  assert.equal(isEmptyDraft(draft({ customer: { patientId: null, name: "Ravi", phone: "", doctorName: "" } })), false);
});

test("a saved bill comes back for the same user and counter", () => {
  const text = serializeDraft(withLine, owner);
  assert.ok(text);
  assert.deepEqual(parseDraft(text, owner), withLine);
});

test("another user or another counter does not get the bill", () => {
  const text = serializeDraft(withLine, owner);
  assert.equal(parseDraft(text, { userId: "u2", pharmacyId: "p1" }), null);
  assert.equal(parseDraft(text, { userId: "u1", pharmacyId: "p2" }), null);
  assert.equal(parseDraft(text, { userId: "u1", pharmacyId: null }), null);
});

test("unreadable or old saves are ignored", () => {
  assert.equal(parseDraft(null, owner), null);
  assert.equal(parseDraft("{not json", owner), null);
  assert.equal(parseDraft(JSON.stringify({ version: 0, ...owner, draft: withLine }), owner), null);
});

function headers(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

test("a hard reload is told apart from a plain one", () => {
  assert.equal(isHardReload(headers({ "sec-fetch-dest": "document", "cache-control": "no-cache", pragma: "no-cache" })), true);
  assert.equal(isHardReload(headers({ "sec-fetch-dest": "document", "cache-control": "max-age=0" })), false);
  assert.equal(isHardReload(headers({ "sec-fetch-dest": "document" })), false);
  // Data fetches made by the page are never a reload.
  assert.equal(isHardReload(headers({ "sec-fetch-dest": "empty", "cache-control": "no-cache" })), false);
});

test("the hard-reload cookie is found among others", () => {
  assert.equal(hasFreshCookie("a=1; kv-pos-fresh=1; b=2"), true);
  assert.equal(hasFreshCookie("a=1; kv-pos-freshness=1"), false);
  assert.equal(hasFreshCookie(""), false);
});

test("the hard-reload keys are caught on the page", () => {
  assert.equal(isHardReloadKey({ key: "R", ctrlKey: true, shiftKey: true }), true);
  assert.equal(isHardReloadKey({ key: "r", metaKey: true, shiftKey: true }), true);
  assert.equal(isHardReloadKey({ key: "F5", ctrlKey: true }), true);
  assert.equal(isHardReloadKey({ key: "F5", shiftKey: true }), true);
  // A plain reload keeps the bill.
  assert.equal(isHardReloadKey({ key: "r", ctrlKey: true }), false);
  assert.equal(isHardReloadKey({ key: "F5" }), false);
});
