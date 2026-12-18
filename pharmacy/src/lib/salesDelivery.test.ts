import assert from "node:assert/strict";
import test from "node:test";

import {
  closureVariance,
  denominationPayload,
  denominationTotal,
  describeSendResult,
  dueAgeing,
  effectiveOpeningFloat,
  needsOpeningFloat,
  filterByPaymentStatus,
  holdSummary,
  holdTimeLeft,
  invoiceNumberOf,
  invoicesOnly,
  invoiceTotals,
  nextDeliveryMoves,
  outstandingDues,
  reservationActions,
  saleReturnLine,
  reservationAmountDue,
  reservationLines,
  searchReservations,
  sortDeliveries,
  sortInvoices,
  sortReservations,
  tenderTotals,
  varianceLabel,
  varianceNeedsReason,
} from "./salesDelivery";
import type { PosSale } from "./pharmacyApi";
import type { Reservation } from "./api/salesDeliveryApi";

/**
 * The Sales and Delivery & Online screens: invoices, dues, the drawer, and
 * the next step a delivery or a stock hold may take.
 */

function sale(overrides: Partial<PosSale>): PosSale {
  return {
    id: "s",
    code: "POS-1",
    kind: "Sale",
    branchId: null,
    pharmacyId: null,
    customerType: "walkin",
    patientId: null,
    patientNumber: null,
    customerName: "Walk-in",
    customerMobile: null,
    paymentMethod: "Cash",
    subtotal: 0,
    gstAmount: 0,
    discountAmount: 0,
    discountPercent: 0,
    totalAmount: 100,
    paidAmount: 100,
    dueAmount: 0,
    paymentStatus: "Paid",
    itemCount: 1,
    prescriptionId: null,
    createdAt: "2026-09-20T10:00:00.000Z",
    hasReturns: false,
    statusLabel: "Sale",
    ...overrides,
  };
}

test("an edit's adjustment row is not a second invoice", () => {
  const rows = [sale({ id: "a" }), sale({ id: "b", kind: "Adjustment" })];
  assert.deepEqual(invoicesOnly(rows).map((row) => row.id), ["a"]);
});

test("totals add billed, paid and due to the paisa", () => {
  const totals = invoiceTotals([
    sale({ totalAmount: 100.1, paidAmount: 100.1, dueAmount: 0 }),
    sale({ totalAmount: 200.2, paidAmount: 50, dueAmount: 150.2 }),
  ]);
  assert.deepEqual(totals, { count: 2, billed: 300.3, paid: 150.1, due: 150.2 });
});

test("payment status narrows the list; All keeps every bill", () => {
  const rows = [
    sale({ id: "p", paymentStatus: "Paid" }),
    sale({ id: "q", paymentStatus: "Partial" }),
    sale({ id: "r", paymentStatus: "Pending" }),
  ];
  assert.equal(filterByPaymentStatus(rows, "All").length, 3);
  assert.deepEqual(filterByPaymentStatus(rows, "Partial").map((row) => row.id), ["q"]);
});

test("the invoice number is shown when there is one, the bill code otherwise", () => {
  assert.equal(invoiceNumberOf({ invoiceNumber: "INV/26/0007", code: "POS-7" }), "INV/26/0007");
  assert.equal(invoiceNumberOf({ invoiceNumber: null, code: "POS-7" }), "POS-7");
  assert.equal(invoiceNumberOf({ invoiceNumber: "  ", code: "POS-7" }), "POS-7");
});

test("sorting by amount and by invoice number, ties kept in server order", () => {
  const rows = [
    sale({ id: "a", totalAmount: 50, invoiceNumber: "INV-10" }),
    sale({ id: "b", totalAmount: 500, invoiceNumber: "INV-9" }),
    sale({ id: "c", totalAmount: 50, invoiceNumber: "INV-2" }),
  ];
  assert.deepEqual(
    sortInvoices(rows, { column: "amount", direction: "DESC" }).map((row) => row.id),
    ["b", "a", "c"],
  );
  // Numeric-aware: INV-2 before INV-9 before INV-10.
  assert.deepEqual(
    sortInvoices(rows, { column: "invoice", direction: "ASC" }).map((row) => row.id),
    ["c", "b", "a"],
  );
  // The input is not reordered in place.
  assert.equal(rows[0].id, "a");
});

test("a send result says the channel, or why each channel was not used", () => {
  assert.equal(
    describeSendResult({
      saleId: "s",
      invoiceNumber: "INV-1",
      sentChannel: "whatsapp",
      attempts: [{ channel: "whatsapp", status: "SENT", reason: null }],
    }),
    "Invoice INV-1 sent on WhatsApp.",
  );
  assert.equal(
    describeSendResult({
      saleId: "s",
      invoiceNumber: "INV-1",
      sentChannel: null,
      attempts: [
        { channel: "whatsapp", status: "SKIPPED", reason: "no_consent" },
        { channel: "email", status: "SKIPPED", reason: "missing_recipient" },
      ],
    }),
    "Not sent - WhatsApp: no consent; email: missing recipient.",
  );
});

test("dues are bills still owing, oldest first, adjustments left out", () => {
  const rows = [
    sale({ id: "new", dueAmount: 20, createdAt: "2026-09-22T00:00:00Z" }),
    sale({ id: "paid", dueAmount: 0 }),
    sale({ id: "rounding", dueAmount: 0.004 }),
    sale({ id: "old", dueAmount: 80, createdAt: "2026-07-01T00:00:00Z" }),
    sale({ id: "adj", kind: "Adjustment", dueAmount: 30 }),
  ];
  assert.deepEqual(outstandingDues(rows).map((row) => row.id), ["old", "new"]);
});

test("dues age into 0-30, 31-60 and over-60 day buckets", () => {
  const now = new Date("2026-09-24T12:00:00Z");
  const buckets = dueAgeing(
    [
      sale({ dueAmount: 10, createdAt: "2026-09-20T00:00:00Z" }),
      sale({ dueAmount: 20, createdAt: "2026-08-10T00:00:00Z" }),
      sale({ dueAmount: 30, createdAt: "2026-06-01T00:00:00Z" }),
    ],
    now,
  );
  assert.deepEqual(buckets, { upTo30: 10, upTo60: 20, over60: 30 });
});

test("tender totals sum the day-end methods; no report is all zeroes", () => {
  assert.deepEqual(
    tenderTotals({
      methods: [
        { method: "Cash", collected: 1000, refunded: 100, net: 900 },
        { method: "UPI", collected: 500.5, refunded: 0, net: 500.5 },
      ],
    }),
    { collected: 1500.5, refunded: 100, net: 1400.5 },
  );
  assert.deepEqual(tenderTotals(null), { collected: 0, refunded: 0, net: 0 });
});

test("a note count totals the way the server does, bad counts as nothing", () => {
  assert.equal(denominationTotal({ "500": 9, "100": 4, "10": 5 }), 4950);
  assert.equal(denominationTotal({ "500": -2, "100": 1.9, "2000": 3 }), 100);
  assert.deepEqual(denominationPayload({ "500": 2, "100": 0, "20": "" }), { "500": 2 });
});

test("expected cash is float plus taken, less refunded and banked", () => {
  const preview = { openingFloat: 2000, cashCollected: 18500, cashRefunded: 500 };
  assert.deepEqual(closureVariance(preview, 15000, 4950), {
    expectedCash: 5000,
    varianceAmount: -50,
  });
});

test("the opening float is typed only when there is no previous closure", () => {
  const carried = { openingFloat: 2000, openingFloatIsAssumed: false, openingFloatEntered: false };
  assert.equal(needsOpeningFloat(carried), false);
  // A carried float stands whatever is typed.
  assert.equal(effectiveOpeningFloat(carried, "500"), 2000);

  const gap = { openingFloat: 0, openingFloatIsAssumed: true };
  assert.equal(needsOpeningFloat(gap), true);
  assert.equal(effectiveOpeningFloat(gap, "1500.5"), 1500.5);
  assert.equal(effectiveOpeningFloat(gap, ""), 0);
  assert.equal(effectiveOpeningFloat(gap, "-20"), 0);
  // Previewed with a float already entered: still the closer's to set.
  assert.equal(needsOpeningFloat({ openingFloatIsAssumed: false, openingFloatEntered: true }), true);
});

test("a reason is needed only past the tolerance", () => {
  assert.equal(varianceNeedsReason(-5, 5), false);
  assert.equal(varianceNeedsReason(-5.01, 5), true);
  assert.equal(varianceNeedsReason(6, 5), true);
  assert.equal(varianceLabel("0.00").label, "Balanced");
  assert.equal(varianceLabel("-50.00").label, "Short");
  assert.equal(varianceLabel(20).label, "Over");
});

test("a delivery moves only the ways the server allows", () => {
  assert.deepEqual(nextDeliveryMoves("Pending"), ["Dispatched", "Failed", "Cancelled"]);
  // Delivered needs a dispatch first.
  assert.equal(nextDeliveryMoves("Pending").includes("Delivered"), false);
  assert.deepEqual(nextDeliveryMoves("Failed"), ["Dispatched", "Cancelled"]);
  assert.deepEqual(nextDeliveryMoves("Delivered"), []);
  assert.deepEqual(nextDeliveryMoves("Cancelled"), []);
});

function reservation(overrides: Partial<Reservation>): Reservation {
  return {
    id: "r",
    code: "RSV-1",
    branchId: null,
    pharmacyId: null,
    patientId: null,
    customerName: "Ramesh",
    customerMobile: "9876543210",
    status: "Held",
    expiresAt: "2026-09-26T00:00:00Z",
    totalAmount: "480.00",
    paymentStatus: "not_requested",
    paymentLinkUrl: null,
    paymentReference: null,
    paidAt: null,
    saleId: null,
    releasedAt: null,
    releaseReason: null,
    notes: null,
    createdAt: "2026-09-24T00:00:00Z",
    items: [],
    ...overrides,
  };
}

test("a hold offers only the actions the server would accept", () => {
  assert.deepEqual(reservationActions(reservation({})), {
    paymentLink: true,
    markPaid: true,
    collect: true,
    release: true,
  });
  // Paid: collect or release, but no second payment.
  assert.deepEqual(reservationActions(reservation({ status: "Paid", paymentStatus: "paid" })), {
    paymentLink: false,
    markPaid: false,
    collect: true,
    release: true,
  });
  // A zero-value hold cannot carry a link.
  assert.equal(reservationActions(reservation({ totalAmount: "0.00" })).paymentLink, false);
  for (const status of ["Collected", "Released", "Expired"] as const) {
    assert.deepEqual(reservationActions(reservation({ status })), {
      paymentLink: false,
      markPaid: false,
      collect: false,
      release: false,
    });
  }
});

test("time left on a hold reads in minutes, hours or days", () => {
  const now = new Date("2026-09-24T00:00:00Z");
  assert.equal(holdTimeLeft("2026-09-24T00:30:00Z", now), "30m left");
  assert.equal(holdTimeLeft("2026-09-25T05:00:00Z", now), "29h left");
  assert.equal(holdTimeLeft("2026-09-28T00:00:00Z", now), "4d left");
  assert.equal(holdTimeLeft("2026-09-23T00:00:00Z", now), "lapsed");
});

test("search finds a hold by customer, mobile or a medicine held", () => {
  const rows = [
    reservation({ id: "a", customerName: "Ramesh" }),
    reservation({
      id: "b",
      customerName: "Sita",
      customerMobile: "9000000000",
      items: [
        {
          id: "i",
          medicineId: "m",
          medicineCode: "M1",
          medicineName: "Dolo 650",
          batchId: null,
          batchNo: null,
          expiryDate: null,
          qty: "1",
          unitPrice: "30",
          amount: "30",
        },
      ],
    }),
  ];
  assert.deepEqual(searchReservations(rows, "dolo").map((row) => row.id), ["b"]);
  assert.deepEqual(searchReservations(rows, "ramesh").map((row) => row.id), ["a"]);
  assert.equal(searchReservations(rows, " ").length, 2);
});

test("a new hold's lines merge repeats and drop blanks", () => {
  assert.deepEqual(
    reservationLines([
      { medicineId: "a", qty: 2 },
      { medicineId: "b", qty: "0" },
      { medicineId: "", qty: 3 },
      { medicineId: "a", qty: "1" },
    ]),
    [{ medicineId: "a", qty: 3 }],
  );
});

test("deliveries sort by schedule with unscheduled ones last, and by status in rider order", () => {
  const rows = [
    { id: "a", code: "DLV-1", recipientName: "B", codAmount: 0, status: "Delivered" as const, scheduledFor: null },
    { id: "b", code: "DLV-2", recipientName: "A", codAmount: 40, status: "Pending" as const, scheduledFor: "2026-09-26" },
    { id: "c", code: "DLV-3", recipientName: "C", codAmount: 10, status: "Dispatched" as const, scheduledFor: "2026-09-25" },
  ];
  assert.deepEqual(
    sortDeliveries(rows, { column: "scheduled", direction: "ASC" }).map((row) => row.id),
    ["c", "b", "a"],
  );
  assert.deepEqual(
    sortDeliveries(rows, { column: "scheduled", direction: "DESC" }).map((row) => row.id),
    ["b", "c", "a"],
  );
  assert.deepEqual(
    sortDeliveries(rows, { column: "status", direction: "ASC" }).map((row) => row.id),
    ["b", "c", "a"],
  );
  assert.deepEqual(
    sortDeliveries(rows, { column: "cod", direction: "DESC" }).map((row) => row.id),
    ["b", "c", "a"],
  );
});

test("holds sort by deadline and by amount held as strings", () => {
  const rows = [
    reservation({ id: "a", expiresAt: "2026-09-27T00:00:00Z", totalAmount: "99.00" }),
    reservation({ id: "b", expiresAt: "2026-09-25T00:00:00Z", totalAmount: "1200.00" }),
  ];
  assert.deepEqual(
    sortReservations(rows, { column: "expires", direction: "ASC" }).map((row) => row.id),
    ["b", "a"],
  );
  assert.deepEqual(
    sortReservations(rows, { column: "amount", direction: "ASC" }).map((row) => row.id),
    ["a", "b"],
  );
});

test("the hold tiles count live holds only, and those lapsing within a day", () => {
  const now = new Date("2026-09-24T00:00:00Z");
  const summary = holdSummary(
    [
      reservation({ status: "Held", totalAmount: "100.00", expiresAt: "2026-09-24T10:00:00Z" }),
      reservation({ status: "Paid", totalAmount: "250.50", expiresAt: "2026-09-27T00:00:00Z" }),
      reservation({ status: "Collected", totalAmount: "999.00", expiresAt: "2026-09-24T01:00:00Z" }),
    ],
    now,
  );
  assert.deepEqual(summary, { live: 2, paidWaiting: 1, value: 350.5, lapsingSoon: 1 });
});

test("a hold's amount due is goods plus a storefront order's delivery", () => {
  assert.equal(reservationAmountDue({ totalAmount: "210.50", deliveryCharge: "40" }), 250.5);
  // A counter hold carries no delivery (and older payloads no field at all).
  assert.equal(reservationAmountDue({ totalAmount: 99 }), 99);
  assert.equal(reservationAmountDue({ totalAmount: 99, deliveryCharge: -5 }), 99);
});

test("a bill with no return has no returned line", () => {
  assert.equal(saleReturnLine({ totalAmount: 500 }), null);
  assert.equal(saleReturnLine({ totalAmount: 500, returnedAmount: 0, netAmount: 500 }), null);
});

test("a returned bill shows returned and net, and how it was settled", () => {
  const line = saleReturnLine({
    totalAmount: 1000,
    returnedAmount: 500,
    returnRefundedAmount: 300,
    returnAdjustedAmount: 200,
    netAmount: 500,
  });
  assert.match(line?.text ?? "", /^Returned .*500\.00 · Net .*500\.00$/);
  assert.match(line?.title ?? "", /Refunded .*300\.00/);
  assert.match(line?.title ?? "", /Set off against due .*200\.00/);
});

test("a return fully set off names no refund", () => {
  const line = saleReturnLine({
    totalAmount: 1000,
    returnedAmount: 400,
    returnRefundedAmount: 0,
    returnAdjustedAmount: 400,
    netAmount: 600,
  });
  assert.doesNotMatch(line?.title ?? "", /Refunded/);
});

// QA 20: the register said a return happened but not of what.
test("the register names the medicines that came back on a bill", () => {
  const line = saleReturnLine({
    totalAmount: 369.2,
    returnedAmount: 184.59,
    returnRefundedAmount: 184.59,
    returnAdjustedAmount: 0,
    netAmount: 184.61,
    returnedItems: [
      { medicineName: "NILAC GEL", qty: 1 },
      { medicineName: "ZYNDET BAR", qty: 2 },
    ],
  });
  assert.equal(line?.items, "NILAC GEL × 1, ZYNDET BAR × 2");
});

test("a bill with no list of returned medicines shows just the amounts", () => {
  const line = saleReturnLine({
    totalAmount: 100,
    returnedAmount: 40,
    returnRefundedAmount: 40,
    returnAdjustedAmount: 0,
    netAmount: 60,
  });
  assert.equal(line?.items, "");
});
