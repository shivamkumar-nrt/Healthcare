import { z } from "zod";
import type {
  ProcedureCatalogDetail,
  ProcedureCatalogPayload,
} from "@/services/procedure-catalog.service";
import type { ProcedureRoomListItem } from "@/services/procedure-rooms.service";
import type { ProcedureScheduledCasePayload } from "@/services/procedure-workflow.service";

export const SCHEDULE_PROCEDURE_ANESTHESIA_OPTIONS = [
  "None",
  "Local",
  "General",
  "Spinal",
  "Sedation",
] as const;

export const SCHEDULE_PROCEDURE_MATERIAL_CATEGORY_OPTIONS = [
  "Medicine",
  "Consumable",
  "Disposable",
  "Implant",
  "Instrument",
  "Suture",
  "Anesthesia",
] as const;

export const SCHEDULE_PROCEDURE_MATERIAL_UNIT_OPTIONS = [
  "pcs",
  "ml",
  "mg",
  "strips",
  "vials",
  "sets",
  "pairs",
  "rolls",
  "sachets",
  "ampoules",
  "units",
  "g",
  "kg",
  "L",
  "cylinders",
] as const;

const scheduleMaterialCategorySchema = z.union([
  z.enum(SCHEDULE_PROCEDURE_MATERIAL_CATEGORY_OPTIONS),
  z.literal(""),
]);

const scheduleMaterialUnitSchema = z.union([
  z.enum(SCHEDULE_PROCEDURE_MATERIAL_UNIT_OPTIONS),
  z.literal(""),
]);

const scheduleMaterialSchema = z
  .object({
    consumableId: z.string().trim().optional().or(z.literal("")),
    name: z.string().trim().max(160, "Material name is too long"),
    category: scheduleMaterialCategorySchema,
    quantity: z.string().trim(),
    unit: scheduleMaterialUnitSchema,
    unitCost: z.string().trim(),
    notes: z.string().trim().max(500, "Notes must be at most 500 characters"),
  })
  .superRefine((value, ctx) => {
    const hasAnyValue =
      value.consumableId ||
      value.name ||
      value.category ||
      value.quantity ||
      value.unit ||
      value.unitCost ||
      value.notes;

    if (!hasAnyValue) {
      return;
    }

    if (!value.name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Material name is required",
      });
    }
    if (!value.consumableId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Select an available item from search results",
      });
    }
    if (!value.category) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message: "Material category is required",
      });
    }
    if (!value.unit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unit"],
        message: "Material unit is required",
      });
    }
    if (!value.quantity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message: "Quantity is required",
      });
    } else if (!Number.isFinite(Number(value.quantity)) || Number(value.quantity) < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message: "Quantity must be a valid non-negative number",
      });
    }
    if (!value.unitCost) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unitCost"],
        message: "Unit cost is required",
      });
    } else if (!Number.isFinite(Number(value.unitCost)) || Number(value.unitCost) < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unitCost"],
        message: "Unit cost must be a valid non-negative number",
      });
    }
  });

export const scheduleProcedureFormSchema = z.object({
  patientId: z.string().trim().min(1, "Patient is required"),
  procedureId: z.string().trim().min(1, "Procedure is required"),
  doctorId: z.string().trim().min(1, "Lead surgeon is required"),
  branchId: z.string().trim().min(1, "Branch is required"),
  roomId: z.string().trim().optional().or(z.literal("")),
  scheduledDate: z.string().trim().min(1, "Date is required"),
  scheduledTime: z.string().trim().min(1, "Start time is required"),
  anesthesiaType: z.union([
    z.enum(SCHEDULE_PROCEDURE_ANESTHESIA_OPTIONS),
    z.literal(""),
  ]),
  anesthesiologist: z
    .string()
    .trim()
    .max(255, "Anesthesiologist must be at most 255 characters"),
  specialInstructions: z
    .string()
    .trim()
    .max(3000, "Special instructions must be at most 3000 characters"),
  consentStatus: z.string().trim().min(1, "Consent status is required"),
  materials: z.array(scheduleMaterialSchema).max(100),
});

export type ScheduleProcedureFormValues = z.infer<
  typeof scheduleProcedureFormSchema
>;

export const emptyScheduleProcedureFormValues: ScheduleProcedureFormValues = {
  patientId: "",
  procedureId: "",
  doctorId: "",
  branchId: "",
  roomId: "",
  scheduledDate: "",
  scheduledTime: "",
  anesthesiaType: "",
  anesthesiologist: "",
  specialInstructions: "",
  consentStatus: "Pending",
  materials: [],
};

export function createEmptyScheduleMaterialItem(): ScheduleProcedureFormValues["materials"][number] {
  return {
    consumableId: "",
    name: "",
    category: "",
    quantity: "",
    unit: "",
    unitCost: "",
    notes: "",
  };
}

export function applyProcedureDefaults(
  procedure: Pick<
    ProcedureCatalogDetail,
    "anesthesiaType" | "materialsRequired"
  >,
): Pick<ScheduleProcedureFormValues, "anesthesiaType" | "materials"> {
  return {
    anesthesiaType:
      procedure.anesthesiaType === "None" ? "" : procedure.anesthesiaType,
    materials: procedure.materialsRequired.map((item) => ({
      consumableId:
        typeof item.consumableId === "string" ? item.consumableId : "",
      name: item.name,
      category: item.category,
      quantity: String(item.quantity),
      unit: item.unit,
      unitCost: String(item.unitCost),
      notes: typeof item.notes === "string" ? item.notes : "",
    })),
  };
}

// ---------------------------------------------------------------------------
// Custom Package builder (Schedule Procedure → "Custom Package" source)
// A doctor assembles a package inline: pick existing catalog procedures and/or
// add brand-new ones (name + price). On save we create catalog rows for the new
// lines, create the package, then book it via the existing package flow.
// ---------------------------------------------------------------------------

const customPackageLineSchema = z
  .object({
    mode: z.enum(["existing", "new"]),
    procedureId: z.string().trim().optional().or(z.literal("")),
    name: z
      .string()
      .trim()
      .max(160, "Procedure name is too long")
      .optional()
      .or(z.literal("")),
    price: z.string().trim().optional().or(z.literal("")),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "existing") {
      if (!value.procedureId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["procedureId"],
          message: "Select a procedure",
        });
      }
      return;
    }

    if (!value.name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Procedure name is required",
      });
    }
    if (!value.price) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["price"],
        message: "Price is required",
      });
    } else if (
      !Number.isFinite(Number(value.price)) ||
      Number(value.price) < 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["price"],
        message: "Enter a valid price",
      });
    }
  });

export const customPackageFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Package name is required")
    .max(160, "Package name is too long"),
  departmentId: z.string().trim().min(1, "Department is required"),
  roomCharges: z.string().trim().optional().or(z.literal("")),
  validity: z.string().trim().optional().or(z.literal("")),
  lines: z.array(customPackageLineSchema).min(1, "Add at least one procedure"),
});

export type CustomPackageFormValues = z.infer<typeof customPackageFormSchema>;

export function createEmptyCustomPackageLine(): {
  mode: "existing" | "new";
  procedureId: string;
  name: string;
  price: string;
} {
  return { mode: "existing", procedureId: "", name: "", price: "" };
}

export const emptyCustomPackageFormValues: CustomPackageFormValues = {
  name: "",
  departmentId: "",
  roomCharges: "0",
  validity: "30",
  lines: [createEmptyCustomPackageLine()],
};

export function synthProcedureCode(index: number): string {
  return `CPK-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}-${index}`.toUpperCase();
}

export function synthPackageCode(): string {
  return `CPKG-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`.toUpperCase();
}

// Minimal DTO-valid payload for a brand-new catalog procedure created from a
// "New" line: only name + price are user-supplied; everything else is defaulted
// (category Minor → visit type "Procedure", 30 min, no anesthesia/consent, no
// equipment/materials/checklists).
export function buildCustomProcedureCatalogPayload(input: {
  name: string;
  price: string;
  departmentId: string;
  code: string;
}): ProcedureCatalogPayload {
  return {
    code: input.code,
    name: input.name.trim(),
    category: "Minor",
    departmentId: input.departmentId,
    estimatedDurationMinutes: 30,
    baseCost: Number(input.price),
    gstPercent: 0,
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: false,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [],
  };
}

export function toScheduleProcedurePayload(
  values: ScheduleProcedureFormValues,
  options: {
    selectedRoom: Pick<ProcedureRoomListItem, "id" | "name"> | null;
    procedureDetail: Pick<ProcedureCatalogDetail, "equipmentRequired"> | null;
  },
): ProcedureScheduledCasePayload {
  return {
    patientId: values.patientId,
    procedureId: values.procedureId,
    doctorId: values.doctorId,
    branchId: values.branchId,
    roomId: values.roomId || undefined,
    roomLabel: values.roomId ? options.selectedRoom?.name : undefined,
    scheduledDate: values.scheduledDate,
    scheduledTime: values.scheduledTime,
    consentStatus: values.consentStatus || undefined,
    anesthesiaType: values.anesthesiaType || undefined,
    anesthesiologist: values.anesthesiologist || undefined,
    specialInstructions: values.specialInstructions || undefined,
    plannedEquipment:
      options.procedureDetail?.equipmentRequired
        .filter((item) => item.label)
        .map((item) => ({
          equipmentId:
            typeof item.equipmentId === "string" ? item.equipmentId : undefined,
          label: item.label,
          quantity: item.quantity,
          notes: typeof item.notes === "string" ? item.notes : undefined,
        })) ?? [],
    plannedConsumables: values.materials
      .filter((item) => item.name)
      .map((item) => ({
        consumableId: item.consumableId || undefined,
        name: item.name,
        category: item.category as ProcedureCatalogPayload["materialsRequired"][number]["category"],
        quantity: Number(item.quantity),
        unit: item.unit as ProcedureCatalogPayload["materialsRequired"][number]["unit"],
        unitCost: Number(item.unitCost),
        notes: item.notes || undefined,
      })),
  };
}
