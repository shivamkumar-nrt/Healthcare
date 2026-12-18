import { z } from "zod";

export const pharmacyLocationSchema = z.object({
  name: z.string().trim().min(2, "Pharmacy name is required").max(255),
  code: z.string().trim().max(40).optional().or(z.literal("")),
  description: z.string().trim().optional().or(z.literal("")),
  branchId: z.string().uuid("Select a clinic or branch"),
  stockMode: z.enum(["independent", "hub", "fed"]),
  /**
   * Who supplies a `fed` pharmacy, as `warehouse:<id>` or `pharmacy:<id>`.
   * Empty for one that buys for itself.
   */
  supplier: z.string().optional().or(z.literal("")),
  allowDirectPurchase: z.boolean(),
  contactPerson: z.string().trim().max(255).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .email("Enter a valid email")
    .optional()
    .or(z.literal("")),
  managerName: z.string().trim().max(255).optional().or(z.literal("")),
  managerEmail: z
    .string()
    .trim()
    .email("Enter a valid email")
    .optional()
    .or(z.literal("")),
  managerPhone: z.string().trim().max(40).optional().or(z.literal("")),
  isActive: z.boolean(),
  isDefault: z.boolean(),
}).superRefine((values, ctx) => {
  if (values.stockMode === "fed" && !values.supplier) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["supplier"],
      message: "Select the godown or hub pharmacy that supplies it",
    });
  }
});

export type PharmacyLocationFormValues = z.infer<typeof pharmacyLocationSchema>;

export const emptyPharmacyLocationValues: PharmacyLocationFormValues = {
  name: "",
  code: "",
  description: "",
  branchId: "",
  stockMode: "independent",
  supplier: "",
  allowDirectPurchase: false,
  contactPerson: "",
  phone: "",
  email: "",
  managerName: "",
  managerEmail: "",
  managerPhone: "",
  isActive: true,
  isDefault: false,
};

export const mapPharmacyServerError = (
  message: string,
  setError: (
    name: keyof PharmacyLocationFormValues,
    error: { type: string; message: string },
  ) => void,
) => {
  const lowered = message.toLowerCase();
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  if (
    lowered.includes("warehouse") ||
    lowered.includes("godown") ||
    lowered.includes("supplies") ||
    lowered.includes("supplied")
  ) {
    setError("supplier", { type: "server", message });
    return true;
  }
  if (lowered.includes("branch") || lowered.includes("clinic")) {
    setError("branchId", { type: "server", message });
    return true;
  }
  return false;
};

/** Splits the `warehouse:<id>` / `pharmacy:<id>` supplier value for the API. */
export const toStockModePayload = (
  values: Pick<
    PharmacyLocationFormValues,
    "stockMode" | "supplier" | "allowDirectPurchase"
  >,
) => {
  if (values.stockMode !== "fed") {
    return {
      stockMode: values.stockMode,
      warehouseId: null,
      parentPharmacyId: null,
      allowDirectPurchase: false,
    };
  }
  const [type, id] = (values.supplier ?? "").split(":");
  return {
    stockMode: values.stockMode,
    warehouseId: type === "warehouse" ? id : null,
    parentPharmacyId: type === "pharmacy" ? id : null,
    allowDirectPurchase: values.allowDirectPurchase,
  };
};

/** The supplier select's value for a saved pharmacy. */
export const toSupplierValue = (pharmacy: {
  warehouseId: string | null;
  parentPharmacyId: string | null;
}) =>
  pharmacy.warehouseId
    ? `warehouse:${pharmacy.warehouseId}`
    : pharmacy.parentPharmacyId
      ? `pharmacy:${pharmacy.parentPharmacyId}`
      : "";

/** One line saying how a pharmacy gets its stock, for lists and details. */
export const describeStockSource = (pharmacy: {
  stockMode?: "independent" | "hub" | "fed" | null;
  warehouseName?: string | null;
  parentPharmacyName?: string | null;
}) => {
  if (pharmacy.stockMode === "independent") return "Buys its own stock";
  if (pharmacy.stockMode === "hub") return "Hub (supplies others)";
  if (pharmacy.warehouseName) return `Godown: ${pharmacy.warehouseName}`;
  if (pharmacy.parentPharmacyName) return `Hub: ${pharmacy.parentPharmacyName}`;
  return "";
};
