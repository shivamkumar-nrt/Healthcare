import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildAppointmentPaymentSchema,
  buildPaymentLine,
  nextPaymentMethod,
  paymentMethodTakesReference,
  sumPaymentLines,
  toCollectPaymentPayload,
} from "./appointment-payment.helpers.ts";

/**
 * Collecting payment for an appointment from the day's list, in parts — some
 * cash, some UPI, some card, some on insurance.
 */

const CALENDAR = fs.readFileSync(
  path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
  "utf8",
);
const DIALOG = fs.readFileSync(
  path.join(import.meta.dirname, "AppointmentPaymentDialog.tsx"),
  "utf8",
);

describe("the payment form", () => {
  const schema = buildAppointmentPaymentSchema(1000);

  test("takes several modes that add up to the amount due", () => {
    const result = schema.safeParse({
      payments: [
        { method: "Cash", amount: "300", reference: "" },
        { method: "UPI", amount: 200, reference: "UTR-1" },
        { method: "Insurance", amount: 500, reference: "CLAIM-9" },
      ],
      notes: "",
    });
    assert.equal(result.success, true);
  });

  test("allows less than due, which leaves a balance", () => {
    const result = schema.safeParse({
      payments: [{ method: "Cash", amount: 250, reference: "" }],
      notes: "",
    });
    assert.equal(result.success, true);
  });

  test("refuses more than due, on the list rather than on a line", () => {
    const result = schema.safeParse({
      payments: [
        { method: "Cash", amount: 800, reference: "" },
        { method: "Card", amount: 300, reference: "" },
      ],
      notes: "",
    });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0].path, ["payments"]);
  });

  test("refuses an empty or zero line", () => {
    for (const amount of ["", 0, -5]) {
      const result = schema.safeParse({
        payments: [{ method: "Cash", amount, reference: "" }],
        notes: "",
      });
      assert.equal(result.success, false, String(amount));
    }
  });

  test("sums to the paisa", () => {
    assert.equal(sumPaymentLines([{ amount: 0.1 }, { amount: "0.2" }]), 0.3);
    assert.equal(sumPaymentLines([{ amount: "" }, { amount: 5 }]), 5);
  });

  test("a new line offers the balance, in the next mode not yet used", () => {
    assert.deepEqual(buildPaymentLine(450, "UPI"), {
      method: "UPI",
      amount: 450,
      reference: "",
    });
    assert.equal(buildPaymentLine(0).amount, "");
    assert.equal(nextPaymentMethod(["Cash"]), "UPI");
    assert.equal(nextPaymentMethod(["Cash", "UPI"]), "Card");
  });

  test("cash carries no reference; every other mode can", () => {
    assert.equal(paymentMethodTakesReference("Cash"), false);
    assert.equal(paymentMethodTakesReference("Insurance"), true);
  });

  test("sends only what was filled in", () => {
    assert.deepEqual(
      toCollectPaymentPayload({
        payments: [
          { method: "Cash", amount: 300, reference: "" },
          { method: "UPI", amount: 200.005, reference: "UTR-1" },
        ],
        notes: "",
      }),
      {
        payments: [
          { method: "Cash", amount: 300 },
          { method: "UPI", amount: 200.01, reference: "UTR-1" },
        ],
      },
    );
  });
});

describe("the day's list card", () => {
  test("carries Message and an icon-only Payment, not call or WhatsApp", () => {
    assert.doesNotMatch(CALENDAR, /key: "call"/);
    assert.doesNotMatch(CALENDAR, /key: "whatsapp"/);
    // Message opens the WhatsApp / Email / Call popup (19-11-2026), disabled
    // when there is neither a number nor an email.
    assert.match(CALENDAR, /key: "message",\s*icon: MessageSquare,/);
    assert.match(CALENDAR, /disabled: !canContactPatient,\s*onClick: \(\) =>\s*setContactAppt\(/);
    // Payment is the symbol alone; its tooltip and aria label name it.
    assert.match(CALENDAR, /key: "payment",\s*icon: IndianRupee,\s*title: canCollectPayment/);
    assert.doesNotMatch(CALENDAR, /label: "Payment"/);
  });

  test("offers it only to roles that may take money, and not on a dropped booking", () => {
    assert.match(CALENDAR, /\.\.\.\(canManageAppointmentBilling\s*\?\s*\[/);
    assert.match(CALENDAR, /appt\.status !== "Cancelled" &&\s*appt\.status !== "Not Available"/);
  });

  test("opens the popup on the booking and reloads the day after", () => {
    assert.match(CALENDAR, /<AppointmentPaymentDialog\s+appointment=\{paymentAppt\}/);
    assert.match(CALENDAR, /onCollected=\{\(\) => void loadAppointments\(false, false\)\}/);
  });

  test("the popup raises the bill, then collects against it in parts", () => {
    assert.match(DIALOG, /appointmentsService\.openAppointmentBill\(target\.id\)/);
    assert.match(DIALOG, /appointmentsService\.collectAppointmentPayment\(/);
    // A bill of its own (a package's balance) is read and paid by its id.
    assert.match(DIALOG, /billingService\.getInvoiceById\(target\.id\)/);
    assert.match(DIALOG, /billingService\.recordSplitPayment\(target\.id, payload\)/);

    assert.match(DIALOG, /useFieldArray\(/);
    assert.match(DIALOG, /Add payment mode/);
  });
});
