/**
 * A website/portal booking whose online payment is still pending.
 *
 * The backend holds the slot for up to 15 minutes while the patient pays
 * (`awaitingOnlinePaymentUntil` on the appointment). Until then it is shown on
 * the calendar and the queue like any booking, but marked "Awaiting payment",
 * muted, and the consultation cannot be started on it — the backend refuses
 * that too, including the "start without payment" override.
 *
 * Kept free of React and runtime imports so the node test runner can load it.
 */

export const AWAITING_PAYMENT_LABEL = "Awaiting payment";

/** Statuses a held booking can be in; anything later has moved on. */
const HOLDABLE_STATUSES = new Set([
  // API values
  "scheduled",
  "confirmed",
  "checked_in",
  // OPD calendar labels
  "Scheduled",
  "Confirmed",
  "Waiting",
  // Consultation queue labels
  "Checked-In",
]);

export function isAwaitingOnlinePaymentBooking(
  booking:
    | {
        status?: string | null;
        awaitingOnlinePaymentUntil?: string | null;
      }
    | null
    | undefined,
): boolean {
  if (!booking?.awaitingOnlinePaymentUntil) {
    return false;
  }
  return booking.status ? HOLDABLE_STATUSES.has(booking.status) : true;
}

/** "Awaiting payment · held until 3:45 pm" for tooltips. */
export function describeAwaitingPayment(
  until: string | null | undefined,
): string {
  if (!until) {
    return AWAITING_PAYMENT_LABEL;
  }
  const date = new Date(until);
  if (Number.isNaN(date.getTime())) {
    return AWAITING_PAYMENT_LABEL;
  }
  const time = date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${AWAITING_PAYMENT_LABEL} · online checkout open, slot held until ${time}`;
}

export const AWAITING_PAYMENT_START_BLOCKED_MESSAGE =
  "This booking is awaiting online payment. The consultation can start once the patient has paid.";

/** Whether a status change would start the consultation. */
export function isConsultationStartStatus(status: string): boolean {
  return status === "in_consultation" || status === "Engaged";
}
