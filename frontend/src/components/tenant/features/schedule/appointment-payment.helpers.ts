import { z } from "zod";

import type {
  AppointmentBillingPaymentMethod,
  CollectAppointmentPaymentPayload,
} from "../../../../services/appointments.service";

/**
 * Collecting payment for an OPD appointment, in parts.
 *
 * A patient often settles one visit several ways — some cash, the rest on UPI,
 * part of it on insurance — so the popup is a list of lines, each a mode and an
 * amount, rather than one amount and one mode. These are the rules that list
 * has to obey, kept apart from the dialog so they can be tested without one.
 */

/** The modes the server records a manual payment under, in the desk's order. */
export const APPOINTMENT_PAYMENT_METHODS: readonly AppointmentBillingPaymentMethod[] =
  ["Cash", "UPI", "Card", "Insurance", "Bank Transfer"];

/** A mode whose money is traceable by a number someone will ask for later. */
export function paymentMethodTakesReference(
  method: AppointmentBillingPaymentMethod,
): boolean {
  return method !== "Cash";
}

export function referencePlaceholder(
  method: AppointmentBillingPaymentMethod,
): string {
  switch (method) {
    case "UPI":
      return "UTR / transaction ID";
    case "Card":
      return "Approval / slip no.";
    case "Insurance":
      return "Claim / TPA reference";
    case "Bank Transfer":
      return "Transfer reference";
    default:
      return "Reference";
  }
}

/** Rupees to the paisa, so 0.1 + 0.2 sums to 0.3 and not 0.30000000000000004. */
export function roundRupees(value: number): number {
  return Math.round(value * 100) / 100;
}

export function sumPaymentLines(
  lines: ReadonlyArray<{ amount?: unknown }>,
): number {
  return roundRupees(
    lines.reduce((sum, line) => {
      const amount = Number(line.amount);
      return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
    }, 0),
  );
}

const paymentLineSchema = z.object({
  method: z.enum(
    APPOINTMENT_PAYMENT_METHODS as [
      AppointmentBillingPaymentMethod,
      ...AppointmentBillingPaymentMethod[],
    ],
  ),
  amount: z.coerce
    .number({ message: "Enter an amount" })
    .positive("Enter an amount")
    .refine(
      (value) => Math.abs(roundRupees(value) - value) < 1e-9,
      "Up to two decimal places",
    ),
  reference: z.string().trim().max(120, "Keep it under 120 characters"),
});

/**
 * The form, bound to what is due on the bill now. Less than the full amount is
 * allowed — the bill goes to partial and the rest stays due — but never more.
 */
export function buildAppointmentPaymentSchema(amountDue: number) {
  return z
    .object({
      payments: z.array(paymentLineSchema).min(1, "Add a payment mode"),
      notes: z.string().trim().max(1000, "Keep it under 1000 characters"),
    })
    .superRefine((values, ctx) => {
      const total = sumPaymentLines(values.payments);
      if (total > roundRupees(amountDue)) {
        ctx.addIssue({
          code: "custom",
          path: ["payments"],
          message: `That is ₹${total.toFixed(2)}, more than the ₹${roundRupees(amountDue).toFixed(2)} due.`,
        });
      }
    });
}

export type AppointmentPaymentFormInput = z.input<
  ReturnType<typeof buildAppointmentPaymentSchema>
>;
export type AppointmentPaymentFormValues = z.output<
  ReturnType<typeof buildAppointmentPaymentSchema>
>;

/** A new line: the whole remaining balance, in cash, which is the usual case. */
export function buildPaymentLine(
  remaining: number,
  method: AppointmentBillingPaymentMethod = "Cash",
): AppointmentPaymentFormInput["payments"][number] {
  return {
    method,
    amount: remaining > 0 ? roundRupees(remaining) : "",
    reference: "",
  };
}

/**
 * The next mode to offer when a line is added: the first one not already on
 * the list, so "+ Add payment mode" after Cash opens on UPI rather than a
 * second Cash line.
 */
export function nextPaymentMethod(
  used: ReadonlyArray<AppointmentBillingPaymentMethod>,
): AppointmentBillingPaymentMethod {
  return (
    APPOINTMENT_PAYMENT_METHODS.find((method) => !used.includes(method)) ??
    "Cash"
  );
}

export function toCollectPaymentPayload(
  values: AppointmentPaymentFormValues,
): CollectAppointmentPaymentPayload {
  return {
    payments: values.payments.map((line) => ({
      method: line.method,
      amount: roundRupees(line.amount),
      ...(line.reference ? { reference: line.reference } : {}),
    })),
    ...(values.notes ? { notes: values.notes } : {}),
  };
}
