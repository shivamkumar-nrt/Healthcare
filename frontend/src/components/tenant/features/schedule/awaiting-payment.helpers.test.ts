import assert from "node:assert/strict";
import test from "node:test";

import {
  AWAITING_PAYMENT_LABEL,
  describeAwaitingPayment,
  isAwaitingOnlinePaymentBooking,
  isConsultationStartStatus,
} from "./awaiting-payment.helpers";

const until = "2026-10-22T10:15:00.000Z";

test("a held website booking reads as awaiting payment on calendar and queue", () => {
  for (const status of [
    "scheduled",
    "confirmed",
    "checked_in",
    "Scheduled",
    "Confirmed",
    "Waiting",
    "Checked-In",
  ]) {
    assert.equal(
      isAwaitingOnlinePaymentBooking({ status, awaitingOnlinePaymentUntil: until }),
      true,
      status,
    );
  }
});

test("no hold, or a booking that has moved on, is not awaiting payment", () => {
  assert.equal(isAwaitingOnlinePaymentBooking(null), false);
  assert.equal(
    isAwaitingOnlinePaymentBooking({ status: "scheduled", awaitingOnlinePaymentUntil: null }),
    false,
  );
  for (const status of ["Cancelled", "Checked Out", "Engaged", "cancelled", "completed"]) {
    assert.equal(
      isAwaitingOnlinePaymentBooking({ status, awaitingOnlinePaymentUntil: until }),
      false,
      status,
    );
  }
  // Without a status the hold alone decides.
  assert.equal(
    isAwaitingOnlinePaymentBooking({ awaitingOnlinePaymentUntil: until }),
    true,
  );
});

test("tooltip names the hold deadline", () => {
  assert.match(describeAwaitingPayment(until), /^Awaiting payment · .*slot held until/);
  assert.equal(describeAwaitingPayment(null), AWAITING_PAYMENT_LABEL);
  assert.equal(describeAwaitingPayment("not a date"), AWAITING_PAYMENT_LABEL);
});

test("both the API and the calendar name for starting a consultation are caught", () => {
  assert.equal(isConsultationStartStatus("in_consultation"), true);
  assert.equal(isConsultationStartStatus("Engaged"), true);
  assert.equal(isConsultationStartStatus("Waiting"), false);
});
