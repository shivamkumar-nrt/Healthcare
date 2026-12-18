import { z } from "zod";
import type { PrescriptionTableRow } from "@/components/tenant/features/consultations/ManualPrescriptionTable";
import type {
  PrescriptionTemplate,
  PrescriptionTemplateInput,
  PrescriptionTemplateItem,
} from "@/services/prescription-templates.service";

/**
 * Medical Masters → Prescription Templates Add/Edit form (18-11-2026). The
 * medicine rows have the consultation table's shape, so the modal reuses
 * `ManualPrescriptionTable` unchanged.
 */

const rowSchema = z.object({
  id: z.string(),
  medication: z.string().max(200, "Medicine name is too long"),
  medicineId: z.string().optional(),
  type: z.string().optional(),
  dosage: z.string().max(120),
  frequency: z.string().max(120),
  timing: z.string().max(60).optional(),
  duration: z.string().max(120),
  startFrom: z.string().max(60).optional(),
  instructions: z.string().max(1000),
});

export const prescriptionTemplateMasterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Template name is required")
    .max(120, "Keep the name under 120 characters"),
  /** "" = All doctors. */
  doctorId: z.string(),
  status: z.enum(["Active", "Inactive"]),
  diagnoses: z
    .array(z.object({ code: z.string(), description: z.string() }))
    .max(50, "Up to 50 diagnoses"),
  items: z
    .array(rowSchema)
    .max(50, "Up to 50 medicines")
    .refine((rows) => rows.some((row) => row.medication.trim()), {
      message: "Add at least one medicine",
    }),
  generalInstructions: z
    .string()
    .max(2000, "Keep general instructions under 2000 characters"),
});

export type PrescriptionTemplateMasterFormValues = z.infer<
  typeof prescriptionTemplateMasterSchema
>;

let rowCounter = 0;

/** A blank medicine row with a fresh id, filled with `partial`. */
export function emptyTemplateRow(
  partial: Partial<PrescriptionTableRow>,
): PrescriptionTableRow {
  rowCounter += 1;
  return {
    id: `template-row-${Date.now().toString(36)}-${rowCounter}`,
    medication: "",
    dosage: "",
    frequency: "",
    timing: "",
    duration: "",
    startFrom: "",
    instructions: "",
    ...partial,
  };
}

const OPTIONAL_FIELDS = [
  "type",
  "dosage",
  "frequency",
  "timing",
  "duration",
  "startFrom",
  "instructions",
] as const;

/** The form as the API body: trimmed, blank rows and blank fields dropped. */
export function toTemplateInput(
  values: PrescriptionTemplateMasterFormValues,
): PrescriptionTemplateInput {
  const items = values.items
    .filter((row) => row.medication.trim())
    .map((row) => {
      const item: PrescriptionTemplateItem = {
        medication: row.medication.trim(),
      };
      if (row.medicineId) item.medicineId = row.medicineId;
      for (const field of OPTIONAL_FIELDS) {
        const value = row[field]?.trim();
        if (value) item[field] = value;
      }
      return item;
    });
  return {
    name: values.name.trim(),
    doctorId: values.doctorId || null,
    isActive: values.status === "Active",
    diagnoses: values.diagnoses,
    items,
    generalInstructions: values.generalInstructions.trim() || null,
  };
}

/** Form values for a new template (for `defaultDoctorId`) or an existing one. */
export function toTemplateFormValues(
  template: PrescriptionTemplate | null,
  defaultDoctorId: string,
): PrescriptionTemplateMasterFormValues {
  if (!template) {
    return {
      name: "",
      doctorId: defaultDoctorId,
      status: "Active",
      diagnoses: [],
      items: [],
      generalInstructions: "",
    };
  }
  return {
    name: template.name,
    doctorId: template.doctorId ?? "",
    status: template.isActive ? "Active" : "Inactive",
    diagnoses: template.diagnoses.map((diagnosis) => ({ ...diagnosis })),
    items: template.items.map((item) =>
      emptyTemplateRow({
        medication: item.medication,
        medicineId: item.medicineId ?? undefined,
        type: item.type ?? undefined,
        dosage: item.dosage ?? "",
        frequency: item.frequency ?? "",
        timing: item.timing ?? "",
        duration: item.duration ?? "",
        startFrom: item.startFrom ?? "",
        instructions: item.instructions ?? "",
      }),
    ),
    generalInstructions: template.generalInstructions ?? "",
  };
}

type FieldError = { message?: string } | undefined;
type ItemsErrors =
  | ({ message?: string; root?: FieldError } & Partial<
      Record<number, Record<string, FieldError> | undefined>
    >)
  | Array<Record<string, FieldError> | undefined>
  | undefined;

/**
 * The message to show under the medicine table: the list's own error, or else
 * the first error on any row (a row's error is stored on that row, so without
 * this a bad row would make Create silently do nothing).
 */
export function itemsErrorMessage(errors: unknown): string | null {
  const list = errors as ItemsErrors;
  if (!list) return null;
  if (!Array.isArray(list)) {
    if (list.message) return list.message;
    if (list.root?.message) return list.root.message;
  }
  for (const row of Object.values(list as object) as unknown[]) {
    if (!row || typeof row !== "object") continue;
    for (const field of Object.values(row as Record<string, FieldError>)) {
      if (field && typeof field === "object" && field.message) {
        return field.message;
      }
    }
  }
  return null;
}
