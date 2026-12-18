import { z } from "zod";

export const supplierFormSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required").max(255),
  contactPerson: z
    .string()
    .trim()
    .min(1, "Contact person is required")
    .max(255),
  phone: z.string().trim().min(1, "Phone number is required").max(40),
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Enter a valid email address")
    .max(255),
  address: z.string().trim().max(2000).optional().or(z.literal("")),
  gstin: z.string().trim().max(30).optional().or(z.literal("")),
  drugLicense: z.string().trim().max(120).optional().or(z.literal("")),
  /**
   * When the licence lapses.
   *
   * Optional, and blank is a real answer: a clinic that has not been given the
   * date must be able to record the number without inventing one, because a
   * guessed expiry makes an unchecked supplier look checked.
   */
  drugLicenseValidUpto: z
    .string()
    .trim()
    .optional()
    .or(z.literal("")),
  paymentTerms: z.string().trim().max(120),
  status: z.enum(["Active", "Inactive"]),
});

export type SupplierFormValues = z.infer<typeof supplierFormSchema>;

export const emptySupplierFormValues: SupplierFormValues = {
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  gstin: "",
  drugLicense: "",
  drugLicenseValidUpto: "",
  paymentTerms: "Net 30",
  status: "Active",
};

