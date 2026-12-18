import { z } from "zod";

/** One branch's opening as typed: blank means 0, which opens from zero. */
export const branchOpeningSchema = z.object({
  openingBalance: z
    .string()
    .trim()
    .refine((value) => value === "" || /^\d+(\.\d{1,2})?$/.test(value), {
      message: "Enter an amount of 0 or more, with at most 2 decimals.",
    }),
  openingBalanceType: z.enum(["Dr", "Cr"]),
});

export type BranchOpeningFormValues = z.infer<typeof branchOpeningSchema>;
