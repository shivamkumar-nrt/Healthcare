import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  EMPTY_BILL_CHARGE,
  billChargeSchema,
  billStatusLabel,
  canAddCharge,
  canRemoveBillItem,
  chargeAmount,
  isBillEditable,
  removeBlockedReason,
} from "./appointment-bill.helpers.ts";

/**
 * "Raise a bill" on the appointment popup opens the visit's own bill in a
 * modal — not the blank Generate Invoice page, which billed the visit a second
 * time beside the bill it already had.
 */

const bill = { status: "pending", total: 800, amountPaid: 0 };
const fee = { serviceType: "consultation_fee", amount: 500 };
const dressing = { serviceType: "other", amount: 300 };

describe("the visit's bill", () => {
  test("names each state the way the desk does", () => {
    assert.deepEqual(billStatusLabel("pending"), {
      label: "Unpaid",
      tone: "danger",
    });
    assert.deepEqual(billStatusLabel("partial"), {
      label: "Partly paid",
      tone: "warning",
    });
    assert.equal(billStatusLabel("paid").label, "Paid");
  });

  test("only a live bill takes new charges", () => {
    assert.equal(isBillEditable("pending"), true);
    assert.equal(isBillEditable("partial"), true);
    assert.equal(isBillEditable("paid"), true);
    assert.equal(isBillEditable("cancelled"), false);
    assert.equal(isBillEditable("refunded"), false);
  });

  test("a fully paid bill takes no new charge, a part-paid one still does", () => {
    assert.equal(canAddCharge("pending"), true);
    assert.equal(canAddCharge("partial"), true);
    assert.equal(canAddCharge("paid", 800), false);
    // A free visit is raised as paid with nothing collected; it can still bill.
    assert.equal(canAddCharge("paid", 0), true);
    assert.equal(canAddCharge("cancelled"), false);
    assert.equal(canAddCharge("refunded"), false);
  });

  test("the consultation fee stays on the bill", () => {
    assert.equal(canRemoveBillItem(fee, bill), false);
    assert.match(removeBlockedReason(fee, bill) ?? "", /consultation fee/);
  });

  test("a charge comes off an unpaid bill", () => {
    assert.equal(canRemoveBillItem(dressing, bill), true);
    assert.equal(removeBlockedReason(dressing, bill), null);
  });

  test("but never below what has been paid", () => {
    const partlyPaid = { status: "partial", total: 800, amountPaid: 600 };
    assert.equal(canRemoveBillItem(dressing, partlyPaid), false);
    assert.match(
      removeBlockedReason(dressing, partlyPaid) ?? "",
      /refund the payment/,
    );
  });
});

describe("adding a charge", () => {
  test("needs a description, a whole quantity and a rate", () => {
    const parsed = billChargeSchema.safeParse({
      description: "  ",
      qty: "1.5",
      rate: "0",
    });
    assert.equal(parsed.success, false);
    const fields = new Set(
      parsed.error?.issues.map((issue) => String(issue.path[0])),
    );
    assert.deepEqual([...fields].sort(), ["description", "qty", "rate"]);
  });

  test("takes typed numbers and trims the description", () => {
    const parsed = billChargeSchema.parse({
      description: " Dressing ",
      qty: "2",
      rate: "150.50",
    });
    assert.deepEqual(parsed, {
      description: "Dressing",
      qty: 2,
      rate: 150.5,
      taxRateId: null,
    });
  });

  // GST on every patient bill (04-11-2026): a charge is exempt until the
  // desk picks its GST.
  test("carries the GST picked for it, exempt when none is", () => {
    const parsed = billChargeSchema.parse({
      description: "Peel",
      qty: 1,
      rate: 1000,
      taxRateId: "tax-18",
    });
    assert.equal(parsed.taxRateId, "tax-18");
    assert.equal(EMPTY_BILL_CHARGE.taxRateId, null);
  });

  test("shows what the line will come to", () => {
    assert.equal(chargeAmount("3", "99.99"), 299.97);
    assert.equal(chargeAmount("", "100"), 0);
  });
});

describe("Raise a bill on the appointment popup", () => {
  const CALENDAR = fs.readFileSync(
    path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
    "utf8",
  );
  const DIALOG = fs.readFileSync(
    path.join(import.meta.dirname, "AppointmentBillDialog.tsx"),
    "utf8",
  );

  test("opens the bill modal, not the Generate Invoice page", () => {
    assert.doesNotMatch(CALENDAR, /billing\/invoices\/create\?patientId=/);
    assert.match(
      CALENDAR,
      /label=\{\s*canManageAppointmentBilling\s*\? "Raise a bill"/,
    );
    assert.match(CALENDAR, /setBillAppt\(\{\s*id: appt\.id,/);
    assert.match(CALENDAR, /<AppointmentBillDialog/);
  });

  test("works on the visit's own bill, raised first if missing", () => {
    assert.match(
      DIALOG,
      /\.openAppointmentBill\(appointment\.id\)\s*\.then\(\(\) => appointmentsService\.getAppointmentBill\(appointment\.id\)\)/,
    );
    assert.match(DIALOG, /addAppointmentBillItems\(/);
    assert.match(DIALOG, /removeAppointmentBillItem\(/);
    assert.doesNotMatch(DIALOG, /billingService\.createInvoice/);
  });

  test("each charge picks its GST, a service bringing its own", () => {
    assert.match(DIALOG, /<TaxRateSelect[^>]*ariaLabel="GST for this charge"/);
    assert.match(
      DIALOG,
      /setValue\("taxRateId", taxRateForMaster\(taxRates, service\)\?\.id \?\? null\)/,
    );
  });

  test("collecting payment goes back to the bill afterwards", () => {
    assert.match(CALENDAR, /setPaymentReturnsToBill\(target\)/);
    assert.match(CALENDAR, /setBillAppt\(paymentReturnsToBill\)/);
  });
});
