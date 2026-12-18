import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import {
  compareInvoicesLatestFirst,
  formatInvoiceDate,
  formatInvoiceDateTime,
  getGenderInitial,
  isOutstandingInvoiceStatus,
  matchesInvoiceDateFilter,
  matchesInvoiceStatusFilter,
  normalizeInvoiceRecord,
  normalizeInvoiceStatus,
} from "./billing-invoice.utils.ts";

describe("billing invoice safety helpers", () => {
  test("normalizes nullable invoice payload fields safely", () => {
    const invoice = normalizeInvoiceRecord({
      id: "inv-1",
      invoiceNumber: "INV-20260414-0001",
      patientNumber: "001003",
      status: "refunded_pending",
      refundStatus: "pending",
      refundAmount: "500.5" as unknown as number,
      refundRequestedDate: "2026-04-14T09:30:00.000Z",
      amountPaid: "500.5" as unknown as number,
      amountDue: "300" as unknown as number,
      patientName: null,
      patientGender: null,
      patientAge: null,
      items: null,
      date: null,
      dueDate: null,
      doctorName: null,
    });

    assert.equal(invoice.status, "Refund Pending");
    assert.equal(invoice.refundStatus, "Pending");
    assert.equal(invoice.refundAmount, 500.5);
    assert.equal(invoice.refundRequestedDate, "2026-04-14T09:30:00.000Z");
    assert.equal(invoice.invoiceNumber, "INV-20260414-0001");
    assert.equal(invoice.patientNumber, "001003");
    assert.equal(invoice.amountPaid, 500.5);
    assert.equal(invoice.amountDue, 300);
    assert.equal(invoice.patientName, "Patient");
    assert.equal(invoice.patientGender, null);
    assert.equal(invoice.patientAge, null);
    assert.deepEqual(invoice.items, []);
    assert.equal(invoice.doctorName, "--");
    assert.equal(invoice.date, "");
    assert.equal(invoice.dueDate, null);
    assert.deepEqual(invoice.payments, []);
  });

  test("normalizes invoice payment history safely", () => {
    const invoice = normalizeInvoiceRecord({
      id: "inv-1",
      invoiceNumber: "INV-20260510-0001",
      payments: [
        {
          id: "payment-1",
          amount: "250.75" as unknown as number,
          method: "UPI",
          source: "manual",
          status: "success",
          paidAt: "2026-05-10T12:30:00.000Z",
          transactionReference: "TXN-1",
          gatewayPaymentId: null,
          notes: "Counter payment",
          recordedBy: "Cashier One",
        },
      ],
    });

    assert.deepEqual(invoice.payments, [
      {
        id: "payment-1",
        amount: 250.75,
        method: "UPI",
        source: "manual",
        status: "success",
        paidAt: "2026-05-10T12:30:00.000Z",
        transactionReference: "TXN-1",
        gatewayPaymentId: null,
        notes: "Counter payment",
        recordedBy: "Cashier One",
      },
    ]);
  });

  // The server decides Overdue, by the clinic's calendar (A198 follow-up), so
  // the list, its export and the dashboard agree on which bills it is.
  test("shows the status the server worked out", () => {
    const invoice = normalizeInvoiceRecord({
      id: "inv-overdue",
      invoiceNumber: "INV-20260414-0002",
      patientNumber: "001004",
      status: "partial",
      displayStatus: "Overdue",
      amountDue: 250,
      dueDate: "2026-04-01",
    });

    assert.equal(invoice.status, "Overdue");
  });

  test("does not work out Overdue again from the browser's clock", () => {
    const invoice = normalizeInvoiceRecord({
      id: "inv-partial",
      status: "partial",
      displayStatus: "Partial",
      amountDue: 250,
      // Behind the browser's date, but the clinic's today decides.
      dueDate: "2020-01-01",
    });

    assert.equal(invoice.status, "Partial");
  });

  test("prefers friendly display identifiers over internal uuids", () => {
    const invoice = normalizeInvoiceRecord({
      id: "019d8b60-7fd8-7043-aa60-45ea043723e7",
      invoiceNumber: "INV-20260414-0003",
      patientId: "551684fe-93e5-4962-b67b-53ff1d72d39a",
      patientNumber: "001005",
      consultationId: "019d8b60-7fc6-7b0b-8324-df74c56abeed",
      consultationDisplayId: "T-014",
    });

    assert.equal(invoice.invoiceNumber, "INV-20260414-0003");
    assert.equal(invoice.patientNumber, "001005");
    assert.equal(invoice.consultationDisplayId, "T-014");
    assert.equal(invoice.id, "019d8b60-7fd8-7043-aa60-45ea043723e7");
    assert.equal(
      invoice.consultationId,
      "019d8b60-7fc6-7b0b-8324-df74c56abeed",
    );
  });

  test("returns safe gender initial when gender is null", () => {
    assert.equal(getGenderInitial(null), "-");
    assert.equal(getGenderInitial(""), "-");
    assert.equal(getGenderInitial("female"), "F");
  });

  test("formats invoice dates safely", () => {
    assert.equal(
      formatInvoiceDate("2026-04-08", { day: "2-digit", month: "short" }),
      "08 Apr",
    );
    assert.equal(
      formatInvoiceDate(null, { day: "2-digit", month: "short" }),
      "--",
    );
    assert.equal(
      formatInvoiceDate("not-a-date", { day: "2-digit", month: "short" }),
      "--",
    );
    assert.equal(formatInvoiceDateTime(null), "--");
    assert.notEqual(formatInvoiceDateTime("2026-04-08T10:30:00.000Z"), "--");
  });

  test("normalizes status fallback values", () => {
    assert.equal(normalizeInvoiceStatus("paid"), "Paid");
    assert.equal(normalizeInvoiceStatus("overdue"), "Overdue");
    assert.equal(normalizeInvoiceStatus("refunded_pending"), "Refund Pending");
    assert.equal(normalizeInvoiceStatus(""), "Pending");
    assert.equal(normalizeInvoiceStatus(null), "Pending");
  });

  test("sorts invoices by latest readable invoice number first", () => {
    const invoices = [
      { invoiceNumber: "INV-20260509-0007", date: "2026-05-09", createdAt: "" },
      { invoiceNumber: "INV-20260509-0006", date: "2026-05-09", createdAt: "" },
      { invoiceNumber: "INV-20260509-0008", date: "2026-05-09", createdAt: "" },
    ];

    assert.deepEqual(
      invoices.sort(compareInvoicesLatestFirst).map((invoice) => invoice.invoiceNumber),
      ["INV-20260509-0008", "INV-20260509-0007", "INV-20260509-0006"],
    );
  });

  describe("invoice list date filter", () => {
    // Saturday 24 Oct 2026, late evening local time.
    const now = new Date(2026, 9, 24, 23, 30);

    test("Today and Yesterday follow the real calendar day", () => {
      assert.equal(matchesInvoiceDateFilter("2026-10-24", "today", now), true);
      assert.equal(matchesInvoiceDateFilter("2026-10-23", "today", now), false);
      assert.equal(matchesInvoiceDateFilter("2026-10-23", "yesterday", now), true);
      assert.equal(matchesInvoiceDateFilter("2026-10-24", "yesterday", now), false);
    });

    test("Yesterday crosses a month boundary", () => {
      const firstOfMonth = new Date(2026, 10, 1, 9, 0);
      assert.equal(
        matchesInvoiceDateFilter("2026-10-31", "yesterday", firstOfMonth),
        true,
      );
    });

    test("This Week runs Monday to Sunday", () => {
      assert.equal(matchesInvoiceDateFilter("2026-10-19", "week", now), true);
      assert.equal(matchesInvoiceDateFilter("2026-10-25", "week", now), true);
      assert.equal(matchesInvoiceDateFilter("2026-10-18", "week", now), false);
    });

    test("This Month is the current calendar month, and All Dates matches anything", () => {
      assert.equal(matchesInvoiceDateFilter("2026-10-01", "month", now), true);
      assert.equal(matchesInvoiceDateFilter("2026-09-30", "month", now), false);
      assert.equal(matchesInvoiceDateFilter("2025-01-01", "all", now), true);
    });
  });
});

// GST on every patient bill (04-11-2026): each line keeps its GST.
test("keeps each line's GST", () => {
  const invoice = normalizeInvoiceRecord({
    items: [
      {
        serviceType: "other",
        description: "Laser toning",
        qty: 1,
        rate: 1000,
        amount: 1000,
        gstPercent: 18,
        cgstAmount: 90,
        sgstAmount: 90,
      },
    ],
  } as never);
  assert.deepEqual(
    [invoice.items[0].gstPercent, invoice.items[0].cgstAmount, invoice.items[0].sgstAmount],
    [18, 90, 90],
  );
});

// A198: the Pending card totals every bill still owing money (Pending,
// Partial and Overdue); the "Pending" status filter has to show those same
// bills, or it reads "No Data Found" while the card shows an amount.
describe("invoice list Pending filter matches the Pending card", () => {
  test("Pending covers unpaid, part-paid and overdue bills", () => {
    for (const status of ["Pending", "Partial", "Overdue"]) {
      assert.equal(isOutstandingInvoiceStatus(status), true, status);
      assert.equal(matchesInvoiceStatusFilter(status, "Pending"), true, status);
    }
    for (const status of ["Paid", "Cancelled", "Refunded", "Refund Pending"]) {
      assert.equal(isOutstandingInvoiceStatus(status), false, status);
      assert.equal(matchesInvoiceStatusFilter(status, "Pending"), false, status);
    }
  });

  test("the other filters still match their own status only", () => {
    assert.equal(matchesInvoiceStatusFilter("Overdue", "Overdue"), true);
    assert.equal(matchesInvoiceStatusFilter("Pending", "Overdue"), false);
    assert.equal(matchesInvoiceStatusFilter("Partial", "Partial"), true);
    assert.equal(matchesInvoiceStatusFilter("Overdue", "Partial"), false);
    assert.equal(matchesInvoiceStatusFilter("Paid", "all"), true);
  });

  test("an unpaid bill past its due date is counted and listed under Pending", () => {
    const overdue = normalizeInvoiceRecord({
      status: "pending",
      displayStatus: "Overdue",
      dueDate: "2020-01-01",
      total: 3500,
      amountDue: 3500,
    } as never);
    assert.equal(overdue.status, "Overdue");
    assert.equal(matchesInvoiceStatusFilter(overdue.status, "Pending"), true);
  });

  test("the list page filters and totals with the same rule", () => {
    const source = readFileSync(
      new URL("./InvoicesListPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /matchesInvoiceStatusFilter\(inv\.status, statusFilter\)/);
    assert.match(source, /isOutstandingInvoiceStatus\(i\.status\)/);
    assert.doesNotMatch(source, /statusFilter === "all" \|\| inv\.status === statusFilter/);
  });

  // The export is the list's own filtered rows, so under Pending it holds
  // exactly the bills this rule lists (A198 follow-up).
  test("exporting under Pending takes every bill still owing money", () => {
    const source = readFileSync(
      new URL("./InvoicesListPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /billingService\.exportInvoices\(\s*filteredInvoices\.map\(\(invoice\) => invoice\.id\),?\s*\)/,
    );
  });
});
