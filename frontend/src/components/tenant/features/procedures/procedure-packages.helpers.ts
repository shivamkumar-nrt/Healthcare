import type { SortingState } from "@tanstack/react-table";
import { z } from "zod";
import type { ApiOperationRequest } from "@/types/openapi.helpers";

export type ProcedurePackageFilters = {
  search?: string;
  departmentId?: string;
  status?: "all" | "Active" | "Inactive";
  /**
   * Which branch's packages, for a caller looking at a branch other than the
   * header's (a calendar or a booking). Omitted follows the header branch.
   */
  branchId?: string;
};

export type ProcedurePackagePagination = {
  page?: number;
  pageSize?: number;
};

export type ProcedurePackageSort = {
  field:
    | "name"
    | "code"
    | "department.name"
    | "packagePrice"
    | "isActive"
    | "createdAt";
  direction: "ASC" | "DESC";
};

/**
 * The branch is required on create, and GST is the package's own rate; both
 * spelled out until the API types are regenerated.
 */
export type ProcedurePackagePayload = Omit<
  ApiOperationRequest<"TenantProcedurePackagesController_createPackage">,
  "branchId" | "gstPercent"
> & { branchId: string; gstPercent?: number };

export const procedurePackageFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Package code is required")
    .max(40, "Package code must be at most 40 characters"),
  name: z
    .string()
    .trim()
    .min(2, "Package name is required")
    .max(160, "Package name must be at most 160 characters"),
  branchId: z.string().trim().uuid("Branch is required"),
  description: z
    .string()
    .trim()
    .max(3000, "Description must be at most 3000 characters")
    .optional()
    .or(z.literal("")),
  selectedProcIds: z
    .array(z.string().trim().uuid())
    .min(1, "At least one procedure is required"),
  roomCharges: z
    .string()
    .trim()
    .min(1, "Room charges are required")
    .refine((value) => Number.isFinite(Number(value)) && Number(value) >= 0, {
      message: "Room charges must be a valid non-negative amount",
    }),
  packagePrice: z
    .string()
    .trim()
    .min(1, "Package price is required")
    .refine((value) => Number.isFinite(Number(value)) && Number(value) >= 0, {
      message: "Package price must be a valid non-negative amount",
    }),
  gstPercent: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (Number.isFinite(Number(value)) &&
          Number(value) >= 0 &&
          Number(value) <= 100),
      { message: "GST must be between 0 and 100%" },
    ),
  validity: z
    .string()
    .trim()
    .min(1, "Validity is required")
    .refine((value) => Number.isInteger(Number(value)) && Number(value) >= 1, {
      message: "Validity must be at least 1 day",
    }),
  medications: z.array(
    z.object({
      name: z.string().trim().max(160),
      qty: z.string().trim().max(80),
    }),
  ),
});

export type ProcedurePackageFormValues = z.infer<
  typeof procedurePackageFormSchema
>;

export const emptyProcedurePackageFormValues: ProcedurePackageFormValues = {
  name: "",
  code: "",
  branchId: "",
  description: "",
  selectedProcIds: [],
  roomCharges: "0",
  packagePrice: "",
  gstPercent: "0",
  validity: "30",
  medications: [{ name: "", qty: "" }],
};

export function buildProcedurePackagesListQuery(
  filters: ProcedurePackageFilters = {},
  pagination: ProcedurePackagePagination = {},
  sort?: ProcedurePackageSort,
) {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.departmentId) {
    query.set("filter.departmentId", `$eq:${filters.departmentId}`);
  }
  if (filters.branchId) {
    query.set("branchId", filters.branchId);
  }
  if (filters.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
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

export function mapProcedurePackagesSortingToApi(
  sorting: SortingState,
): ProcedurePackageSort | undefined {
  const [primary] = sorting;
  if (!primary) {
    return undefined;
  }

  const fieldMap: Record<string, ProcedurePackageSort["field"] | undefined> = {
    name: "name",
    packagePrice: "packagePrice",
    isActive: "isActive",
  };

  const field = fieldMap[primary.id];
  if (!field) {
    return undefined;
  }

  return {
    field,
    direction: primary.desc ? "DESC" : "ASC",
  };
}

export function toProcedurePackagePayload(
  values: ProcedurePackageFormValues,
): ProcedurePackagePayload {
  return {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    branchId: values.branchId,
    description: values.description?.trim() || undefined,
    procedureIds: values.selectedProcIds,
    roomCharges: Number(values.roomCharges || 0),
    packagePrice: Number(values.packagePrice || 0),
    gstPercent: Number(values.gstPercent || 0),
    validityDays: Number(values.validity || 30),
    isActive: true,
  };
}

/**
 * The selected procedures at their own prices, GST included where the
 * catalogue carries it. Display only: the package form shows it struck through
 * next to the final price, and it is never charged.
 */
export function calculateProcedurePackageIndividualTotal(
  procedures: Array<{ baseCost: number; totalCost?: number | null }>,
) {
  return round2(
    procedures.reduce(
      (sum, procedure) =>
        sum + Number(procedure.totalCost ?? procedure.baseCost ?? 0),
      0,
    ),
  );
}

/** The GST rates a package can carry; 0 means no GST. Same set as services. */
export const PROCEDURE_PACKAGE_GST_RATES = [0, 5, 12, 18] as const;

export type ProcedurePackagePricing = {
  individualTotal: number;
  /** Package price + room charges, before GST. */
  packageSubtotal: number;
  gstPercent: number;
  gstAmount: number;
  /** What the patient pays: subtotal + GST. */
  finalPrice: number;
  /** individualTotal - finalPrice, never negative. */
  savings: number;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function nonNegative(value: string | number | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

/**
 * What a package costs: package price + room charges, with GST on that
 * subtotal. The included services are not charged — their own total is shown
 * struck through, with the saving when the package is cheaper.
 *
 * Mirrors `ProcedurePackagesMapper.computePricing` on the backend, which is
 * what the booking invoices: GST is CGST + SGST, half each rounded to paise.
 */
export function calculateProcedurePackagePricing(input: {
  individualTotal: number;
  roomCharges: string | number | null | undefined;
  packagePrice: string | number | null | undefined;
  gstPercent: string | number | null | undefined;
}): ProcedurePackagePricing {
  const individualTotal = round2(nonNegative(input.individualTotal));
  const packageSubtotal = round2(
    nonNegative(input.packagePrice) + nonNegative(input.roomCharges),
  );
  const gstPercent = nonNegative(input.gstPercent);
  const half = gstPercent > 0 ? round2((packageSubtotal * gstPercent) / 100 / 2) : 0;
  const gstAmount = round2(half * 2);
  const finalPrice = round2(packageSubtotal + gstAmount);

  return {
    individualTotal,
    packageSubtotal,
    gstPercent,
    gstAmount,
    finalPrice,
    savings: round2(Math.max(0, individualTotal - finalPrice)),
  };
}

export function mapProcedurePackageServerError(
  message: string,
  setError: (
    field: keyof ProcedurePackageFormValues | "root",
    error: { type: string; message: string },
  ) => void,
) {
  const lowered = message.toLowerCase();

  if (lowered.includes("branch")) {
    setError("branchId", { type: "server", message });
    return true;
  }
  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("procedure")) {
    setError("selectedProcIds", { type: "server", message });
    return true;
  }
  if (lowered.includes("gst")) {
    setError("gstPercent", { type: "server", message });
    return true;
  }
  if (lowered.includes("room")) {
    setError("roomCharges", { type: "server", message });
    return true;
  }
  if (lowered.includes("price") || lowered.includes("amount")) {
    setError("packagePrice", { type: "server", message });
    return true;
  }
  if (lowered.includes("validity")) {
    setError("validity", { type: "server", message });
    return true;
  }

  setError("root", { type: "server", message });
  return false;
}
