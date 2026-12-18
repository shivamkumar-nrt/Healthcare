import assert from "node:assert/strict";
import test from "node:test";

import {
  ANALYTICS_REPORTS,
  REPORT_GATES,
  barPercent,
  csvCell,
  csvFileName,
  describeSealCheck,
  marginByCategory,
  parseAnalyticsReport,
  rollupClosingStock,
  resolveReport,
  sortRows,
  toCsv,
} from "./analyticsReports";
import { GATES, anyGateAllows, gateAllows, grantSlugsOf } from "./analyticsGates";
import type { AccessCheck } from "./analyticsGates";
import type { PermissionKey } from "./rbacStore";
import type { LedgerVerification } from "./api/analyticsApi";

/**
 * `/analytics?report=` is what the menu links to, so the key it reads and the
 * tab it falls back to are pinned here; so are the permission gates, because a
 * tab shown to a role the API refuses is a page of 403s that looks empty.
 */

const access = (keys: PermissionKey[], slugs: string[] = []): AccessCheck => ({
  hasAccess: (key) => keys.includes(key),
  hasSlug: (slug) => slugs.includes(slug),
});

test("the report query param opens the named report, and anything else the dashboard", () => {
  assert.equal(parseAnalyticsReport("sales"), "sales");
  assert.equal(parseAnalyticsReport(" Compliance "), "compliance");
  assert.equal(parseAnalyticsReport(null), "dashboard");
  assert.equal(parseAnalyticsReport(""), "dashboard");
  assert.equal(parseAnalyticsReport("gstr1"), "dashboard");
});

test("every report has gates, and every gate it names exists", () => {
  for (const report of ANALYTICS_REPORTS) {
    assert.ok(REPORT_GATES[report].length > 0, report);
    for (const gate of REPORT_GATES[report]) assert.ok(GATES[gate], `${report} → ${gate}`);
  }
});

test("a report the role cannot see falls back to the first one it can", () => {
  const allowed = new Set(["payment", "compliance"]);
  assert.equal(resolveReport("payment", (r) => allowed.has(r)), "payment");
  assert.equal(resolveReport("profit", (r) => allowed.has(r)), "payment");
  assert.equal(resolveReport("sales", () => false), null);
});

test("a gate opens on any one of its keys, or on its extra slug", () => {
  // reports/sales takes sales-records:read or stock.
  assert.equal(gateAllows(GATES.sales, access(["CAN_MANAGE_STOCK"])), true);
  assert.equal(
    gateAllows(GATES.sales, access([], ["tenant:nav.pharmacy.sales-records:read"])),
    true,
  );
  // CAN_VIEW_PATIENT_LOGS is granted by dispensing too, which this route refuses.
  assert.equal(gateAllows(GATES.sales, access(["CAN_VIEW_PATIENT_LOGS"])), false);
  // Margin is costs only - accounting alone is refused by the API.
  assert.equal(gateAllows(GATES.margin, access(["CAN_VIEW_ACCOUNTING"])), false);
  assert.equal(gateAllows(GATES.margin, access(["CAN_VIEW_COSTS"])), true);
});

test("a tab shows when any one of its reads is allowed", () => {
  // Compliance: a counter role holds dispensing, so the H1 count alone opens it.
  assert.equal(anyGateAllows(REPORT_GATES.compliance, access(["CAN_CREATE_POS_BILL"])), true);
  assert.equal(anyGateAllows(REPORT_GATES.profit, access(["CAN_CREATE_POS_BILL"])), false);
});

test("the help line offers every slug that would open the tab, once", () => {
  assert.deepEqual(grantSlugsOf(["patientCredit", "dayEnd"]), [
    "tenant:pharmacy.billing:payment",
    "tenant:pharmacy.accounting:read",
  ]);
});

test("sorting puts empty cells last both ways and keeps ties in server order", () => {
  const rows = [
    { id: "a", v: 5 },
    { id: "b", v: null },
    { id: "c", v: 12 },
    { id: "d", v: 5 },
  ];
  assert.deepEqual(sortRows(rows, (r) => r.v, "DESC").map((r) => r.id), ["c", "a", "d", "b"]);
  assert.deepEqual(sortRows(rows, (r) => r.v, "ASC").map((r) => r.id), ["a", "d", "c", "b"]);
});

test("text sorts naturally, so item 10 follows item 9", () => {
  const rows = ["Item 10", "item 9", "Amoxicillin"].map((label) => ({ label }));
  assert.deepEqual(
    sortRows(rows, (r) => r.label, "ASC").map((r) => r.label),
    ["Amoxicillin", "item 9", "Item 10"],
  );
});

test("CSV cells are quoted where needed and formulas are defused", () => {
  assert.equal(csvCell("Paracetamol 500"), "Paracetamol 500");
  assert.equal(csvCell('Tab, "strip"'), '"Tab, ""strip"""');
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("-12"), "'-12");
  assert.equal(csvCell(-12.5), "-12.5");
  assert.equal(csvCell(Number.NaN), "");
  assert.equal(csvCell(null), "");
});

test("a CSV has a header row and CRLF line ends", () => {
  const csv = toCsv(
    [
      { label: "Item", value: (r: { name: string; qty: number }) => r.name },
      { label: "Qty", value: (r: { name: string; qty: number }) => r.qty },
    ],
    [
      { name: "A", qty: 1 },
      { name: "B, C", qty: 2 },
    ],
  );
  assert.equal(csv, 'Item,Qty\r\nA,1\r\n"B, C",2');
});

test("file names carry the report and the period", () => {
  assert.equal(csvFileName("Sales by Item", "2026-09-01", "2026-09-24"), "sales-by-item-2026-09-01-to-2026-09-24.csv");
  assert.equal(csvFileName("Closing stock", undefined, "2026-09-24"), "closing-stock-2026-09-24.csv");
  assert.equal(csvFileName("!!!"), "report.csv");
});

test("bars never draw for nothing and never vanish for something", () => {
  assert.equal(barPercent(50, 100), 50);
  assert.equal(barPercent(0.1, 100000), 2);
  assert.equal(barPercent(-5, 100), 0);
  assert.equal(barPercent(5, 0), 0);
  assert.equal(barPercent(200, 100), 100);
});

test("closing stock rolls batch lines up to one line per item, biggest first", () => {
  const line = (medicineId: string, stockQty: number, stockValue: number) => ({
    medicineId,
    medicineName: medicineId.toUpperCase(),
    medicineCode: medicineId,
    category: null,
    stockQty,
    stockValue,
  });
  const rolled = rollupClosingStock([
    line("a", 10, 100.1),
    line("b", 5, 500),
    line("a", 4, 40.2),
    line("c", 0, 0),
  ]);
  assert.deepEqual(
    rolled.map((row) => [row.medicineId, row.batchLines, row.stockQty, row.stockValue]),
    [
      ["b", 1, 5, 500],
      ["a", 2, 14, 140.3],
    ],
  );
});

test("cost fields absent: closing stock rolls up with an unknown value, not zero, ordered by qty", () => {
  const line = (medicineId: string, stockQty: number, stockValue?: number) => ({
    medicineId,
    medicineName: medicineId.toUpperCase(),
    medicineCode: medicineId,
    category: null,
    stockQty,
    ...(stockValue === undefined ? {} : { stockValue }),
  });
  const rolled = rollupClosingStock([line("a", 10), line("b", 5), line("a", 4)]);
  assert.deepEqual(
    rolled.map((row) => [row.medicineId, row.batchLines, row.stockQty, row.stockValue]),
    [
      ["a", 2, 14, undefined],
      ["b", 1, 5, undefined],
    ],
  );
  // One line of an item without a value makes the item's total unknown.
  const mixed = rollupClosingStock([line("a", 1, 10), line("a", 1)]);
  assert.equal(mixed[0].stockValue, undefined);
});

test("cost fields absent: sorting puts rows without the value last and CSV leaves the cell blank", () => {
  const rows = [{ id: "x" }, { id: "y", stockValue: 5 }, { id: "z", stockValue: 9 }] as Array<{
    id: string;
    stockValue?: number;
  }>;
  assert.deepEqual(sortRows(rows, (row) => row.stockValue, "DESC").map((row) => row.id), ["z", "y", "x"]);
  assert.deepEqual(sortRows(rows, (row) => row.stockValue, "ASC").map((row) => row.id), ["y", "z", "x"]);
  const csv = toCsv([{ label: "Id", value: (row: (typeof rows)[number]) => row.id }, { label: "Value", value: (row: (typeof rows)[number]) => row.stockValue }], rows);
  assert.equal(csv.split("\r\n")[1], "x,");
  assert.ok(!csv.includes("NaN"));
});

test("margin by category adds up items and never divides by zero", () => {
  const rows = marginByCategory([
    { category: "Tablet", revenue: 100, cost: 60, marginAmount: 40 },
    { category: "Tablet", revenue: 50, cost: 20, marginAmount: 30 },
    { category: null, revenue: 0, cost: 0, marginAmount: 0 },
    { category: " ", revenue: 10, cost: 12, marginAmount: -2 },
  ]);
  assert.deepEqual(rows[0], { category: "Tablet", revenue: 150, cost: 80, marginAmount: 70, marginPercent: 46.67 });
  assert.deepEqual(rows[1], { category: "Uncategorised", revenue: 10, cost: 12, marginAmount: -2, marginPercent: -20 });
  assert.equal(rows.length, 2);
});

test("a ledger with no seals is not reported as intact", () => {
  const base: LedgerVerification = {
    scope: "StockLedger",
    sealCount: 0,
    checks: [],
    intact: true,
    firstBreakAt: null,
    coverage: "",
  };
  assert.deepEqual(describeSealCheck(null), { tone: "muted", label: "Not checked" });
  assert.equal(describeSealCheck(base).tone, "muted");
  assert.equal(describeSealCheck({ ...base, sealCount: 3 }).tone, "success");

  const broken = describeSealCheck({
    ...base,
    sealCount: 3,
    intact: false,
    firstBreakAt: "2026-07-01",
    checks: [
      { sealId: "1", periodStart: "", periodEnd: "", verdict: "intact", expectedRowCount: 1, actualRowCount: 1, detail: "" },
      { sealId: "2", periodStart: "", periodEnd: "", verdict: "content-changed", expectedRowCount: 1, actualRowCount: 1, detail: "" },
      { sealId: "3", periodStart: "", periodEnd: "", verdict: "chain-broken", expectedRowCount: 1, actualRowCount: 1, detail: "" },
    ],
  });
  assert.equal(broken.tone, "danger");
  assert.equal(broken.label, "2 of 3 period(s) fail - first from 2026-07-01");
});
