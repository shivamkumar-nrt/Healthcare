import test from "node:test";
import assert from "node:assert/strict";
import {
  addRecentScan,
  extractScanToken,
  isScanNotFoundMessage,
  parseRecentScans,
  scanActionTarget,
  timelineEventTone,
  type RecentScan,
} from "./scan.helpers.ts";

const TOKEN = "abcDEF1234567890_-abcdEF";

test("extracts a bare token and trims whitespace or the scanner newline", () => {
  assert.equal(extractScanToken(TOKEN), TOKEN);
  assert.equal(extractScanToken(`  ${TOKEN}\n`), TOKEN);
});

test("extracts from full and relative scan URLs", () => {
  assert.equal(extractScanToken(`https://x.klinivate.com/blood-bank/scan/${TOKEN}`), TOKEN);
  assert.equal(extractScanToken(`/blood-bank/scan/${TOKEN}`), TOKEN);
  assert.equal(extractScanToken(`/blood-bank/scan/${TOKEN}/`), TOKEN);
  assert.equal(extractScanToken(`/blood-bank/scan/${TOKEN}?x=1#y`), TOKEN);
});

test("garbage yields null", () => {
  for (const bad of [
    "",
    "   ",
    "short",
    "has spaces in the middle of it 1234",
    "https://example.com/other/path",
    "/blood-bank/scan/",
    "/blood-bank/scan/%E0%A4%A",
    "/blood-bank/scan/short",
    `${TOKEN}!!`,
    "a".repeat(65),
  ]) {
    assert.equal(extractScanToken(bad), null, bad);
  }
  assert.equal(extractScanToken(null), null);
  assert.equal(extractScanToken(undefined), null);
});

const scan = (n: number, kind: RecentScan["kind"] = "UNIT"): RecentScan => ({
  kind,
  unitNumber: `U-${n}`,
  componentNumber: kind === "COMPONENT" ? `C-${n}` : null,
  unitId: `unit-${n}`,
  componentId: kind === "COMPONENT" ? `comp-${n}` : null,
  scannedAt: "2026-10-05T10:00:00.000Z",
});

test("recent scans are newest first and de-duplicated", () => {
  let list: RecentScan[] = [];
  list = addRecentScan(list, scan(1));
  list = addRecentScan(list, scan(2));
  list = addRecentScan(list, scan(1));
  assert.deepEqual(list.map((s) => s.unitNumber), ["U-1", "U-2"]);
});

test("a unit and its component are separate entries", () => {
  let list = addRecentScan([], scan(1));
  list = addRecentScan(list, scan(1, "COMPONENT"));
  assert.equal(list.length, 2);
});

test("recent scans are capped at 10", () => {
  let list: RecentScan[] = [];
  for (let i = 1; i <= 15; i++) list = addRecentScan(list, scan(i));
  assert.equal(list.length, 10);
  assert.equal(list[0].unitNumber, "U-15");
  assert.equal(list[9].unitNumber, "U-6");
});

test("parseRecentScans survives corrupt storage and drops bad rows", () => {
  assert.deepEqual(parseRecentScans(null), []);
  assert.deepEqual(parseRecentScans("not json"), []);
  assert.deepEqual(parseRecentScans('{"a":1}'), []);
  const raw = JSON.stringify([scan(1), { kind: "UNIT" }, "x"]);
  assert.equal(parseRecentScans(raw).length, 1);
});

test("stored scans contain no token field", () => {
  const stored = JSON.stringify(addRecentScan([], scan(1)));
  assert.ok(!/token/i.test(stored));
});

test("scan actions only navigate or open a label", () => {
  const unit = { kind: "UNIT" as const, unitId: "u1", componentId: null };
  const component = { kind: "COMPONENT" as const, unitId: "u1", componentId: "c1" };
  assert.equal(scanActionTarget("PRINT_LABEL", unit).type, "label-pdf");
  assert.equal(scanActionTarget("VIEW", component).path, "/blood-bank/inventory/c1");
  assert.equal(scanActionTarget("VIEW", unit).path, "/blood-bank/inventory/units/u1");
  assert.equal(scanActionTarget("VIEW_HISTORY", component).path, "/blood-bank/inventory/units/u1");
  assert.equal(scanActionTarget("RECORD_TEST", unit).path, "/blood-bank/testing");
  assert.match(scanActionTarget("PROCESS_COMPONENTS", unit).path ?? "", /processUnit=u1/);
  assert.equal(scanActionTarget("QUARANTINE", component).path, "/blood-bank/inventory/c1");
});

test("timeline tone follows the event type", () => {
  assert.equal(timelineEventTone("REJECTED"), "danger");
  assert.equal(timelineEventTone("EXPIRED"), "danger");
  assert.equal(timelineEventTone("REACTION_REPORTED"), "danger");
  assert.equal(timelineEventTone("DISPOSED"), "neutral");
  assert.equal(timelineEventTone("QUARANTINED"), "warning");
  assert.equal(timelineEventTone("RELEASED"), "success");
  assert.equal(timelineEventTone("COLLECTED"), "info");
});

test("not-found phrasing is recognised, other errors are not", () => {
  assert.equal(isScanNotFoundMessage("QR code not recognised"), true);
  assert.equal(isScanNotFoundMessage("Blood unit not found"), true);
  assert.equal(isScanNotFoundMessage("Too many requests"), false);
  assert.equal(isScanNotFoundMessage(null), false);
});
