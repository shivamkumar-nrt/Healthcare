import { z } from "zod";

/**
 * Each row of an order names a different test. The same test twice was
 * accepted, so it was run and billed twice; the repeat is flagged on its row.
 */
export function refineUniqueLabTests(
  tests: Array<{ testId?: string }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  tests.forEach((row, index) => {
    const id = row.testId?.trim();
    if (!id) return;
    if (seen.has(id)) {
      ctx.addIssue({
        code: "custom",
        path: [index, "testId"],
        message: "This test is already added",
      });
    }
    seen.add(id);
  });
}

/** The tests a row may pick: its own, and any not already on another row. */
export function availableLabTestsForRow<T extends { id: string }>(
  catalog: T[],
  rows: Array<{ testId?: string } | undefined> | undefined,
  rowIndex: number,
): T[] {
  const takenElsewhere = new Set(
    (rows ?? [])
      .filter((_, index) => index !== rowIndex)
      .map((row) => row?.testId?.trim())
      .filter((id): id is string => Boolean(id)),
  );
  return catalog.filter((test) => !takenElsewhere.has(test.id));
}

export const labOrderFormSchema = z.object({
  patientId: z.string().trim().min(1, "Patient is required"),
  doctorId: z.string().trim().min(1, "Doctor is required"),
  priority: z.enum(["Routine", "Urgent", "STAT"]).default("Routine"),
  clinicalNotes: z.string().default(""),
  notes: z.string().default(""),
  discount: z
    .preprocess(
      (val) => (val === "" || val === null || val === undefined || Number.isNaN(val) ? 0 : val),
      z.coerce.number().min(0, "Discount must be 0 or more").default(0),
    ),
  tests: z
    .array(
      z.object({
        testId: z.string().trim().min(1, "Test is required"),
      }),
    )
    .min(1, "At least one test is required")
    .superRefine(refineUniqueLabTests),
});

export type LabOrderFormValues = z.infer<typeof labOrderFormSchema>;

export const emptyLabOrderFormValues: LabOrderFormValues = {
  patientId: "",
  doctorId: "",
  priority: "Routine",
  clinicalNotes: "",
  notes: "",
  discount: 0,
  tests: [{ testId: "" }],
};
