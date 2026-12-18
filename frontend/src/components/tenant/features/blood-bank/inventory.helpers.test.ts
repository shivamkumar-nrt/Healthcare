import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStatusMatrix,
  expiryTone,
  getInventoryRowActions,
  parseInventoryTab,
  readNearExpiryMeta,
  summarizeByStatus,
  toPlainFilterQuery,
} from "./inventory.helpers.ts";

const ALL = () => true;
const NONE = () => false;
const onlyStatus = (slug: string) => slug === "tenant:blood_bank.inventory:status";

test("AVAILABLE offers quarantine and move, never release", () => {
  const actions = getInventoryRowActions("AVAILABLE", ALL);
  assert.ok(actions.includes("quarantine"));
  assert.ok(actions.includes("move"));
  assert.ok(!actions.includes("release"));
});

test("QUARANTINE offers release and move, never quarantine", () => {
  const actions = getInventoryRowActions("QUARANTINE", ALL);
  assert.ok(actions.includes("release"));
  assert.ok(actions.includes("move"));
  assert.ok(!actions.includes("quarantine"));
});

test("RESERVED and RETURNED only allow moving", () => {
  for (const status of ["RESERVED", "RETURNED"]) {
    assert.deepEqual(getInventoryRowActions(status, onlyStatus), ["view", "move"]);
  }
});

test("terminal and out-of-stock statuses are view-only", () => {
  for (const status of [
    "ISSUED",
    "TRANSFUSED",
    "TRANSFERRED",
    "EXPIRED",
    "DISPOSAL_PENDING",
    "DISPOSED",
    "REJECTED",
  ]) {
    assert.deepEqual(getInventoryRowActions(status, ALL), [
      "view",
      "qr",
      "label",
    ]);
  }
});

test("without inventory:status no mutation is offered", () => {
  assert.deepEqual(getInventoryRowActions("AVAILABLE", NONE), ["view"]);
});

test("qr actions follow qr permissions independently", () => {
  const readOnly = (slug: string) => slug === "tenant:blood_bank.qr:read";
  assert.deepEqual(getInventoryRowActions("AVAILABLE", readOnly), ["view", "qr"]);
});

test("expiryTone flags expired red and the configured window orange", () => {
  assert.equal(expiryTone(-1, 48), "danger");
  assert.equal(expiryTone(0, 48), "orange");
  assert.equal(expiryTone(48, 48), "orange");
  assert.equal(expiryTone(49, 48), "neutral");
  assert.equal(expiryTone(null, 48), "neutral");
});

test("expiryTone only flags expiry when the window is unknown", () => {
  assert.equal(expiryTone(2, null), "neutral");
  assert.equal(expiryTone(-2, null), "danger");
  assert.equal(expiryTone(2, 0), "neutral");
});

test("toPlainFilterQuery rewrites filter.X=$eq:V and keeps paging keys", () => {
  const out = new URLSearchParams(
    toPlainFilterQuery(
      "page=2&limit=10&search=U-1&sortBy=expiresAt%3AASC&filter.status=%24eq%3AAVAILABLE&filter.nearExpiry=%24eq%3Atrue",
    ),
  );
  assert.equal(out.get("status"), "AVAILABLE");
  assert.equal(out.get("nearExpiry"), "true");
  assert.equal(out.get("page"), "2");
  assert.equal(out.get("sortBy"), "expiresAt:ASC");
  assert.equal(out.get("filter.status"), null);
});

test("readNearExpiryMeta tolerates absent and malformed meta", () => {
  assert.equal(readNearExpiryMeta(undefined), null);
  assert.equal(readNearExpiryMeta({ nearExpiry: "x" }), null);
  assert.deepEqual(
    readNearExpiryMeta({
      nearExpiry: { applied: false, withinHours: null, reason: "not configured" },
    }),
    { applied: false, withinHours: null, reason: "not configured" },
  );
});

test("parseInventoryTab defaults to components", () => {
  assert.equal(parseInventoryTab("units"), "units");
  assert.equal(parseInventoryTab("nonsense"), "components");
  assert.equal(parseInventoryTab(null), "components");
});

test("summary totals and matrix aggregate counts", () => {
  const rows = [
    { bloodGroup: "A+", componentCode: "PRBC", status: "AVAILABLE", count: 3 },
    { bloodGroup: "A+", componentCode: "FFP", status: "AVAILABLE", count: 2 },
    { bloodGroup: "O-", componentCode: "PRBC", status: "QUARANTINE", count: 1 },
  ];
  assert.deepEqual(summarizeByStatus(rows), { AVAILABLE: 5, QUARANTINE: 1 });
  const matrix = buildStatusMatrix(rows, ["A+", "O-"], ["AVAILABLE", "QUARANTINE"]);
  assert.deepEqual(matrix[0], {
    bloodGroup: "A+",
    counts: { AVAILABLE: 5, QUARANTINE: 0 },
    total: 5,
  });
  assert.equal(matrix[1].counts.QUARANTINE, 1);
});
