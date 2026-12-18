import { z } from "zod";

/**
 * An additional discount given at the counter to settle a bill.
 *
 * The desk can type it in rupees or as a percentage of what is still due
 * (not the bill total, so 100% always settles the bill); the server only ever
 * takes rupees, never more than what is still due, and needs a reason. These
 * rules are kept apart from the dialog so they can be tested.
 */

export type DiscountMode = "amount" | "percent";

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The rupees a typed value comes to; 0 for anything that is not a number. */
export function discountRupees(
  mode: DiscountMode,
  value: number,
  amountDue: number,
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return mode === "percent" ? round2((amountDue * value) / 100) : round2(value);
}

export function buildInvoiceDiscountSchema(input: { amountDue: number }) {
  return z
    .object({
      mode: z.enum(["amount", "percent"]),
      value: z.coerce
        .number({ message: "Enter the discount" })
        .positive("Enter the discount"),
      reason: z
        .string()
        .trim()
        .min(1, "A reason is required")
        .max(500, "Keep the reason under 500 characters"),
    })
    .superRefine((values, ctx) => {
      if (values.mode === "percent" && values.value > 100) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: "A percentage cannot be more than 100",
        });
        return;
      }
      const rupees = discountRupees(values.mode, values.value, input.amountDue);
      if (rupees > round2(input.amountDue)) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: `Discount cannot be more than the amount due (₹${round2(
            input.amountDue,
          ).toFixed(2)})`,
        });
      }
    });
}

export type InvoiceDiscountFormInput = z.input<
  ReturnType<typeof buildInvoiceDiscountSchema>
>;
export type InvoiceDiscountFormValues = z.output<
  ReturnType<typeof buildInvoiceDiscountSchema>
>;
