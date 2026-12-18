import { z } from "zod";
import type {
  BranchItem,
  BranchPayload,
} from "@/services/branches.service";

export type AddressType =
  | "clinic"
  | "branch"
  | "warehouse"
  | "billing"
  | "other";

export type Address = {
  id: string;
  label: string;
  code: string;
  type: AddressType;
  street: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  phone: string;
  email: string;
  operatingHours: string;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** The server's own timestamps, kept for anything that shows a time of day. */
  createdAtIso: string;
  updatedAtIso: string;
  manager: string;
  managerEmail: string;
  managerPhone: string;
  totalUsers: number;
  totalPatients: number;
  totalAppointmentsThisMonth: number;
  revenue: string;
  description: string;
};

export type AddressActivity = {
  id: string;
  action: string;
  user: string;
  description: string;
  timestamp: string;
  type: "user" | "system" | "patient" | "appointment";
};

/** Days offered by the operating-hours picker, in the order they are shown. */
export const OPERATING_DAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

export type OperatingHoursParts = {
  /** First and last open day ("" when the hours carry no days). */
  fromDay: string;
  toDay: string;
  /** "HH:mm", 24-hour, as a time input gives it ("" when not picked). */
  opensAt: string;
  closesAt: string;
};

const DAY_PATTERN = OPERATING_DAYS.join("|");
const DAYS_PREFIX = `(?:(${DAY_PATTERN})(?:\\s*-\\s*(${DAY_PATTERN}))?\\s*:\\s*)?`;
const OPERATING_HOURS_12H = new RegExp(
  `^${DAYS_PREFIX}(\\d{1,2}):(\\d{2})\\s*(AM|PM)\\s*-\\s*(\\d{1,2}):(\\d{2})\\s*(AM|PM)$`,
  "i",
);
const OPERATING_HOURS_24H = new RegExp(
  `^${DAYS_PREFIX}(\\d{1,2}):(\\d{2})\\s*-\\s*(\\d{1,2}):(\\d{2})$`,
  "i",
);

function canonicalDay(day: string | undefined): string {
  if (!day) return "";
  return (
    OPERATING_DAYS.find((item) => item.toLowerCase() === day.toLowerCase()) ??
    ""
  );
}

function to24h(hours: string, minutes: string, meridiem?: string): string {
  let hour = Number(hours);
  if (meridiem) {
    const isPm = meridiem.toUpperCase() === "PM";
    if (hour === 12) hour = isPm ? 12 : 0;
    else if (isPm) hour += 12;
  }
  return `${String(hour).padStart(2, "0")}:${minutes}`;
}

function to12h(value: string): string {
  const [hours, minutes] = value.split(":").map(Number);
  const meridiem = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, "0")} ${meridiem}`;
}

/**
 * Reads the stored operating-hours text back into the picker's parts.
 *
 * The column is free text. What the picker writes ("Mon-Sat: 9:00 AM -
 * 8:00 PM") and the import template's "09:00-18:00" both read back; anything
 * else typed by hand before the picker existed returns null and is kept as is.
 */
export function parseOperatingHours(
  text: string | null | undefined,
): OperatingHoursParts | null {
  const value = (text ?? "").trim();
  if (!value) {
    return { fromDay: "", toDay: "", opensAt: "", closesAt: "" };
  }
  const twelve = OPERATING_HOURS_12H.exec(value);
  if (twelve) {
    const fromDay = canonicalDay(twelve[1]);
    return {
      fromDay,
      toDay: canonicalDay(twelve[2]) || fromDay,
      opensAt: to24h(twelve[3], twelve[4], twelve[5]),
      closesAt: to24h(twelve[6], twelve[7], twelve[8]),
    };
  }
  const twentyFour = OPERATING_HOURS_24H.exec(value);
  if (twentyFour) {
    const fromDay = canonicalDay(twentyFour[1]);
    return {
      fromDay,
      toDay: canonicalDay(twentyFour[2]) || fromDay,
      opensAt: to24h(twentyFour[3], twentyFour[4]),
      closesAt: to24h(twentyFour[5], twentyFour[6]),
    };
  }
  return null;
}

/** The text saved for the picked hours, e.g. "Mon-Sat: 9:00 AM - 8:00 PM". */
export function formatOperatingHours(parts: OperatingHoursParts): string {
  if (!parts.opensAt || !parts.closesAt) return "";
  const days = parts.fromDay
    ? parts.toDay && parts.toDay !== parts.fromDay
      ? `${parts.fromDay}-${parts.toDay}`
      : parts.fromDay
    : "";
  const hours = `${to12h(parts.opensAt)} - ${to12h(parts.closesAt)}`;
  return days ? `${days}: ${hours}` : hours;
}

/** India's PIN code: six digits, never starting with 0. */
const INDIA_PIN_CODE = /^[1-9]\d{5}$/;
/**
 * Any other country on the form: 3-10 letters, digits, spaces or hyphens with
 * at least one digit (the server applies the same rule).
 */
const POSTAL_CODE = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9 -]{2,9}$/;

const addressFormObjectSchema = z.object({
  label: z.string().trim().min(2, "Location label is required").max(120),
  code: z.string().trim().max(40).optional().or(z.literal("")),
  street: z.string().trim().min(2, "Street address is required").max(255),
  city: z.string().trim().min(2, "City is required").max(120),
  state: z.string().trim().min(2, "State is required").max(120),
  zip: z.string().trim().min(2, "ZIP / Postal code is required").max(40),
  country: z.string().trim().min(2, "Country is required").max(120),
  phone: z.string().trim().min(1, "Phone number is required").max(40),
  email: z
    .string()
    .trim()
    .min(1, "Email address is required")
    .email("Enter a valid email address")
    .max(255),
  /**
   * Text saved before the picker existed that it cannot read. Kept as is
   * unless hours are picked (or it is cleared).
   */
  operatingHours: z.string().trim().max(120).optional().or(z.literal("")),
  hoursFromDay: z.string(),
  hoursToDay: z.string(),
  hoursOpensAt: z.string(),
  hoursClosesAt: z.string(),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  manager: z.string().trim().max(120).optional().or(z.literal("")),
  managerEmail: z
    .string()
    .trim()
    .email("Enter a valid manager email address")
    .max(255)
    .optional()
    .or(z.literal("")),
  managerPhone: z.string().trim().max(40).optional().or(z.literal("")),
  isPrimary: z.boolean(),
  isActive: z.boolean(),
});

export const addressFormSchema = addressFormObjectSchema.superRefine(
  (values, ctx) => {
    const zip = values.zip.trim();
    if (zip.length >= 2) {
      const isIndia = values.country.trim().toLowerCase() === "india";
      if (isIndia ? !INDIA_PIN_CODE.test(zip) : !POSTAL_CODE.test(zip)) {
        ctx.addIssue({
          code: "custom",
          path: ["zip"],
          message: isIndia
            ? "Enter a valid 6-digit PIN code"
            : "Enter a valid ZIP / postal code",
        });
      }
    }

    if (values.hoursOpensAt && !values.hoursClosesAt) {
      ctx.addIssue({
        code: "custom",
        path: ["hoursClosesAt"],
        message: "Pick the closing time",
      });
    } else if (!values.hoursOpensAt && values.hoursClosesAt) {
      ctx.addIssue({
        code: "custom",
        path: ["hoursOpensAt"],
        message: "Pick the opening time",
      });
    } else if (
      values.hoursOpensAt &&
      values.hoursClosesAt &&
      values.hoursClosesAt <= values.hoursOpensAt
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["hoursClosesAt"],
        message: "Closing time must be after opening time",
      });
    }
  },
);

export type AddressFormValues = z.infer<typeof addressFormObjectSchema>;

export const emptyAddressFormValues: AddressFormValues = {
  label: "",
  code: "",
  street: "",
  city: "",
  state: "",
  zip: "",
  country: "India",
  phone: "",
  email: "",
  operatingHours: "",
  hoursFromDay: "Mon",
  hoursToDay: "Sat",
  hoursOpensAt: "",
  hoursClosesAt: "",
  description: "",
  manager: "",
  managerEmail: "",
  managerPhone: "",
  isPrimary: false,
  isActive: true,
};

function textValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateTime(date: string | Date): string {
  return new Date(date).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * "City, State" for list rows, dropping whichever part is empty so a branch
 * saved without them no longer shows a lone ",". Falls back to "—".
 */
export function formatCityState(
  city: string | null | undefined,
  state: string | null | undefined,
): string {
  return (
    [city, state]
      .map((part) => (part ?? "").trim())
      .filter(Boolean)
      .join(", ") || "—"
  );
}

export function mapBranchToAddress(branch: BranchItem): Address {
  return {
    id: branch.id,
    label: branch.name,
    code: textValue(branch.code),
    type: branch.type as AddressType,
    street: textValue(branch.street),
    city: textValue(branch.city),
    state: textValue(branch.state),
    zip: textValue(branch.zip),
    country: textValue(branch.country),
    phone: textValue(branch.phone),
    email: textValue(branch.email),
    operatingHours: textValue(branch.operatingHours),
    isPrimary: branch.isPrimary,
    isActive: branch.isActive,
    createdAt: formatDate(branch.createdAt),
    updatedAt: formatDate(branch.updatedAt),
    createdAtIso: textValue(branch.createdAt),
    updatedAtIso: textValue(branch.updatedAt),
    manager: textValue(branch.managerName),
    managerEmail: textValue(branch.managerEmail),
    managerPhone: textValue(branch.managerPhone),
    totalUsers: branch.staffCount,
    totalPatients: branch.patientCount ?? 0,
    totalAppointmentsThisMonth: 0,
    revenue: "—",
    description: textValue(branch.description),
  };
}

export function mapAddressToFormValues(address: Address): AddressFormValues {
  const hours = parseOperatingHours(address.operatingHours);
  return {
    label: address.label,
    code: address.code,
    street: address.street,
    city: address.city,
    state: address.state,
    zip: address.zip,
    country: address.country || "India",
    phone: address.phone,
    email: address.email,
    // Readable hours go into the picker; anything else is kept as typed.
    operatingHours: hours ? "" : address.operatingHours,
    hoursFromDay: hours ? hours.fromDay : "Mon",
    hoursToDay: hours ? hours.toDay : "Sat",
    hoursOpensAt: hours?.opensAt ?? "",
    hoursClosesAt: hours?.closesAt ?? "",
    description: address.description,
    manager: address.manager,
    managerEmail: address.managerEmail,
    managerPhone: address.managerPhone,
    isPrimary: address.isPrimary,
    isActive: address.isActive,
  };
}

export function buildBranchPayload(
  values: AddressFormValues,
): BranchPayload {
  return {
    name: values.label.trim(),
    code: values.code?.trim() || undefined,
    type: "clinic",
    street: values.street.trim(),
    city: values.city.trim(),
    state: values.state.trim(),
    zip: values.zip.trim(),
    country: values.country.trim(),
    // Both are required by the form and by the API.
    phone: values.phone.trim(),
    email: values.email.trim(),
    operatingHours:
      formatOperatingHours({
        fromDay: values.hoursFromDay,
        toDay: values.hoursToDay,
        opensAt: values.hoursOpensAt,
        closesAt: values.hoursClosesAt,
      }) ||
      values.operatingHours?.trim() ||
      undefined,
    description: values.description?.trim() || undefined,
    managerName: values.manager?.trim() || undefined,
    managerEmail: values.managerEmail?.trim() || undefined,
    managerPhone: values.managerPhone?.trim() || undefined,
    isPrimary: values.isPrimary,
    isActive: values.isActive,
  };
}

/**
 * The manager's email and phone for the Quick View's Branch Manager line,
 * leaving out whichever the branch itself already shows (QA A225): a manager
 * reached on the branch's own email or number printed it a second time.
 */
export function managerContactLine(
  address: Pick<Address, "email" | "phone" | "managerEmail" | "managerPhone">,
): string {
  const sameEmail =
    address.managerEmail.trim().toLowerCase() ===
    address.email.trim().toLowerCase();
  const digits = (value: string) => value.replace(/\D/g, "");
  const samePhone =
    digits(address.managerPhone) !== "" &&
    digits(address.managerPhone) === digits(address.phone);
  return [
    sameEmail ? "" : address.managerEmail.trim(),
    samePhone ? "" : address.managerPhone.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function buildAddressActivities(address: Address): AddressActivity[] {
  return [
    {
      id: `${address.id}-created`,
      action: "Location Created",
      user: "System",
      description: `${address.label} was added to this tenant.`,
      // The ISO timestamp: `createdAt` is already a date with no time, which
      // read back as midnight and showed every event at 12:00 AM.
      timestamp: formatDateTime(address.createdAtIso || address.createdAt),
      type: "system",
    },
    {
      id: `${address.id}-updated`,
      action: address.isActive ? "Location Active" : "Location Inactive",
      user: "System",
      description: address.isPrimary
        ? "This location is currently set as the primary branch."
        : "This location is currently available for staff assignment.",
      timestamp: formatDateTime(address.updatedAtIso || address.updatedAt),
      type: "system",
    },
  ];
}

export function mapApiValidationError(
  message: string,
  setError: (name: keyof AddressFormValues, error: { type: string; message: string }) => void,
): boolean {
  const lowered = message.toLowerCase();
  if (lowered.includes("managerphone") || lowered.includes("manager phone")) {
    setError("managerPhone", { type: "server", message });
    return true;
  }
  if (lowered.includes("zip") || lowered.includes("postal")) {
    setError("zip", { type: "server", message });
    return true;
  }
  if (lowered.includes("phone")) {
    setError("phone", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("label", { type: "server", message });
    return true;
  }
  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  if (lowered.includes("email")) {
    setError("email", { type: "server", message });
    return true;
  }
  if (lowered.includes("primary")) {
    setError("isPrimary", { type: "server", message });
    return true;
  }
  return false;
}
