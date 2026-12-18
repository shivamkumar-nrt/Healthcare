import { z } from "zod";

export const STORAGE_LEVELS = ["AREA", "UNIT", "SHELF"] as const;
export type StorageLevel = (typeof STORAGE_LEVELS)[number];

/** Blood bank management is the "Blood banks" tab of Blood Bank Settings. */
export const BANKS_TAB_PATH = "/blood-bank/settings?tab=banks";

/** `bankPath("add")`, `bankPath(id)` or `bankPath(id, "edit")`. */
export function bankPath(target: string, suffix?: "edit"): string {
  return `/blood-bank/settings/banks/${target}${suffix ? `/${suffix}` : ""}`;
}

const optionalText = (label: string, max: number) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`);

/** The bank code is minted by the server; the form never asks for one. */
export const bankFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(160, "Name must be at most 160 characters"),
  branchId: z.string(),
  licenseNumber: optionalText("Licence number", 120),
  address: optionalText("Address", 1000),
  city: optionalText("City", 100),
  state: optionalText("State", 100),
  country: optionalText("Country", 100),
  contactNumber: optionalText("Contact number", 30),
  email: z
    .string()
    .trim()
    .max(160, "Email must be at most 160 characters")
    .refine(
      (value) => value === "" || z.email().safeParse(value).success,
      "Enter a valid email address",
    ),
  operatingHours: optionalText("Operating hours", 255),
  responsibleOfficer: optionalText("Responsible officer", 160),
});

export type BankFormValues = z.infer<typeof bankFormSchema>;

export const emptyBankFormValues: BankFormValues = {
  name: "",
  branchId: "",
  licenseNumber: "",
  address: "",
  city: "",
  state: "",
  country: "",
  contactNumber: "",
  email: "",
  operatingHours: "",
  responsibleOfficer: "",
};

export interface BankPayload {
  name: string;
  branchId: string | null;
  licenseNumber: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  contactNumber: string | null;
  email: string | null;
  operatingHours: string | null;
  responsibleOfficer: string | null;
}

const blankToNull = (value: string) =>
  value.trim() === "" ? null : value.trim();

/** Blank optional fields are sent as null so an edit can clear them. */
export function toBankPayload(values: BankFormValues): BankPayload {
  return {
    name: values.name.trim(),
    branchId: blankToNull(values.branchId),
    licenseNumber: blankToNull(values.licenseNumber),
    address: blankToNull(values.address),
    city: blankToNull(values.city),
    state: blankToNull(values.state),
    country: blankToNull(values.country),
    contactNumber: blankToNull(values.contactNumber),
    email: blankToNull(values.email),
    operatingHours: blankToNull(values.operatingHours),
    responsibleOfficer: blankToNull(values.responsibleOfficer),
  };
}

export function bankToFormValues(bank: BankPayload): BankFormValues {
  return {
    name: bank.name,
    branchId: bank.branchId ?? "",
    licenseNumber: bank.licenseNumber ?? "",
    address: bank.address ?? "",
    city: bank.city ?? "",
    state: bank.state ?? "",
    country: bank.country ?? "",
    contactNumber: bank.contactNumber ?? "",
    email: bank.email ?? "",
    operatingHours: bank.operatingHours ?? "",
    responsibleOfficer: bank.responsibleOfficer ?? "",
  };
}

/** An AREA has no parent, a UNIT sits under an AREA and a SHELF under a UNIT. */
export function requiredParentLevel(level: StorageLevel): StorageLevel | null {
  if (level === "UNIT") return "AREA";
  if (level === "SHELF") return "UNIT";
  return null;
}

export const storageFormSchema = z
  .object({
    level: z.enum(STORAGE_LEVELS),
    parentId: z.string(),
    name: z
      .string()
      .trim()
      .min(1, "Name is required")
      .max(160, "Name must be at most 160 characters"),
  })
  .superRefine((value, ctx) => {
    const parentLevel = requiredParentLevel(value.level);
    if (parentLevel && !value.parentId) {
      ctx.addIssue({
        code: "custom",
        path: ["parentId"],
        message: `Choose the ${parentLevel.toLowerCase()} this ${value.level.toLowerCase()} belongs to`,
      });
    }
    if (!parentLevel && value.parentId) {
      ctx.addIssue({
        code: "custom",
        path: ["parentId"],
        message: "An area cannot have a parent",
      });
    }
  });

export type StorageFormValues = z.infer<typeof storageFormSchema>;

export interface StorageTreeInput {
  id: string;
  parentId: string | null;
  level: StorageLevel;
  code: string;
  name: string;
  status: string;
}

export type StorageTreeNode<T extends StorageTreeInput = StorageTreeInput> =
  T & { children: StorageTreeNode<T>[] };

/** Area -> Unit -> Shelf; rows whose parent is missing from the set surface at the root. */
export function buildStorageTree<T extends StorageTreeInput>(
  rows: T[],
): StorageTreeNode<T>[] {
  const nodes = new Map<string, StorageTreeNode<T>>();
  for (const row of rows) nodes.set(row.id, { ...row, children: [] });
  const roots: StorageTreeNode<T>[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sortDeep = (list: StorageTreeNode<T>[]) => {
    list.sort((a, b) => a.code.localeCompare(b.code));
    list.forEach((node) => sortDeep(node.children));
  };
  sortDeep(roots);
  return roots;
}
