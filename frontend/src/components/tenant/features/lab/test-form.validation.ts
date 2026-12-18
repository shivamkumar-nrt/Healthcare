import { z } from "zod";

export const labTestParameterSchema = z.object({
  name: z.string().trim().min(1, "Parameter name is required"),
  unit: z.string().trim(),
  refRangeMale: z.string().trim(),
  refRangeFemale: z.string().trim(),
});

export const labTestFormSchema = z.object({
  name: z.string().trim().min(2, "Test name is required"),
  shortName: z.string().trim().min(2, "Test code is required"),
  category: z.string().trim().min(1, "Category is required"),
  department: z.string().trim().min(1, "Department is required"),
  sampleType: z.string().trim().min(1, "Sample type is required"),
  sampleVolume: z.string().trim().min(1, "Sample volume is required"),
  containerType: z.string().trim().min(1, "Container type is required"),
  price: z.coerce.number().min(0, "Price must be 0 or more"),
  cost: z.coerce.number().min(0, "Cost must be 0 or more"),
  /** The GST & Taxes entry it is charged at; none is exempt (04-11-2026). */
  taxRateId: z.string().nullable().default(null),
  tatHours: z.coerce
    .number()
    .int()
    .min(0, "TAT must be 0 or more")
    .max(8760, "TAT cannot be more than 8760 hours (1 year)"),
  instructions: z.string().default(""),
  fastingRequired: z.enum(["yes", "no"]).default("no"),
  homeCollection: z.enum(["yes", "no"]).default("no"),
  reportFormat: z.enum(["Numeric", "Descriptive", "Image"]).default("Numeric"),
  parameters: z
    .array(labTestParameterSchema)
    .min(1, "At least one parameter is required"),
});

export type LabTestFormValues = z.infer<typeof labTestFormSchema>;

export const labTestRequiredFieldLabels = [
  "Test Name",
  "Test Code",
  "Category",
  "Department",
  "Sample Type",
  "Sample Volume",
  "Container Type",
] as const;

export const emptyLabTestFormValues: LabTestFormValues = {
  name: "",
  shortName: "",
  category: "",
  department: "",
  sampleType: "",
  sampleVolume: "",
  containerType: "",
  price: 0,
  cost: 0,
  taxRateId: null,
  tatHours: 0,
  instructions: "",
  fastingRequired: "no",
  homeCollection: "no",
  reportFormat: "Numeric",
  parameters: [{ name: "", unit: "", refRangeMale: "", refRangeFemale: "" }],
};
