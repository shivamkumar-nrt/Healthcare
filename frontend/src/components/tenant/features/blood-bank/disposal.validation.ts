import { z } from "zod";

export const DISPOSAL_TARGET_KINDS = ["component", "unit"] as const;
export type DisposalTargetKind = (typeof DISPOSAL_TARGET_KINDS)[number];

export const disposalRequestSchema = z
  .object({
    kind: z.enum(DISPOSAL_TARGET_KINDS),
    componentId: z.string(),
    unitId: z.string(),
    reasonCode: z
      .string()
      .trim()
      .min(1, "Choose a disposal reason")
      .max(60, "Reason must be at most 60 characters"),
    category: z.string().trim().max(80, "Category must be at most 80 characters"),
    remarks: z.string().trim().max(2000, "Remarks must be at most 2000 characters"),
  })
  .superRefine((values, ctx) => {
    if (values.kind === "component" && !values.componentId) {
      ctx.addIssue({
        code: "custom",
        path: ["componentId"],
        message: "Choose the component to dispose",
      });
    }
    if (values.kind === "unit" && !values.unitId) {
      ctx.addIssue({
        code: "custom",
        path: ["unitId"],
        message: "Choose the rejected unit to dispose",
      });
    }
  });

export type DisposalRequestValues = z.infer<typeof disposalRequestSchema>;

export const emptyDisposalRequestValues: DisposalRequestValues = {
  kind: "component",
  componentId: "",
  unitId: "",
  reasonCode: "",
  category: "",
  remarks: "",
};

/** Exactly one of componentId / unitId is sent, as the backend requires. */
export function toDisposalPayload(values: DisposalRequestValues) {
  return {
    ...(values.kind === "component"
      ? { componentId: values.componentId }
      : { unitId: values.unitId }),
    reasonCode: values.reasonCode,
    ...(values.category ? { category: values.category } : {}),
    ...(values.remarks ? { remarks: values.remarks } : {}),
  };
}

/** Statuses the backend accepts for a component sent for disposal. */
export const DISPOSABLE_COMPONENT_STATUSES = [
  "EXPIRED",
  "REJECTED",
  "QUARANTINE",
  "AVAILABLE",
  "RETURNED",
] as const;
