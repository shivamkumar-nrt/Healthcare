import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { validateAppointmentBillingSelection } from "./AppointmentBookingForm.billing.helpers.ts";

describe("appointment booking billing helpers", () => {
  test("requires payment method only when payment state is paid", () => {
    assert.equal(
      validateAppointmentBillingSelection({
        paymentState: "paid",
      }),
      "Payment method is required when marking paid",
    );

    assert.equal(
      validateAppointmentBillingSelection({
        paymentState: "paid",
        paymentMethod: "UPI",
      }),
      null,
    );

    assert.equal(
      validateAppointmentBillingSelection({
        paymentState: "unpaid",
      }),
      null,
    );
  });
});
