import { z } from "zod";
import type { ProcedureCatalogPayload } from "@/services/procedure-catalog.service";
import type { SortingState } from "@tanstack/react-table";

export const PROCEDURE_CATEGORY_OPTIONS = [
  "Minor",
  "Major",
  "Day Care",
  "Surgical",
  "Diagnostic",
  // The default Aesthetic Consultation's category (02-11-2026).
  "Consultation",
] as const;

export const PROCEDURE_ANESTHESIA_OPTIONS = [
  "None",
  "Local",
  "General",
  "Spinal",
  "Sedation",
] as const;

export const PROCEDURE_MATERIAL_CATEGORY_OPTIONS = [
  "Medicine",
  "Consumable",
  "Disposable",
  "Implant",
  "Instrument",
  "Suture",
  "Anesthesia",
] as const;

export const PROCEDURE_MATERIAL_UNIT_OPTIONS = [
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

export const PROCEDURE_SESSION_STATUS_OPTIONS = [
  "Planned",
  "In Progress",
  "Completed",
] as const;

export type ProcedureSessionStatus =
  (typeof PROCEDURE_SESSION_STATUS_OPTIONS)[number];

const materialCategorySchema = z.union([
  z.enum(PROCEDURE_MATERIAL_CATEGORY_OPTIONS),
  z.literal(""),
]);
const materialUnitSchema = z.union([
  z.enum(PROCEDURE_MATERIAL_UNIT_OPTIONS),
  z.literal(""),
]);

const equipmentRowSchema = z
  .object({
    equipmentId: z.string().trim().optional().or(z.literal("")),
    label: z.string().trim().max(160, "Equipment label is too long"),
    quantity: z.string().trim(),
    notes: z.string().trim().max(500, "Notes must be at most 500 characters"),
  })
  .superRefine((value, ctx) => {
    const hasAnyValue =
      value.equipmentId || value.label || value.quantity || value.notes;
    if (!hasAnyValue) {
      return;
    }

    if (!value.label) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["label"],
        message: "Equipment label is required",
      });
    }
    if (!value.equipmentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["label"],
        message: "Select available equipment from search results",
      });
    }
    if (!value.quantity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message: "Quantity is required",
      });
    } else if (
      !Number.isFinite(Number(value.quantity)) ||
      Number(value.quantity) < 1
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message: "Quantity must be a valid positive whole number",
      });
    }
  });

const materialRowSchema = z
  .object({
    consumableId: z.string().trim().optional().or(z.literal("")),
    name: z.string().trim().max(160, "Material name is too long"),
    category: materialCategorySchema,
    quantity: z.string().trim(),
    unit: materialUnitSchema,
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
    } else if (
      !Number.isFinite(Number(value.quantity)) ||
      Number(value.quantity) < 0
    ) {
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
    } else if (
      !Number.isFinite(Number(value.unitCost)) ||
      Number(value.unitCost) < 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unitCost"],
        message: "Unit cost must be a valid non-negative number",
      });
    }
  });

const sessionRowSchema = z
  .object({
    id: z.string().trim().optional().or(z.literal("")),
    name: z.string().trim().max(160, "Session name is too long"),
    description: z
      .string()
      .trim()
      .max(1000, "Description must be at most 1000 characters"),
    estimatedDurationMinutes: z.string().trim(),
    recommendedGapDays: z.string().trim(),
    status: z.enum(PROCEDURE_SESSION_STATUS_OPTIONS),
  })
  .superRefine((value, ctx) => {
    // A row counts as "in use" only when it carries content the user typed; an
    // otherwise-empty (abandoned) added row is dropped on submit rather than
    // being forced to have a name, so it never blocks the save.
    const hasContent =
      value.name ||
      value.description ||
      value.estimatedDurationMinutes ||
      value.recommendedGapDays;

    if (!hasContent) {
      return;
    }

    if (!value.name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Session name is required",
      });
    }

    if (value.estimatedDurationMinutes) {
      const duration = Number(value.estimatedDurationMinutes);
      if (
        !Number.isFinite(duration) ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["estimatedDurationMinutes"],
          message: "Duration must be a whole number of minutes between 1 and 1440",
        });
      }
    }

    if (value.recommendedGapDays) {
      const gap = Number(value.recommendedGapDays);
      if (
        !Number.isFinite(gap) ||
        !Number.isInteger(gap) ||
        gap < 0 ||
        gap > 365
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["recommendedGapDays"],
          message: "Gap must be a whole number of days between 0 and 365",
        });
      }
    }
  });

export const procedureCatalogFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Procedure code is required")
      .max(40, "Procedure code must be at most 40 characters"),
    name: z
      .string()
      .trim()
      .min(2, "Procedure name is required")
      .max(160, "Procedure name must be at most 160 characters"),
    category: z.enum(PROCEDURE_CATEGORY_OPTIONS, {
      message: "Procedure category is required",
    }),
    departmentId: z.string().trim().uuid("Department is required"),
    description: z
      .string()
      .trim()
      .max(3000, "Description must be at most 3000 characters"),
    estimatedDurationMinutes: z.string().trim().min(1, "Duration is required"),
    baseCost: z.string().trim().min(1, "Base cost is required"),
    gstPercent: z.string().trim().optional().or(z.literal("")),
    /** From GST & Taxes (04-11-2026); "" until one is picked. */
    taxRateId: z.string().optional(),
    anesthesiaRequired: z.boolean(),
    anesthesiaType: z.enum(PROCEDURE_ANESTHESIA_OPTIONS),
    consentRequired: z.boolean(),
    isActive: z.boolean(),
    equipmentRequired: z.array(equipmentRowSchema).max(100),
    materialsRequired: z.array(materialRowSchema).max(200),
    preOpChecklist: z.array(z.string().trim().max(255)).max(100),
    postOpInstructions: z.array(z.string().trim().max(255)).max(100),
    sessions: z.array(sessionRowSchema).max(50),
  })
  .superRefine((value, ctx) => {
    const duration = Number(value.estimatedDurationMinutes);
    if (
      !Number.isFinite(duration) ||
      duration < 1 ||
      !Number.isInteger(duration)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["estimatedDurationMinutes"],
        message: "Duration must be a valid positive whole number",
      });
    }

    const baseCost = Number(value.baseCost);
    if (!Number.isFinite(baseCost) || baseCost < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["baseCost"],
        message: "Base cost must be a valid non-negative number",
      });
    }

    const gstPercent = Number(value.gstPercent || 0);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gstPercent"],
        message: "GST must be a valid percentage between 0 and 100",
      });
    }

    if (!value.anesthesiaRequired && value.anesthesiaType !== "None") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["anesthesiaType"],
        message: "Anesthesia type must be None when anesthesia is not required",
      });
    }
  });

export type ProcedureCatalogFormValues = z.infer<
  typeof procedureCatalogFormSchema
>;

// Re-exported rather than redeclared, so the optionality of the service
// catalogue settings block stays defined in exactly one place.
export type { ProcedureCatalogPayload };

export type ProcedureCatalogFilters = {
  search?: string;
  category?: "all" | (typeof PROCEDURE_CATEGORY_OPTIONS)[number];
  departmentId?: string;
  status?: "all" | "Active" | "Inactive";
  anesthesiaType?: "all" | (typeof PROCEDURE_ANESTHESIA_OPTIONS)[number];
  /**
   * Narrows the list to what this branch offers. Booking passes the branch
   * being booked into; the catalogue screens pass nothing and get everything.
   * A procedure with no branches set is offered at every branch.
   */
  branchId?: string | null;
};

export type ProcedureCatalogPagination = {
  page?: number;
  pageSize?: number;
};

export type ProcedureCatalogSort = {
  field:
    | "name"
    | "code"
    | "category"
    | "department.name"
    | "estimatedDurationMinutes"
    | "baseCost"
    | "anesthesiaType"
    | "isActive"
    | "createdAt";
  direction: "ASC" | "DESC";
};

export const emptyProcedureCatalogFormValues: ProcedureCatalogFormValues = {
  code: "",
  name: "",
  category: "Minor",
  departmentId: "",
  description: "",
  estimatedDurationMinutes: "",
  baseCost: "",
  gstPercent: "0",
  taxRateId: "",
  anesthesiaRequired: false,
  anesthesiaType: "None",
  consentRequired: true,
  isActive: true,
  equipmentRequired: [
    {
      equipmentId: "",
      label: "",
      quantity: "1",
      notes: "",
    },
  ],
  materialsRequired: [
    {
      consumableId: "",
      name: "",
      category: "",
      quantity: "",
      unit: "",
      unitCost: "",
      notes: "",
    },
  ],
  preOpChecklist: [""],
  postOpInstructions: [""],
  sessions: [],
};

export function createEmptySessionRow(): ProcedureCatalogFormValues["sessions"][number] {
  return {
    id: "",
    name: "",
    description: "",
    estimatedDurationMinutes: "",
    recommendedGapDays: "",
    status: "Planned",
  };
}

export function createEmptyEquipmentRow(): ProcedureCatalogFormValues["equipmentRequired"][number] {
  return {
    equipmentId: "",
    label: "",
    quantity: "1",
    notes: "",
  };
}

export function createEmptyMaterialRow(): ProcedureCatalogFormValues["materialsRequired"][number] {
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

export function buildProcedureCatalogListQuery(
  filters: ProcedureCatalogFilters = {},
  pagination: ProcedureCatalogPagination = {},
  sort?: ProcedureCatalogSort,
) {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.category && filters.category !== "all") {
    query.set("filter.category", `$eq:${filters.category}`);
  }
  if (filters.departmentId?.trim()) {
    query.set("filter.departmentId", `$eq:${filters.departmentId.trim()}`);
  }
  if (filters.anesthesiaType && filters.anesthesiaType !== "all") {
    query.set("filter.anesthesiaType", `$eq:${filters.anesthesiaType}`);
  }
  if (filters.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }
  // Not a `filter.` param: branch availability is an array-membership test the
  // paginator cannot express, so the API takes it as a plain query param.
  if (filters.branchId) {
    query.set("branchId", filters.branchId);
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
  );

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function buildProcedureMaterialSuggestionsQuery(input: {
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.limit) {
    query.set("limit", String(input.limit));
  }
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function buildProcedureEquipmentSuggestionsQuery(input: {
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.limit) {
    query.set("limit", String(input.limit));
  }
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function mapProcedureCatalogSortingToApi(
  sorting: SortingState,
): ProcedureCatalogSort {
  const activeSort = sorting[0];
  if (!activeSort) {
    return { field: "name", direction: "ASC" };
  }

  const fieldMap: Record<string, ProcedureCatalogSort["field"]> = {
    name: "name",
    code: "code",
    category: "category",
    department: "department.name",
    estimatedDurationMinutes: "estimatedDurationMinutes",
    baseCost: "baseCost",
    anesthesiaType: "anesthesiaType",
    isActive: "isActive",
    createdAt: "createdAt",
  };

  return {
    field: fieldMap[activeSort.id] ?? "name",
    direction: activeSort.desc ? "DESC" : "ASC",
  };
}

export function toProcedureCatalogPayload(
  values: ProcedureCatalogFormValues,
): ProcedureCatalogPayload {
  return {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    category: values.category,
    departmentId: values.departmentId,
    description: values.description.trim() || undefined,
    estimatedDurationMinutes: Number(values.estimatedDurationMinutes),
    baseCost: Number(values.baseCost),
    gstPercent: Number(values.gstPercent || 0),
    // None picked: the server links the tax matching the rate.
    taxRateId: values.taxRateId || null,
    anesthesiaRequired: values.anesthesiaRequired,
    anesthesiaType: values.anesthesiaRequired ? values.anesthesiaType : "None",
    consentRequired: values.consentRequired,
    isActive: values.isActive,
    equipmentRequired: values.equipmentRequired
      .map((item) => ({
        equipmentId: item.equipmentId?.trim() || undefined,
        label: item.label.trim(),
        quantity: Number(item.quantity),
        notes: item.notes.trim() || undefined,
      }))
      .filter(
        (item) => item.label,
      ) as ProcedureCatalogPayload["equipmentRequired"],
    materialsRequired: values.materialsRequired
      .map((item) => ({
        consumableId: item.consumableId?.trim() || undefined,
        name: item.name.trim(),
        category: item.category,
        quantity: Number(item.quantity),
        unit: item.unit,
        unitCost: Number(item.unitCost),
        notes: item.notes.trim() || undefined,
      }))
      .filter(
        (item) => item.name,
      ) as ProcedureCatalogPayload["materialsRequired"],
    preOpChecklist: values.preOpChecklist
      .map((item) => item.trim())
      .filter(Boolean),
    postOpInstructions: values.postOpInstructions
      .map((item) => item.trim())
      .filter(Boolean),
    sessions: toProcedureSessionsPayload(values.sessions),
  };
}

export function toProcedureSessionsPayload(
  sessions: ProcedureCatalogFormValues["sessions"] | undefined,
): NonNullable<ProcedureCatalogPayload["sessions"]> {
  return (sessions ?? [])
    .map((item) => ({
      id: item.id?.trim() || undefined,
      name: item.name.trim(),
      description: item.description.trim() || undefined,
      estimatedDurationMinutes: item.estimatedDurationMinutes.trim()
        ? Number(item.estimatedDurationMinutes)
        : undefined,
      recommendedGapDays: item.recommendedGapDays.trim()
        ? Number(item.recommendedGapDays)
        : undefined,
      status: item.status,
    }))
    .filter((item) => item.name) as NonNullable<
    ProcedureCatalogPayload["sessions"]
  >;
}

export function toProcedureCatalogFormValues(input: {
  code: string;
  name: string;
  category: ProcedureCatalogFormValues["category"];
  /** Null on a default row such as Aesthetic Consultation. */
  departmentId: string | null;
  description?: unknown;
  estimatedDurationMinutes: number;
  baseCost: number;
  gstPercent?: number;
  taxRateId?: string | null;
  anesthesiaRequired: boolean;
  anesthesiaType: ProcedureCatalogFormValues["anesthesiaType"];
  consentRequired: boolean;
  isActive: boolean;
  equipmentRequired: Array<{
    equipmentId?: unknown;
    label: string;
    quantity: number;
    notes?: unknown;
  }>;
  materialsRequired: Array<{
    consumableId?: unknown;
    name: string;
    category: (typeof PROCEDURE_MATERIAL_CATEGORY_OPTIONS)[number];
    quantity: number;
    unit: (typeof PROCEDURE_MATERIAL_UNIT_OPTIONS)[number];
    unitCost: number;
    notes?: unknown;
  }>;
  preOpChecklist: string[];
  postOpInstructions: string[];
  sessions?: Array<{
    id?: unknown;
    name: string;
    description?: unknown;
    estimatedDurationMinutes?: number | null;
    recommendedGapDays?: number | null;
    status: ProcedureSessionStatus;
  }>;
}): ProcedureCatalogFormValues {
  const toText = (value: unknown) => (typeof value === "string" ? value : "");
  const toNumberText = (value: number | null | undefined) =>
    value === null || value === undefined ? "" : String(value);

  return {
    code: input.code,
    name: input.name,
    category: input.category,
    departmentId: input.departmentId ?? "",
    description: toText(input.description),
    estimatedDurationMinutes: String(input.estimatedDurationMinutes),
    baseCost: String(input.baseCost),
    gstPercent: String(input.gstPercent ?? 0),
    taxRateId: input.taxRateId ?? "",
    anesthesiaRequired: input.anesthesiaRequired,
    anesthesiaType: input.anesthesiaType,
    consentRequired: input.consentRequired,
    isActive: input.isActive,
    equipmentRequired:
      input.equipmentRequired.length > 0
        ? input.equipmentRequired.map((item) => ({
            equipmentId: toText(item.equipmentId),
            label: item.label,
            quantity: String(item.quantity),
            notes: toText(item.notes),
          }))
        : [createEmptyEquipmentRow()],
    materialsRequired:
      input.materialsRequired.length > 0
        ? input.materialsRequired.map((item) => ({
            consumableId: toText(item.consumableId),
            name: item.name,
            category: item.category,
            quantity: String(item.quantity),
            unit: item.unit,
            unitCost: String(item.unitCost),
            notes: toText(item.notes),
          }))
        : [createEmptyMaterialRow()],
    preOpChecklist:
      input.preOpChecklist.length > 0 ? [...input.preOpChecklist] : [""],
    postOpInstructions:
      input.postOpInstructions.length > 0
        ? [...input.postOpInstructions]
        : [""],
    sessions: (input.sessions ?? []).map((item) => ({
      id: toText(item.id),
      name: item.name,
      description: toText(item.description),
      estimatedDurationMinutes: toNumberText(item.estimatedDurationMinutes),
      recommendedGapDays: toNumberText(item.recommendedGapDays),
      status: item.status,
    })),
  };
}

export function mapProcedureCatalogServerError(
  message: string,
  setError: (
    field: keyof ProcedureCatalogFormValues | "root",
    error: { type: string; message: string },
  ) => void,
) {
  const lowered = message.toLowerCase();

  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("department")) {
    setError("departmentId", { type: "server", message });
    return true;
  }
  if (lowered.includes("duration")) {
    setError("estimatedDurationMinutes", { type: "server", message });
    return true;
  }
  if (lowered.includes("cost") || lowered.includes("price")) {
    setError("baseCost", { type: "server", message });
    return true;
  }
  if (lowered.includes("gst") || lowered.includes("tax")) {
    setError("gstPercent", { type: "server", message });
    return true;
  }

  setError("root", { type: "server", message });
  return false;
}

export function calculateProcedureGstAmount(input: {
  baseCost: string | number | undefined;
  gstPercent: string | number | undefined;
}) {
  const baseCost = Number(input.baseCost || 0);
  const gstPercent = Number(input.gstPercent || 0);
  if (!Number.isFinite(baseCost) || !Number.isFinite(gstPercent)) {
    return 0;
  }
  return Number(((baseCost * gstPercent) / 100).toFixed(2));
}

export function calculateProcedureTotalCost(input: {
  baseCost: string | number | undefined;
  gstPercent: string | number | undefined;
}) {
  const baseCost = Number(input.baseCost || 0);
  return Number((baseCost + calculateProcedureGstAmount(input)).toFixed(2));
}

export type SessionProgressSummary = {
  total: number;
  completed: number;
  planned: number;
  inProgressIndex: number;
  nextPlannedIndex: number;
  percentComplete: number;
};

export function computeSessionProgress(
  sessions: Array<{ status: string }>,
): SessionProgressSummary {
  const total = sessions.length;
  const completed = sessions.filter(
    (session) => session.status === "Completed",
  ).length;
  const planned = sessions.filter(
    (session) => session.status === "Planned",
  ).length;

  return {
    total,
    completed,
    planned,
    inProgressIndex: sessions.findIndex(
      (session) => session.status === "In Progress",
    ),
    nextPlannedIndex: sessions.findIndex(
      (session) => session.status === "Planned",
    ),
    percentComplete: total > 0 ? Math.round((completed / total) * 100) : 0,
  };
}
