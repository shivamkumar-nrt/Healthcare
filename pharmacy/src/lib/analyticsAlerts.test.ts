import assert from "node:assert/strict";
import test from "node:test";

import {
  badgeText,
  cashLeftOpen,
  coldChainGapCount,
  daysInTransit,
  digestTotal,
  expiryAlertCount,
  expiryAlertRows,
  expiryAlertValue,
  lowStockCount,
  outstandingAlertCount,
  overdueCustomers,
  parseAlertType,
  refillAlertCount,
  refillsDueNow,
  reorderAlertCount,
  staleTransfers,
  supplierDuesNow,
} from "./analyticsAlerts";
import type {
  CashClosurePreview,
  PatientCreditReport,
  RefillDueRow,
  SupplierDueSchedule,
} from "./api/analyticsApi";
import type {
  BatchRegister,
  BatchRegisterRow,
  MedicineSummary,
  ReorderReport,
  ReorderSuggestion,
  StockTransferRow,
} from "./pharmacyApi";

/**
 * The count on each alert tab and the list under it are one set. These pin
 * the rules that decide what is an alert, so a badge of "3" never opens a
 * list of 49 - the bug the stock bell had on 18 Sep.
 */

test("the type query param opens the named alert, and anything else the digest", () => {
  assert.equal(parseAlertType("low-stock"), "low-stock");
  assert.equal(parseAlertType("TRANSFER"), "transfer");
  assert.equal(parseAlertType(undefined), "business");
  assert.equal(parseAlertType("lowstock"), "business");
});

test("low stock is low plus out of stock, and unread is not zero", () => {
  const summary = { lowStock: 4, outOfStock: 2, nearExpiry: 9, expired: 1 } as MedicineSummary;
  assert.equal(lowStockCount(summary), 6);
  assert.equal(lowStockCount(null), null);
});

const batchRow = (id: string, bucket: string): BatchRegisterRow =>
  ({ id, bucket }) as BatchRegisterRow;

test("expiry alerts are expired and inside ninety days, counted over every match", () => {
  const register: BatchRegister = {
    rows: [batchRow("a", "expired"), batchRow("b", "within60"), batchRow("c", "within180")],
    summary: [
      { bucket: "expired", batchCount: 3, stockQty: 10, stockValue: 100 },
      { bucket: "within30", batchCount: 2, stockQty: 5, stockValue: 50.5 },
      { bucket: "within90", batchCount: 1, stockQty: 1, stockValue: 10 },
      { bucket: "within180", batchCount: 40, stockQty: 400, stockValue: 4000 },
      { bucket: "healthy", batchCount: 900, stockQty: 9000, stockValue: 90000 },
    ],
    totalCount: 946,
    truncated: true,
  };
  // From the summary, not the 3 rows on this page.
  assert.equal(expiryAlertCount(register), 6);
  assert.equal(expiryAlertValue(register), 160.5);
  assert.deepEqual(expiryAlertRows(register).map((row) => row.id), ["a", "b"]);
  assert.equal(expiryAlertCount(null), null);
});

test("cost fields absent: the expiry count stands and the value is unknown, not zero", () => {
  const register: BatchRegister = {
    rows: [batchRow("a", "expired")],
    summary: [
      { bucket: "expired", batchCount: 3, stockQty: 10 },
      { bucket: "within30", batchCount: 2, stockQty: 5 },
      { bucket: "healthy", batchCount: 900, stockQty: 9000 },
    ],
    totalCount: 905,
    truncated: false,
  };
  assert.equal(expiryAlertCount(register), 5);
  assert.equal(expiryAlertValue(register), null);
});

const suggestion = (urgency: ReorderSuggestion["urgency"]): ReorderSuggestion =>
  ({ urgency }) as ReorderSuggestion;

test("reorder counts critical and due, not watch", () => {
  const report: ReorderReport = {
    period: { from: "", to: "", windowDays: 30 },
    suggestions: [suggestion("critical"), suggestion("due"), suggestion("watch"), suggestion("watch")],
    groups: [],
  };
  assert.equal(reorderAlertCount(report), 2);
  assert.equal(reorderAlertCount(null), null);
});

test("refills due are the server's due list, longest out first; blocked ones are not counted", () => {
  const row = (id: string, days: number | null) =>
    ({ prescriptionId: id, daysUntilRunOut: days }) as RefillDueRow;
  const worklist = {
    asOf: "2026-09-24",
    due: [row("soon", 2), row("late", -6), row("today", 0)],
    blocked: [row("used-up", -1)],
  };
  assert.deepEqual(refillsDueNow(worklist).map((r) => r.prescriptionId), ["late", "today", "soon"]);
  assert.equal(refillAlertCount(worklist), 3);
  assert.equal(refillAlertCount(null), null);
});

const credit = (rows: Array<[string, number, number, number, number]>): PatientCreditReport => ({
  asOf: "2026-09-24",
  rows: rows.map(([key, current, days30, days60, days90Plus]) => ({
    key,
    patientId: null,
    customerName: key,
    customerMobile: null,
    billCount: 1,
    outstanding: current + days30 + days60 + days90Plus,
    oldestInvoiceDate: "2026-09-01",
    oldestDays: 0,
    buckets: { current, days30, days60, days90Plus },
  })),
  totals: { customers: 0, bills: 0, outstanding: 0, current: 0, days30: 0, days60: 0, days90Plus: 0 },
});

const bill = (billId: string, daysToDue: number | null) => ({
  billId,
  billNo: billId,
  billDate: "2026-09-01",
  dueDate: null,
  outstanding: 100,
  daysToDue,
});

const schedule = (bills: ReturnType<typeof bill>[]): SupplierDueSchedule => ({
  asOf: "2026-09-24",
  horizonDays: 30,
  buckets: [],
  suppliers: [
    {
      supplierId: "s1",
      supplierName: "Cipla",
      dueWithinHorizon: 0,
      overdue: 0,
      availableCredit: 0,
      cashRequired: 0,
      earliestDueDate: null,
      bills,
    },
  ],
  totals: { dueWithinHorizon: 0, overdue: 0, availableCredit: 0, cashRequired: 0 },
  note: "",
});

test("outstanding counts customers overdue past 30 days and supplier bills due within a week", () => {
  const customers = credit([
    ["fresh", 500, 0, 0, 0],
    ["late", 0, 200, 0, 0],
    ["very-late", 0, 0, 0, 900],
  ]);
  assert.deepEqual(overdueCustomers(customers).map((r) => r.key), ["late", "very-late"]);

  const suppliers = schedule([bill("overdue", -4), bill("friday", 3), bill("next-month", 20), bill("undated", null)]);
  const now = supplierDuesNow(suppliers);
  assert.deepEqual(now[0].bills.map((b) => b.billId), ["overdue", "friday"]);

  assert.equal(outstandingAlertCount(customers, suppliers), 4);
  // One side unread still counts the other.
  assert.equal(outstandingAlertCount(customers, null), 2);
  assert.equal(outstandingAlertCount(null, null), null);
  // A supplier with nothing due soon drops out entirely.
  assert.deepEqual(supplierDuesNow(schedule([bill("later", 25)])), []);
});

const transfer = (id: string, dispatchedAt: string | null) =>
  ({ id, dispatchedAt }) as StockTransferRow;

test("a transfer is stale after N days on the road, and an undated one always is", () => {
  const now = new Date("2026-09-24T10:00:00Z");
  assert.equal(daysInTransit("2026-09-21T09:00:00Z", now), 3);
  assert.equal(daysInTransit(null, now), null);
  assert.equal(daysInTransit("not a date", now), null);

  const rows = [
    transfer("today", "2026-09-24T08:00:00Z"),
    transfer("yesterday", "2026-09-23T08:00:00Z"),
    transfer("old", "2026-09-19T08:00:00Z"),
    transfer("undated", null),
  ];
  assert.deepEqual(staleTransfers(rows, 2, now).map((r) => r.id), ["old", "undated"]);
  assert.deepEqual(staleTransfers(rows, 1, now).map((r) => r.id), ["yesterday", "old", "undated"]);
  assert.deepEqual(staleTransfers(null, 2, now), []);
});

const preview = (overrides: Partial<CashClosurePreview>): CashClosurePreview => ({
  businessDate: "2026-09-23",
  openingFloat: 0,
  openingFloatIsAssumed: false,
  cashCollected: 0,
  cashRefunded: 0,
  cashBanked: 0,
  expectedCash: 0,
  varianceTolerance: 0,
  existing: null,
  note: "",
  ...overrides,
});

test("a drawer is left open only when cash moved and nobody closed it", () => {
  assert.equal(cashLeftOpen(preview({ cashCollected: 1200 })), true);
  assert.equal(cashLeftOpen(preview({ cashRefunded: 50 })), true);
  assert.equal(cashLeftOpen(preview({ cashCollected: 1200, existing: { id: "c1" } })), false);
  assert.equal(cashLeftOpen(preview({})), false);
  assert.equal(cashLeftOpen(null), null);
});

test("the digest adds what was read and leaves out what was not", () => {
  assert.equal(coldChainGapCount([]), 0);
  assert.equal(coldChainGapCount(null), null);
  assert.equal(
    digestTotal({
      "low-stock": 3,
      expiry: null,
      reorder: 2,
      refill: 0,
      outstanding: null,
      transfer: 1,
      coldChain: null,
      cashOpen: 1,
    }),
    7,
  );
  assert.equal(
    digestTotal({
      "low-stock": null,
      expiry: null,
      reorder: null,
      refill: null,
      outstanding: null,
      transfer: null,
      coldChain: null,
      cashOpen: null,
    }),
    null,
  );
});

test("badges say unread, a count, or 99+", () => {
  assert.equal(badgeText(null), "–");
  assert.equal(badgeText(0), "0");
  assert.equal(badgeText(42), "42");
  assert.equal(badgeText(120), "99+");
});
