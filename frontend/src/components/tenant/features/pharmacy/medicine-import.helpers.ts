import { z } from "zod";

export const MEDICINE_IMPORT_ACCEPT = ".csv,.xlsx,.xls";
export const MEDICINE_IMPORT_ALLOWED_EXTENSIONS = ["csv", "xlsx", "xls"] as const;

export interface MedicineImportFileLike {
  name: string;
  size: number;
}

export function hasAcceptedMedicineImportExtension(fileName: string): boolean {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MEDICINE_IMPORT_ALLOWED_EXTENSIONS.includes(
    extension as (typeof MEDICINE_IMPORT_ALLOWED_EXTENSIONS)[number],
  );
}

const medicineImportFileSchema = z
  .custom<File>((value) => {
    return (
      typeof File !== "undefined" &&
      value instanceof File
    );
  }, "Select a CSV or Excel file")
  .refine((file) => file.size > 0, "Selected file is empty")
  .refine(
    (file) => hasAcceptedMedicineImportExtension(file.name),
    "Only CSV, XLSX, or XLS files are allowed",
  );

export const medicineImportSchema = z.object({
  file: medicineImportFileSchema,
  warehouseId: z.string().optional(),
});

export type MedicineImportFormValues = z.infer<typeof medicineImportSchema>;
