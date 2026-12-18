import { z } from "zod";
import { BLOOD_GROUPS } from "./blood-bank.helpers";
import { localDateTimeToIso } from "./wastage.helpers";

/** The backend tolerates a little clock skew; match it so a just-now entry is not refused. */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

export const wastageFormSchema = z
  .object({
    componentId: z.string(),
    bloodBankId: z.string(),
    componentCode: z.string().trim().max(60, "Component code must be at most 60 characters"),
    bloodGroup: z.string(),
    volumeMl: z
      .string()
      .trim()
      .refine(
        (value) =>
          value === "" ||
          (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 5000),
        "Volume must be a whole number between 1 and 5000 mL",
      ),
    reasonCode: z.string().trim().min(1, "Choose a wastage reason").max(60),
    wastedAt: z.string().min(1, "Enter when the wastage happened"),
    disposalId: z.string(),
    remarks: z.string().trim().max(2000, "Remarks must be at most 2000 characters"),
  })
  .superRefine((values, ctx) => {
    const add = (path: keyof typeof values, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });

    // With a component the bank, code, group and volume come from it.
    if (!values.componentId) {
      if (!values.bloodBankId) add("bloodBankId", "Choose the blood bank");
      if (!values.componentCode) add("componentCode", "Choose the component type");
      if (!(BLOOD_GROUPS as readonly string[]).includes(values.bloodGroup)) {
        add("bloodGroup", "Choose the blood group");
      }
      if (!values.volumeMl) add("volumeMl", "Enter the volume wasted in mL");
    }

    const iso = localDateTimeToIso(values.wastedAt);
    if (values.wastedAt && !iso) {
      add("wastedAt", "Enter a valid date and time");
    } else if (iso && new Date(iso).getTime() > Date.now() + FUTURE_SKEW_MS) {
      add("wastedAt", "Wastage cannot be dated in the future");
    }
  });

export type WastageFormValues = z.infer<typeof wastageFormSchema>;

export const emptyWastageFormValues: WastageFormValues = {
  componentId: "",
  bloodBankId: "",
  componentCode: "",
  bloodGroup: "",
  volumeMl: "",
  reasonCode: "",
  wastedAt: "",
  disposalId: "",
  remarks: "",
};

export function toWastagePayload(values: WastageFormValues) {
  const wastedAt = localDateTimeToIso(values.wastedAt) ?? values.wastedAt;
  const shared = {
    reasonCode: values.reasonCode,
    wastedAt,
    ...(values.volumeMl ? { volumeMl: Number(values.volumeMl) } : {}),
    ...(values.disposalId ? { disposalId: values.disposalId } : {}),
    ...(values.remarks ? { remarks: values.remarks } : {}),
  };
  if (values.componentId) return { componentId: values.componentId, ...shared };
  return {
    bloodBankId: values.bloodBankId,
    componentCode: values.componentCode,
    bloodGroup: values.bloodGroup as (typeof BLOOD_GROUPS)[number],
    ...shared,
  };
}
