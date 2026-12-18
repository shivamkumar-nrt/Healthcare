export interface PatientBookingPaymentContext {
  appointmentId: string;
  invoiceId: string | null;
}

export interface PatientBookingPaymentOrder {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", handler: (error: unknown) => void) => void;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpaySuccessResponse) => void;
  modal?: {
    ondismiss?: () => void;
  };
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
};

export class BookingPaymentFlowError extends Error {
  appointmentId: string | null;
  invoiceId: string | null;
  /** The bank is still confirming the payment: keep the booking, do not retry. */
  processing: boolean;

  constructor(
    message: string,
    context?: Partial<PatientBookingPaymentContext> | null,
    options?: { processing?: boolean },
  ) {
    super(message);
    this.name = "BookingPaymentFlowError";
    this.appointmentId = context?.appointmentId ?? null;
    this.invoiceId = context?.invoiceId ?? null;
    this.processing = options?.processing ?? false;
  }
}

export class InvoicePaymentFlowError extends Error {
  invoiceId: string;
  /** The bank is still confirming the payment: do not ask for it again. */
  processing: boolean;

  constructor(
    message: string,
    invoiceId: string,
    options?: { processing?: boolean },
  ) {
    super(message);
    this.name = "InvoicePaymentFlowError";
    this.invoiceId = invoiceId;
    this.processing = options?.processing ?? false;
  }
}

/**
 * Where the patient's money stands, as the payment gateway itself reports it
 * (asked through our server). The checkout window's own result is not enough:
 * the tab can close, the network drop, or a UPI request be approved on the
 * phone after the window was shut - and the money may have moved anyway.
 */
export type PaymentCheckState = "paid" | "processing" | "unpaid";
export type PaymentCheck = (invoiceId: string) => Promise<PaymentCheckState>;

export const PAYMENT_PROCESSING_MESSAGE =
  "Your bank is still confirming this payment. Your booking is held and will update by itself once it is confirmed - please don't pay again.";

/** Ask, but never let a failed check turn into a second failure. */
async function askGateway(
  check: PaymentCheck | undefined,
  invoiceId: string,
): Promise<PaymentCheckState | null> {
  if (!check) {
    return null;
  }
  try {
    return await check(invoiceId);
  } catch {
    return null;
  }
}

/**
 * Whether the server has already recorded this invoice as settled.
 *
 * Supplied by the caller so the helper stays free of transport concerns. A
 * lookup that itself fails answers `false`: the flow then behaves exactly as it
 * did before this check existed, rather than claiming a payment it cannot see.
 */
export type InvoiceSettledCheck = (invoiceId: string) => Promise<boolean>;

async function isInvoiceSettled(
  check: InvoiceSettledCheck | undefined,
  invoiceId: string,
): Promise<boolean> {
  if (!check) {
    return false;
  }

  try {
    return await check(invoiceId);
  } catch {
    return false;
  }
}

export async function runPatientBookingPaymentFlow(input: {
  existingBooking?: PatientBookingPaymentContext | null;
  createBooking: () => Promise<PatientBookingPaymentContext>;
  createPaymentOrder: (
    invoiceId: string,
  ) => Promise<PatientBookingPaymentOrder>;
  /**
   * Asked before retrying a payment, and again if verification fails after the
   * money has moved. Optional only so existing callers keep compiling; without
   * it the dead end described below is still reachable.
   */
  checkInvoiceSettled?: InvoiceSettledCheck;
  /**
   * Asked whenever the checkout does not end in a verified payment, before
   * anything is cancelled: a payment the gateway already has, or is still
   * confirming, must never lose its booking.
   */
  checkPayment?: PaymentCheck;
  cleanupBooking?: (booking: PatientBookingPaymentContext) => Promise<void>;
  launchCheckout: (
    order: PatientBookingPaymentOrder,
    booking: PatientBookingPaymentContext,
  ) => Promise<RazorpaySuccessResponse>;
  verifyPayment: (
    invoiceId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
      paymentMethod?: string;
    },
  ) => Promise<void>;
}): Promise<PatientBookingPaymentContext> {
  const booking = input.existingBooking ?? (await input.createBooking());
  let checkoutCompleted = false;

  if (!booking.invoiceId) {
    throw new BookingPaymentFlowError(
      "Appointment invoice was not generated. Please try again.",
      booking,
    );
  }

  /*
   * Only an invoice that is still owing goes to checkout.
   *
   * Two different paths arrive at a settled invoice, and both used to end in the
   * same dead end — the page offering "Retry Payment" on something the server
   * answers with "Invoice is already paid." forever, while the back button
   * refuses too because the appointment exists, and nothing on screen says the
   * booking is already complete.
   *
   * The first path needs no failure at all: a zero-total booking (a free review
   * visit, or a doctor with no consultation fee) is invoiced `paid` on creation
   * by design, so the very first payment attempt is refused. The second is a
   * genuine retry after `verifyPayment` — which runs *after* Razorpay has taken
   * the money — failed on the way back.
   *
   * So this is asked for every booking, new or resumed, rather than for retries
   * alone. On an ordinary paid booking the invoice is `pending`, the answer is
   * no, and the flow continues as before at the cost of one request.
   */
  if (await isInvoiceSettled(input.checkInvoiceSettled, booking.invoiceId)) {
    return booking;
  }

  try {
    const paymentOrder = await input.createPaymentOrder(booking.invoiceId);
    const payment = await input.launchCheckout(paymentOrder, booking);
    checkoutCompleted = true;
    await input.verifyPayment(booking.invoiceId, {
      razorpayOrderId: payment.razorpay_order_id,
      razorpayPaymentId: payment.razorpay_payment_id,
      razorpaySignature: payment.razorpay_signature,
      paymentMethod: "razorpay",
    });
    return booking;
  } catch (error) {
    if (error instanceof BookingPaymentFlowError) {
      throw error;
    }

    // Before giving up on the booking, ask the gateway what really happened.
    const gatewayState = await askGateway(
      input.checkPayment,
      booking.invoiceId,
    );
    if (gatewayState === "paid") {
      return booking;
    }
    if (gatewayState === "processing") {
      throw new BookingPaymentFlowError(PAYMENT_PROCESSING_MESSAGE, booking, {
        processing: true,
      });
    }

    /*
     * The other half of the same problem: verification may have succeeded on the
     * server and failed only on the way back. The money has moved either way, so
     * the server's view of the invoice decides this, not the transport error.
     */
    if (
      checkoutCompleted &&
      (await isInvoiceSettled(input.checkInvoiceSettled, booking.invoiceId))
    ) {
      return booking;
    }

    const message =
      error instanceof Error ? error.message : "Payment was not completed.";
    if (!checkoutCompleted && input.cleanupBooking) {
      try {
        await input.cleanupBooking(booking);
        throw new BookingPaymentFlowError(message);
      } catch (cleanupError) {
        if (cleanupError instanceof BookingPaymentFlowError) {
          throw cleanupError;
        }
      }
    }
    throw new BookingPaymentFlowError(message, booking);
  }
}

export async function runPatientInvoicePaymentFlow(input: {
  invoiceId: string;
  createPaymentOrder: (
    invoiceId: string,
  ) => Promise<PatientBookingPaymentOrder>;
  launchCheckout: (
    order: PatientBookingPaymentOrder,
  ) => Promise<RazorpaySuccessResponse>;
  verifyPayment: (
    invoiceId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
      paymentMethod?: string;
    },
  ) => Promise<void>;
  /** Asked when the checkout does not end in a verified payment. */
  checkPayment?: PaymentCheck;
}): Promise<string> {
  try {
    const paymentOrder = await input.createPaymentOrder(input.invoiceId);
    const payment = await input.launchCheckout(paymentOrder);
    await input.verifyPayment(input.invoiceId, {
      razorpayOrderId: payment.razorpay_order_id,
      razorpayPaymentId: payment.razorpay_payment_id,
      razorpaySignature: payment.razorpay_signature,
      paymentMethod: "razorpay",
    });
    return input.invoiceId;
  } catch (error) {
    const gatewayState = await askGateway(input.checkPayment, input.invoiceId);
    if (gatewayState === "paid") {
      return input.invoiceId;
    }
    if (gatewayState === "processing") {
      throw new InvoicePaymentFlowError(
        PAYMENT_PROCESSING_MESSAGE,
        input.invoiceId,
        { processing: true },
      );
    }
    const message =
      error instanceof Error ? error.message : "Payment was not completed.";
    throw new InvoicePaymentFlowError(message, input.invoiceId);
  }
}

export async function loadRazorpayCheckoutScript(
  doc: Document = document,
): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }

  const razorpayWindow = window as Window & {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  };

  if (razorpayWindow.Razorpay) {
    return true;
  }

  const existingScript = doc.querySelector<HTMLScriptElement>(
    'script[data-razorpay-checkout="true"]',
  );
  if (existingScript) {
    return new Promise((resolve) => {
      existingScript.addEventListener("load", () => resolve(true), {
        once: true,
      });
      existingScript.addEventListener("error", () => resolve(false), {
        once: true,
      });
    });
  }

  return new Promise((resolve) => {
    const script = doc.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    doc.body.appendChild(script);
  });
}

export async function launchRazorpayCheckout(input: {
  order: PatientBookingPaymentOrder;
  clinicName: string;
  description: string;
  patientName: string;
  patientEmail: string;
  patientPhone: string;
}): Promise<RazorpaySuccessResponse> {
  const loaded = await loadRazorpayCheckoutScript();
  const razorpayWindow =
    typeof window === "undefined"
      ? null
      : (window as Window & {
          Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
        });

  if (!loaded || !razorpayWindow?.Razorpay) {
    throw new Error("Unable to load Razorpay checkout.");
  }

  const RazorpayCheckout = razorpayWindow.Razorpay;

  return new Promise<RazorpaySuccessResponse>((resolve, reject) => {
    /*
     * A failed attempt does not end the checkout: Razorpay keeps its window
     * open and lets the patient try again (another card, UPI, ...). Rejecting
     * on `payment.failed` used to give up on the booking right there - the
     * caller cancelled it - so a retry that then succeeded inside the same
     * window was never verified and the invoice stayed pending. The checkout
     * only ends on success or when the window is closed.
     */
    let lastFailure: string | null = null;
    const checkout = new RazorpayCheckout({
      key: input.order.keyId,
      amount: input.order.amountPaise,
      currency: input.order.currency,
      name: input.clinicName,
      description: input.description,
      order_id: input.order.orderId,
      prefill: {
        name: input.patientName,
        email: input.patientEmail,
        contact: input.patientPhone,
      },
      modal: {
        ondismiss: () =>
          reject(new Error(lastFailure ?? "Payment was cancelled.")),
      },
      handler: (response) => resolve(response),
    });

    checkout.on("payment.failed", () => {
      lastFailure = "Payment failed before verification.";
    });

    checkout.open();
  });
}
