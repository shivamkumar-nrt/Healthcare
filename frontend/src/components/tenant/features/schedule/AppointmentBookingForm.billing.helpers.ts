export const appointmentPaymentStates = ["paid", "unpaid"] as const;
export const appointmentPaymentMethods = [
  "Cash",
  "Card",
  "UPI",
  "Bank Transfer",
  "Insurance",
] as const;

export type AppointmentPaymentState =
  (typeof appointmentPaymentStates)[number];
export type AppointmentPaymentMethod =
  (typeof appointmentPaymentMethods)[number];

export function validateAppointmentBillingSelection(input: {
  paymentState: AppointmentPaymentState;
  paymentMethod?: AppointmentPaymentMethod;
}): string | null {
  if (input.paymentState === "paid" && !input.paymentMethod) {
    return "Payment method is required when marking paid";
  }

  return null;
}
