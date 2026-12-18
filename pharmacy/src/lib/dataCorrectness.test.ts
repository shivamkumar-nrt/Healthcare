import assert from "node:assert/strict";
import test from "node:test";

import { clampDays, formatDate, isDayPassed, toIsoDate } from "./format";
import {
  describeDraftedOrders,
  describeRecallNotice,
  describeSkippedOrders,
  recallCallList,
  recentSupplierPurchases,
  transferSourceName,
} from "./pharmacyApi";
import type { SupplierPurchaseHistory } from "./pharmacyApi";
import { describeDraw } from "./vials";

/**
 * Screens that said something the backend had not.
 *
 * Each helper here turns an API response into what a screen shows, and each
 * replaced a reading that was wrong: a field the wire does not carry, a
 * success message for a result that said otherwise, a date read in the wrong
 * zone, a list presented as complete when it was a first page.
 */

// ---------------------------------------------------------------- dates

test("reads a bare date as the calendar day it names, not UTC midnight", () => {
  // `new Date('2026-09-18')` is 05:30 on the 18th in IST and the evening of
  // the 17th west of Greenwich; either way the day printed must be the 18th.
  assert.equal(toIsoDate("2026-09-18"), "2026-09-18");
  assert.match(formatDate("2026-09-18"), /18 Sept? 2026/);
});

test("a beyond-use date is still good all of that day", () => {
  const onTheDay = new Date(2026, 8, 18, 23, 59);
  const nextMorning = new Date(2026, 8, 19, 0, 1);
  assert.equal(isDayPassed("2026-09-18", onTheDay), false);
  assert.equal(isDayPassed("2026-09-18", nextMorning), true);
});

test("an unreadable date is never reported as passed", () => {
  assert.equal(isDayPassed(null, new Date()), false);
  assert.equal(isDayPassed("not a date", new Date()), false);
});

test("keeps reorder inputs inside what the API accepts", () => {
  assert.equal(clampDays("180", 0, 120, 7), 120);
  assert.equal(clampDays("-3", 0, 120, 7), 0);
  assert.equal(clampDays("2.7", 0, 120, 7), 2);
  assert.equal(clampDays("", 1, 365, 30), 30);
  assert.equal(clampDays("abc", 1, 365, 30), 30);
});

// ---------------------------------------------------------------- vials

test("names the vials the backend actually drew from", () => {
  assert.equal(
    describeDraw(
      {
        draws: [
          { vialId: "a", code: "VIA-1", units: 0.4 },
          { vialId: "b", code: "VIA-2", units: 0.2 },
        ],
        openedVialIds: ["b"],
        shortfallUnits: 0,
      },
      0.6,
    ),
    "Drew 0.4 from VIA-1, 0.2 from VIA-2, opened 1 new vial.",
  );
});

test("a draw names its unit when the medicine has one", () => {
  const result = { draws: [{ vialId: "a", code: "VIA-1", units: 2 }], openedVialIds: [], shortfallUnits: 0 };
  assert.equal(describeDraw(result, 2, "Dose"), "Drew 2 doses from VIA-1.");
  assert.equal(describeDraw(null, 1, "Dose"), "Drew 1 dose.");
});

// ---------------------------------------------------------------- transfers

test("a transfer out of the warehouse names the warehouse", () => {
  assert.equal(
    transferSourceName({ sourcePharmacy: null, sourceWarehouse: { id: "w", name: "Central store" } }),
    "Central store",
  );
  assert.equal(
    transferSourceName({ sourcePharmacy: { id: "p", name: "Counter 2" }, sourceWarehouse: null }),
    "Counter 2",
  );
});

// ---------------------------------------------------------------- recall

test("a recall that missed people says so, and names them", () => {
  const result = {
    batchNo: "B1",
    sent: 5,
    unreachable: [
      { patientId: "p1", patientName: "Asha Verma", mobile: "9800000001", reason: "No consent" },
      { patientId: "p2", patientName: null, mobile: null, reason: "No number" },
    ],
  };
  assert.equal(describeRecallNotice(result), "Recall notice sent to 5 patients; 2 could not be reached.");
  assert.equal(recallCallList(result), "Call 2: Asha Verma (9800000001), Unnamed patient.");
});

test("a recall that reached everyone has nobody to call", () => {
  const result = { batchNo: "B1", sent: 1, unreachable: [] };
  assert.equal(describeRecallNotice(result), "Recall notice sent to 1 patient.");
  assert.equal(recallCallList(result), null);
});

// ---------------------------------------------------------------- reorder

const drafted = (created: number, skipped: Array<[string, string]>) => ({
  created: Array.from({ length: created }, (_, index) => ({
    purchaseOrderId: `po-${index}`,
    code: `PO-00000${index + 1}`,
    supplierId: `s-${index}`,
    supplierName: `Supplier ${index + 1}`,
    lineCount: 1,
    totalAmount: 100,
  })),
  skipped: skipped.map(([medicineName, reason]) => ({ medicineId: medicineName, medicineName, reason })),
  totals: { orderCount: created, lineCount: created, totalAmount: created * 100, skippedCount: skipped.length },
  status: "Draft orders only.",
});

test("says no order was drafted when none was", () => {
  assert.equal(describeDraftedOrders(drafted(0, [["Cream", "No default supplier."]])), "No purchase order was drafted.");
});

test("names the orders that were drafted", () => {
  assert.equal(
    describeDraftedOrders(drafted(2, [])),
    "Drafted 2 purchase orders: PO-000001 (Supplier 1), PO-000002 (Supplier 2). Nothing has been sent to a supplier yet.",
  );
});

test("groups what was not ordered by the reason it was not", () => {
  assert.equal(
    describeSkippedOrders(
      drafted(1, [
        ["Cream", "No default supplier."],
        ["Gel", "No default supplier."],
        ["Serum", "Acme is not active."],
      ]),
    ),
    "3 items not ordered: Cream, Gel — No default supplier. Serum — Acme is not active.",
  );
  assert.equal(describeSkippedOrders(drafted(1, [])), null);
});

// ---------------------------------------------------------------- supplier history

test("recent purchases are the supplier's orders and bills, newest first", () => {
  const history: SupplierPurchaseHistory = {
    supplier: { id: "s", code: "SUP-1", name: "Acme", gstin: null },
    orders: [
      { id: "o1", code: "PO-1", orderDate: "2026-08-01", status: "Received", totalAmount: 500, lineCount: 2 },
      { id: "o2", code: "PO-2", orderDate: "2026-09-10", status: "Draft", totalAmount: 900, lineCount: 1 },
    ],
    bills: [
      {
        id: "b1",
        code: "SBL-1",
        supplierBillNo: "INV-77",
        billDate: "2026-08-20",
        dueDate: null,
        totalAmount: 480,
        paidAmount: 0,
        status: "Unpaid",
      },
    ],
    totals: { orderCount: 2, orderValue: 1400, billCount: 1, billedValue: 480, outstanding: 480 },
  };

  const entries = recentSupplierPurchases(history);
  assert.deepEqual(
    entries.map((entry) => [entry.kind, entry.label, entry.totalAmount]),
    [
      ["Order", "PO-2", 900],
      ["Bill", "SBL-1 · INV-77", 480],
      ["Order", "PO-1", 500],
    ],
  );
  assert.deepEqual(recentSupplierPurchases(null), []);
  assert.equal(recentSupplierPurchases(history, 1).length, 1);
});
