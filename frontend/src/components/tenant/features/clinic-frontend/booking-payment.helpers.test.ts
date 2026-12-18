import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BookingPaymentFlowError,
  InvoicePaymentFlowError,
  launchRazorpayCheckout,
  runPatientBookingPaymentFlow,
  runPatientInvoicePaymentFlow,
} from "./booking-payment.helpers.ts";

describe("booking payment helpers", () => {
  test("creates booking, launches payment, and verifies successfully", async () => {
    let createBookingCalls = 0;
    let createOrderCalls = 0;
    let verifyCalls = 0;

    const result = await runPatientBookingPaymentFlow({
      createBooking: async () => {
        createBookingCalls += 1;
        return { appointmentId: "apt-1", invoiceId: "invoice-1" };
      },
      createPaymentOrder: async (invoiceId) => {
        createOrderCalls += 1;
        assert.equal(invoiceId, "invoice-1");
        return {
          orderId: "order-1",
          amountPaise: 55000,
          currency: "INR",
          keyId: "rzp_test_abc",
        };
      },
      launchCheckout: async () => ({
        razorpay_order_id: "order-1",
        razorpay_payment_id: "pay-1",
        razorpay_signature: "sig-1",
      }),
      verifyPayment: async (invoiceId, payload) => {
        verifyCalls += 1;
        assert.equal(invoiceId, "invoice-1");
        assert.equal(payload.razorpayOrderId, "order-1");
      },
    });

    assert.equal(createBookingCalls, 1);
    assert.equal(createOrderCalls, 1);
    assert.equal(verifyCalls, 1);
    assert.deepEqual(result, {
      appointmentId: "apt-1",
      invoiceId: "invoice-1",
    });
  });

  test("reuses an existing booking when retrying after a cancelled payment", async () => {
    let cleanupCalls = 0;
    let checkoutCalls = 0;

    await assert.rejects(
      () =>
        runPatientBookingPaymentFlow({
          existingBooking: { appointmentId: "apt-1", invoiceId: "invoice-1" },
          createBooking: async () => ({
            appointmentId: "apt-2",
            invoiceId: "invoice-2",
          }),
          createPaymentOrder: async () => ({
            orderId: "order-1",
            amountPaise: 55000,
            currency: "INR",
            keyId: "rzp_test_abc",
          }),
          cleanupBooking: async (booking) => {
            cleanupCalls += 1;
            assert.equal(booking.appointmentId, "apt-1");
          },
          launchCheckout: async () => {
            checkoutCalls += 1;
            throw new Error("Payment was cancelled.");
          },
          verifyPayment: async () => undefined,
        }),
      (error: unknown) => {
        assert.ok(error instanceof BookingPaymentFlowError);
        assert.equal(error.appointmentId, null);
        assert.equal(error.invoiceId, null);
        return true;
      },
    );

    assert.equal(cleanupCalls, 1);
    assert.equal(checkoutCalls, 1);
  });

  test("keeps the created booking context when verification fails", async () => {
    await assert.rejects(
      () =>
        runPatientBookingPaymentFlow({
          createBooking: async () => ({
            appointmentId: "apt-1",
            invoiceId: "invoice-1",
          }),
          createPaymentOrder: async () => ({
            orderId: "order-1",
            amountPaise: 55000,
            currency: "INR",
            keyId: "rzp_test_abc",
          }),
          launchCheckout: async () => ({
            razorpay_order_id: "order-1",
            razorpay_payment_id: "pay-1",
            razorpay_signature: "sig-1",
          }),
          verifyPayment: async () => {
            throw new Error("Payment verification failed.");
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof BookingPaymentFlowError);
        assert.equal(error.appointmentId, "apt-1");
        assert.equal(error.invoiceId, "invoice-1");
        assert.equal(error.message, "Payment verification failed.");
        return true;
      },
    );
  });

  test("completes patient invoice payment verification successfully", async () => {
    let verifyCalls = 0;

    const result = await runPatientInvoicePaymentFlow({
      invoiceId: "invoice-2",
      createPaymentOrder: async (invoiceId) => {
        assert.equal(invoiceId, "invoice-2");
        return {
          orderId: "order-2",
          amountPaise: 75000,
          currency: "INR",
          keyId: "rzp_test_tenant",
        };
      },
      launchCheckout: async () => ({
        razorpay_order_id: "order-2",
        razorpay_payment_id: "pay-2",
        razorpay_signature: "sig-2",
      }),
      verifyPayment: async (invoiceId, payload) => {
        verifyCalls += 1;
        assert.equal(invoiceId, "invoice-2");
        assert.equal(payload.razorpayPaymentId, "pay-2");
      },
    });

    assert.equal(result, "invoice-2");
    assert.equal(verifyCalls, 1);
  });

  test("keeps invoice context when invoice payment verification fails", async () => {
    await assert.rejects(
      () =>
        runPatientInvoicePaymentFlow({
          invoiceId: "invoice-2",
          createPaymentOrder: async () => ({
            orderId: "order-2",
            amountPaise: 75000,
            currency: "INR",
            keyId: "rzp_test_tenant",
          }),
          launchCheckout: async () => ({
            razorpay_order_id: "order-2",
            razorpay_payment_id: "pay-2",
            razorpay_signature: "sig-2",
          }),
          verifyPayment: async () => {
            throw new Error("Payment verification failed.");
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof InvoicePaymentFlowError);
        assert.equal(error.invoiceId, "invoice-2");
        assert.equal(error.message, "Payment verification failed.");
        return true;
      },
    );
  });
});

/*
 * The reported dead end: money taken, appointment created, invoice paid — and the
 * page still offering "Retry Payment", which the server refuses forever with
 * "Invoice is already paid." while the back button refuses too.
 */
describe("a booking whose invoice is already settled", () => {
  test("completes the retry instead of ordering payment again", async () => {
    let createOrderCalls = 0;
    let checkoutCalls = 0;
    let settledChecks = 0;

    const result = await runPatientBookingPaymentFlow({
      existingBooking: { appointmentId: "apt-1", invoiceId: "invoice-1" },
      createBooking: async () => {
        throw new Error("must not create a second booking");
      },
      checkInvoiceSettled: async (invoiceId) => {
        settledChecks += 1;
        assert.equal(invoiceId, "invoice-1");
        return true;
      },
      createPaymentOrder: async () => {
        createOrderCalls += 1;
        throw new Error("Invoice is already paid.");
      },
      launchCheckout: async () => {
        checkoutCalls += 1;
        throw new Error("checkout must not open");
      },
      verifyPayment: async () => {},
    });

    assert.deepEqual(result, {
      appointmentId: "apt-1",
      invoiceId: "invoice-1",
    });
    assert.equal(settledChecks, 1);
    assert.equal(createOrderCalls, 0);
    assert.equal(checkoutCalls, 0);
  });

  test("still retries normally while the invoice is genuinely owing", async () => {
    let createOrderCalls = 0;

    const result = await runPatientBookingPaymentFlow({
      existingBooking: { appointmentId: "apt-1", invoiceId: "invoice-1" },
      createBooking: async () => {
        throw new Error("must not create a second booking");
      },
      checkInvoiceSettled: async () => false,
      createPaymentOrder: async () => {
        createOrderCalls += 1;
        return {
          orderId: "order-2",
          amountPaise: 55000,
          currency: "INR",
          keyId: "rzp_test_abc",
        };
      },
      launchCheckout: async () => ({
        razorpay_order_id: "order-2",
        razorpay_payment_id: "pay-2",
        razorpay_signature: "sig-2",
      }),
      verifyPayment: async () => {},
    });

    assert.equal(createOrderCalls, 1);
    assert.deepEqual(result, {
      appointmentId: "apt-1",
      invoiceId: "invoice-1",
    });
  });

  test("a failed settled-check leaves the old behaviour untouched", async () => {
    await assert.rejects(
      () =>
        runPatientBookingPaymentFlow({
          existingBooking: { appointmentId: "apt-1", invoiceId: "invoice-1" },
          createBooking: async () => ({
            appointmentId: "apt-2",
            invoiceId: "invoice-2",
          }),
          checkInvoiceSettled: async () => {
            throw new Error("lookup unavailable");
          },
          createPaymentOrder: async () => {
            throw new Error("Invoice is already paid.");
          },
          launchCheckout: async () => {
            throw new Error("checkout must not open");
          },
          verifyPayment: async () => {},
        }),
      (error: unknown) => {
        assert.ok(error instanceof BookingPaymentFlowError);
        assert.equal(error.message, "Invoice is already paid.");
        return true;
      },
    );
  });

  test("treats a verification that failed only in transit as paid", async () => {
    let settledChecks = 0;
    let cleanupCalls = 0;

    const result = await runPatientBookingPaymentFlow({
      createBooking: async () => ({
        appointmentId: "apt-1",
        invoiceId: "invoice-1",
      }),
      checkInvoiceSettled: async () => {
        settledChecks += 1;
        return true;
      },
      createPaymentOrder: async () => ({
        orderId: "order-1",
        amountPaise: 55000,
        currency: "INR",
        keyId: "rzp_test_abc",
      }),
      launchCheckout: async () => ({
        razorpay_order_id: "order-1",
        razorpay_payment_id: "pay-1",
        razorpay_signature: "sig-1",
      }),
      cleanupBooking: async () => {
        cleanupCalls += 1;
      },
      verifyPayment: async () => {
        throw new Error("Network request failed");
      },
    });

    assert.deepEqual(result, {
      appointmentId: "apt-1",
      invoiceId: "invoice-1",
    });
    assert.equal(settledChecks, 1);
    // The money moved, so the appointment must never be cancelled underneath it.
    assert.equal(cleanupCalls, 0);
  });

  test("still reports failure when verification fails and nothing was paid", async () => {
    await assert.rejects(
      () =>
        runPatientBookingPaymentFlow({
          createBooking: async () => ({
            appointmentId: "apt-1",
            invoiceId: "invoice-1",
          }),
          checkInvoiceSettled: async () => false,
          createPaymentOrder: async () => ({
            orderId: "order-1",
            amountPaise: 55000,
            currency: "INR",
            keyId: "rzp_test_abc",
          }),
          launchCheckout: async () => ({
            razorpay_order_id: "order-1",
            razorpay_payment_id: "pay-1",
            razorpay_signature: "sig-1",
          }),
          verifyPayment: async () => {
            throw new Error("Signature verification failed.");
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof BookingPaymentFlowError);
        assert.equal(error.message, "Signature verification failed.");
        assert.equal(error.invoiceId, "invoice-1");
        return true;
      },
    );
  });
});

/*
 * A zero-total booking — a free review visit, or a doctor carrying no
 * consultation fee — is invoiced `paid` the moment it is created, because there
 * is nothing to collect. The flow used to send it to checkout anyway and be
 * refused on the FIRST attempt, with no retry and no lost verification
 * involved: exactly the "Invoice is already paid." the reporter was stuck on,
 * with Total ₹0 on screen.
 */
describe("a booking with nothing to pay", () => {
  test("confirms without opening checkout on the first attempt", async () => {
    let createOrderCalls = 0;
    let checkoutCalls = 0;
    let cleanupCalls = 0;

    const result = await runPatientBookingPaymentFlow({
      createBooking: async () => ({
        appointmentId: "apt-free",
        invoiceId: "invoice-free",
      }),
      checkInvoiceSettled: async (invoiceId) => {
        assert.equal(invoiceId, "invoice-free");
        return true;
      },
      createPaymentOrder: async () => {
        createOrderCalls += 1;
        throw new Error("Invoice is already paid.");
      },
      launchCheckout: async () => {
        checkoutCalls += 1;
        throw new Error("checkout must not open for a zero-total booking");
      },
      cleanupBooking: async () => {
        cleanupCalls += 1;
      },
      verifyPayment: async () => {},
    });

    assert.deepEqual(result, {
      appointmentId: "apt-free",
      invoiceId: "invoice-free",
    });
    assert.equal(createOrderCalls, 0);
    assert.equal(checkoutCalls, 0);
    // The appointment is confirmed, so it must not be cancelled behind the patient.
    assert.equal(cleanupCalls, 0);
  });

  test("an ordinary payable booking is unaffected", async () => {
    const calls: string[] = [];

    const result = await runPatientBookingPaymentFlow({
      createBooking: async () => {
        calls.push("create");
        return { appointmentId: "apt-1", invoiceId: "invoice-1" };
      },
      checkInvoiceSettled: async () => false,
      createPaymentOrder: async () => {
        calls.push("order");
        return {
          orderId: "order-1",
          amountPaise: 55000,
          currency: "INR",
          keyId: "rzp_test_abc",
        };
      },
      launchCheckout: async () => {
        calls.push("checkout");
        return {
          razorpay_order_id: "order-1",
          razorpay_payment_id: "pay-1",
          razorpay_signature: "sig-1",
        };
      },
      verifyPayment: async () => {
        calls.push("verify");
      },
    });

    assert.deepEqual(calls, ["create", "order", "checkout", "verify"]);
    assert.deepEqual(result, {
      appointmentId: "apt-1",
      invoiceId: "invoice-1",
    });
  });
});

describe("a checkout that does not report back is settled by the gateway", () => {
  const order = {
    orderId: "order-1",
    amountPaise: 200000,
    currency: "INR",
    keyId: "rzp_test_abc",
  };
  const closedWindow = async (): Promise<never> => {
    throw new Error("Payment was cancelled.");
  };

  test("money the gateway already has completes the booking", async () => {
    let cancelled = false;
    const booking = await runPatientBookingPaymentFlow({
      createBooking: async () => ({
        appointmentId: "apt-1",
        invoiceId: "inv-1",
      }),
      createPaymentOrder: async () => order,
      launchCheckout: closedWindow,
      verifyPayment: async () => undefined,
      checkPayment: async () => "paid",
      cleanupBooking: async () => {
        cancelled = true;
      },
    });

    assert.deepEqual(booking, { appointmentId: "apt-1", invoiceId: "inv-1" });
    assert.equal(cancelled, false);
  });

  test("a payment the bank is still confirming keeps the booking", async () => {
    let cancelled = false;
    await assert.rejects(
      runPatientBookingPaymentFlow({
        createBooking: async () => ({
          appointmentId: "apt-1",
          invoiceId: "inv-1",
        }),
        createPaymentOrder: async () => order,
        launchCheckout: closedWindow,
        verifyPayment: async () => undefined,
        checkPayment: async () => "processing",
        cleanupBooking: async () => {
          cancelled = true;
        },
      }),
      (error: unknown) =>
        error instanceof BookingPaymentFlowError &&
        error.processing &&
        error.appointmentId === "apt-1",
    );
    assert.equal(cancelled, false);
  });

  test("nothing paid: the booking is let go as before", async () => {
    let cancelled = false;
    await assert.rejects(
      runPatientBookingPaymentFlow({
        createBooking: async () => ({
          appointmentId: "apt-1",
          invoiceId: "inv-1",
        }),
        createPaymentOrder: async () => order,
        launchCheckout: closedWindow,
        verifyPayment: async () => undefined,
        checkPayment: async () => "unpaid",
        cleanupBooking: async () => {
          cancelled = true;
        },
      }),
      (error: unknown) =>
        error instanceof BookingPaymentFlowError && !error.processing,
    );
    assert.equal(cancelled, true);
  });

  test("a failed check never turns into a lost booking or a crash", async () => {
    await assert.rejects(
      runPatientBookingPaymentFlow({
        createBooking: async () => ({
          appointmentId: "apt-1",
          invoiceId: "inv-1",
        }),
        createPaymentOrder: async () => order,
        launchCheckout: closedWindow,
        verifyPayment: async () => undefined,
        checkPayment: async () => {
          throw new Error("network");
        },
      }),
      (error: unknown) =>
        error instanceof BookingPaymentFlowError &&
        error.message === "Payment was cancelled.",
    );
  });

  test("an invoice paid at the gateway resolves; one in flight says so", async () => {
    const paid = await runPatientInvoicePaymentFlow({
      invoiceId: "inv-1",
      createPaymentOrder: async () => order,
      launchCheckout: closedWindow,
      verifyPayment: async () => undefined,
      checkPayment: async () => "paid",
    });
    assert.equal(paid, "inv-1");

    await assert.rejects(
      runPatientInvoicePaymentFlow({
        invoiceId: "inv-1",
        createPaymentOrder: async () => order,
        launchCheckout: closedWindow,
        verifyPayment: async () => undefined,
        checkPayment: async () => "processing",
      }),
      (error: unknown) =>
        error instanceof InvoicePaymentFlowError && error.processing,
    );
  });
});

describe("the Razorpay checkout window", () => {
  type FakeOptions = {
    handler: (response: unknown) => void;
    modal?: { ondismiss?: () => void };
  };
  const order = { orderId: "order_1", amountPaise: 50000, currency: "INR", keyId: "rzp_test" };
  const checkoutInput = {
    order,
    clinicName: "Clinic",
    description: "Consultation",
    patientName: "Asha",
    patientEmail: "asha@example.com",
    patientPhone: "+919876543210",
  };

  function installFakeRazorpay(script: (options: FakeOptions, fire: (event: string) => void) => void) {
    const globalRef = globalThis as unknown as { window?: unknown; document?: unknown };
    const previous = globalRef.window;
    const previousDocument = globalRef.document;
    class FakeRazorpay {
      private listeners: Record<string, () => void> = {};
      private readonly options: FakeOptions;
      constructor(options: FakeOptions) {
        this.options = options;
      }
      on(event: string, handler: () => void) {
        this.listeners[event] = handler;
      }
      open() {
        script(this.options, (event) => this.listeners[event]?.());
      }
    }
    globalRef.window = { Razorpay: FakeRazorpay };
    globalRef.document = {};
    return () => {
      globalRef.window = previous;
      globalRef.document = previousDocument;
    };
  }

  test("a failed attempt followed by a successful retry resolves with the payment", async () => {
    const success = {
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_2",
      razorpay_signature: "sig",
    };
    const restore = installFakeRazorpay((options, fire) => {
      fire("payment.failed");
      options.handler(success);
    });
    try {
      assert.deepEqual(await launchRazorpayCheckout(checkoutInput), success);
    } finally {
      restore();
    }
  });

  test("closing the window after a failed attempt rejects with the failure", async () => {
    const restore = installFakeRazorpay((options, fire) => {
      fire("payment.failed");
      options.modal?.ondismiss?.();
    });
    try {
      await assert.rejects(
        launchRazorpayCheckout(checkoutInput),
        /Payment failed before verification\./,
      );
    } finally {
      restore();
    }
  });
});
