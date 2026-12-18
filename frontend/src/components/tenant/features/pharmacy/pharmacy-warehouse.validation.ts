import { z } from "zod";

export const pharmacyWarehouseSchema = z.object({
  name: z.string().trim().min(2, "Warehouse name is required").max(255),
  code: z.string().trim().max(40).optional().or(z.literal("")),
  description: z.string().trim().optional().or(z.literal("")),
  /** The owning branch; empty is a central godown. */
  branchId: z.string().optional().or(z.literal("")),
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
});

export type PharmacyWarehouseFormValues = z.infer<
  typeof pharmacyWarehouseSchema
>;

export const emptyPharmacyWarehouseValues: PharmacyWarehouseFormValues = {
  name: "",
  code: "",
  description: "",
  branchId: "",
  contactPerson: "",
  phone: "",
  email: "",
  managerName: "",
  managerEmail: "",
  managerPhone: "",
  isActive: true,
  isDefault: false,
};

export const mapWarehouseServerError = (
  message: string,
  setError: (
    name: keyof PharmacyWarehouseFormValues,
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
  if (lowered.includes("branch")) {
    setError("branchId", { type: "server", message });
    return true;
  }
  return false;
};
