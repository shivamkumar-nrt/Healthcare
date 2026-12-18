// Pure Blood Bank reports logic (no React, no `@/` value imports) so `node --test` can load it.
import { BLOOD_GROUPS, isBloodGroup } from "./blood-bank.helpers";

export const REPORT_GROUP_ORDER = [
  "donor",
  "donation-interval",
  "collection",
  "screening-testing",
  "component",
  "inventory",
  "request",
  "cross-match",
  "issue",
  "return",
  "transfusion",
  "transfer",
  "expiry",
  "disposal",
  "wastage",
  "audit",
] as const;

const GROUP_TITLES: Record<string, string> = {
  donor: "Donors",
  "donation-interval": "Donation intervals",
  collection: "Collections",
  "screening-testing": "Screening and testing",
  component: "Components",
  inventory: "Inventory",
  request: "Requests",
  "cross-match": "Cross-match",
  issue: "Issues",
  return: "Returns",
  transfusion: "Transfusions and reactions",
  transfer: "Transfers",
  expiry: "Expiry",
  disposal: "Disposal",
  wastage: "Wastage",
  audit: "Audit",
};

export function groupTitle(group: string): string {
  return GROUP_TITLES[group] ?? group.replace(/-/g, " ");
}

export interface ReportCatalogItem {
  key: string;
  label: string;
  group: string;
  type: string;
  description: string | null;
  supportedFilters: string[];
  exportable: boolean;
}

export interface ReportGroupSection<T extends ReportCatalogItem> {
  group: string;
  title: string;
  reports: T[];
}

/** Known groups in the documented order, then any group the backend adds later. */
export function groupCatalog<T extends ReportCatalogItem>(
  entries: readonly T[],
): ReportGroupSection<T>[] {
  const byGroup = new Map<string, T[]>();
  for (const entry of entries) {
    const list = byGroup.get(entry.group) ?? [];
    list.push(entry);
    byGroup.set(entry.group, list);
  }
  const known: string[] = [...REPORT_GROUP_ORDER];
  const extras = [...byGroup.keys()].filter((g) => !known.includes(g)).sort();
  return [...known, ...extras]
    .filter((group) => byGroup.has(group))
    .map((group) => ({
      group,
      title: groupTitle(group),
      reports: byGroup.get(group) ?? [],
    }));
}

/** Filters the already-loaded static catalog by report name; never touches data rows. */
export function filterCatalog<T extends ReportCatalogItem>(
  entries: readonly T[],
  term: string,
  group: string,
): T[] {
  const needle = term.trim().toLowerCase();
  return entries.filter((entry) => {
    if (group && entry.group !== group) return false;
    if (!needle) return true;
    return (
      entry.label.toLowerCase().includes(needle) ||
      (entry.description ?? "").toLowerCase().includes(needle)
    );
  });
}

export const RECENT_REPORTS_LIMIT = 8;

/** Most-recent-first list of report keys, de-duplicated and capped. */
export function pushRecentReport(
  current: readonly string[],
  key: string,
  limit = RECENT_REPORTS_LIMIT,
): string[] {
  return [key, ...current.filter((existing) => existing !== key)].slice(0, limit);
}

export function parseRecentReports(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item !== "")
      .slice(0, RECENT_REPORTS_LIMIT);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- filters

export type ReportFilterControl =
  | "dateRange"
  | "bank"
  | "bloodGroup"
  | "component"
  | "status"
  | "reason"
  | "text"
  | "uuid"
  | "days";

export interface ReportFilterField {
  /** Query key the backend accepts; `dateRange` owns both `from` and `to`. */
  key: string;
  label: string;
  control: ReportFilterControl;
  placeholder?: string;
  maxLength?: number;
  /** Master type for `reason` controls; absent means free text is used instead. */
  masterType?: "RETURN_REASON" | "REACTION_CATEGORY" | "TRANSFER_REASON" | "DISPOSAL_REASON" | "WASTAGE_REASON";
}

export interface ReportFilterModel {
  fields: ReportFilterField[];
  /** Catalog filter names with no control (reported so nothing is dropped silently). */
  unmapped: string[];
}

/** Every query key the viewer may send, in the order they are serialised. */
export const REPORT_FILTER_KEYS = [
  "from",
  "to",
  "bloodBankId",
  "bloodGroup",
  "componentCode",
  "status",
  "departmentId",
  "doctorUserId",
  "donorId",
  "patientId",
  "unitNumber",
  "requestNumber",
  "collectionNumber",
  "reasonCode",
  "userId",
  "withinDays",
] as const;
export type ReportFilterKey = (typeof REPORT_FILTER_KEYS)[number];

export type ReportFilterValues = Partial<Record<ReportFilterKey, string>>;

const FIELD_SPECS: Record<string, Omit<ReportFilterField, "key">> = {
  bloodBankId: { label: "Blood bank", control: "bank" },
  bloodGroup: { label: "Blood group", control: "bloodGroup" },
  componentCode: { label: "Component", control: "component" },
  status: {
    label: "Status",
    control: "status",
    placeholder: "e.g. AVAILABLE",
    maxLength: 24,
  },
  departmentId: {
    label: "Department ID",
    control: "uuid",
    placeholder: "Department UUID",
    maxLength: 36,
  },
  doctorUserId: {
    label: "Doctor user ID",
    control: "uuid",
    placeholder: "Doctor user UUID",
    maxLength: 36,
  },
  donorId: {
    label: "Donor ID",
    control: "uuid",
    placeholder: "Donor UUID",
    maxLength: 36,
  },
  patientId: {
    label: "Patient ID",
    control: "uuid",
    placeholder: "Patient UUID",
    maxLength: 36,
  },
  userId: {
    label: "Staff user ID",
    control: "uuid",
    placeholder: "Staff user UUID",
    maxLength: 36,
  },
  unitNumber: { label: "Unit number", control: "text", maxLength: 40 },
  requestNumber: { label: "Request number", control: "text", maxLength: 40 },
  collectionNumber: {
    label: "Collection number",
    control: "text",
    maxLength: 40,
  },
  reasonCode: { label: "Reason", control: "text", maxLength: 60 },
  withinDays: {
    label: "Within days",
    control: "days",
    placeholder: "1 to 90 (default 7)",
  },
};

const REASON_MASTER_BY_GROUP: Record<string, ReportFilterField["masterType"]> = {
  return: "RETURN_REASON",
  transfusion: "REACTION_CATEGORY",
  transfer: "TRANSFER_REASON",
  disposal: "DISPOSAL_REASON",
  wastage: "WASTAGE_REASON",
};

/** Builds the control list from the catalog's `supportedFilters` for one report. */
export function buildFilterModel(
  supportedFilters: readonly string[],
  group: string,
): ReportFilterModel {
  const fields: ReportFilterField[] = [];
  const unmapped: string[] = [];
  const supported = new Set(supportedFilters);

  if (supported.has("from") || supported.has("to")) {
    fields.push({ key: "dateRange", label: "Date range", control: "dateRange" });
  }
  for (const key of supportedFilters) {
    if (key === "from" || key === "to") continue;
    const spec = FIELD_SPECS[key];
    if (!spec) {
      unmapped.push(key);
      continue;
    }
    if (key === "reasonCode") {
      const masterType = REASON_MASTER_BY_GROUP[group];
      fields.push(
        masterType
          ? { key, label: "Reason", control: "reason", masterType }
          : { key, ...spec },
      );
      continue;
    }
    fields.push({ key, ...spec });
  }
  return { fields, unmapped };
}

/** Query keys the model's fields own (a date range owns `from` and `to`). */
export function filterKeysOf(model: ReportFilterModel): ReportFilterKey[] {
  const keys: ReportFilterKey[] = [];
  for (const field of model.fields) {
    if (field.control === "dateRange") keys.push("from", "to");
    else keys.push(field.key as ReportFilterKey);
  }
  return keys;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = /^[A-Z_]+$/;

function isRealDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** Both bounds are `YYYY-MM-DD`, which sorts lexicographically. */
export function validateDateRange(from: string, to: string): string | null {
  const start = from.trim();
  const end = to.trim();
  if (start && !isRealDate(start)) return "From date is not a valid date";
  if (end && !isRealDate(end)) return "To date is not a valid date";
  if (start && end && start > end) return "From date must not be after To date";
  return null;
}

function cleanValue(key: ReportFilterKey, raw: string): string {
  const trimmed = raw.trim();
  return key === "status" ? trimmed.toUpperCase().replace(/\s+/g, "_") : trimmed;
}

/** Trimmed, non-empty values for the allowed keys only, in canonical order. */
export function normalizeFilterValues(
  values: ReportFilterValues,
  allowed: readonly ReportFilterKey[],
): ReportFilterValues {
  const out: ReportFilterValues = {};
  for (const key of REPORT_FILTER_KEYS) {
    if (!allowed.includes(key)) continue;
    const raw = values[key];
    if (raw === undefined) continue;
    const value = cleanValue(key, raw);
    if (value !== "") out[key] = value;
  }
  return out;
}

export type ReportFilterErrors = Partial<Record<ReportFilterKey, string>>;

export function validateFilterValues(
  values: ReportFilterValues,
  model: ReportFilterModel,
): ReportFilterErrors {
  const errors: ReportFilterErrors = {};
  const clean = normalizeFilterValues(values, filterKeysOf(model));

  const rangeError = validateDateRange(clean.from ?? "", clean.to ?? "");
  if (rangeError) {
    const startBad = clean.from !== undefined && !isRealDate(clean.from);
    errors[startBad ? "from" : "to"] = rangeError;
  }

  for (const field of model.fields) {
    const key = field.key as ReportFilterKey;
    const value = clean[key];
    if (value === undefined) continue;
    if (field.control === "uuid" && !UUID.test(value)) {
      errors[key] = `${field.label} must be a valid UUID`;
    } else if (field.control === "bloodGroup" && !isBloodGroup(value)) {
      errors[key] = `Choose one of ${BLOOD_GROUPS.join(", ")}`;
    } else if (field.control === "status" && !STATUS.test(value)) {
      errors[key] = "Status uses capital letters and underscores only";
    } else if (field.control === "days") {
      const days = Number(value);
      if (!/^\d+$/.test(value) || days < 1 || days > 90) {
        errors[key] = "Enter a whole number from 1 to 90";
      }
    } else if (field.maxLength && value.length > field.maxLength) {
      errors[key] = `${field.label} is too long (max ${field.maxLength})`;
    }
  }
  return errors;
}

/** Reads the URL into form values, dropping any key the report does not declare. */
export function parseFilterParams(
  params: URLSearchParams,
  model: ReportFilterModel,
): ReportFilterValues {
  const raw: ReportFilterValues = {};
  for (const key of filterKeysOf(model)) {
    const value = params.get(key);
    if (value !== null) raw[key] = value;
  }
  return normalizeFilterValues(raw, filterKeysOf(model));
}

/** Query string for the applied filters only (also the shareable page URL). */
export function serializeFilterParams(values: ReportFilterValues): string {
  const params = new URLSearchParams();
  for (const key of REPORT_FILTER_KEYS) {
    const value = values[key]?.trim();
    if (value) params.set(key, value);
  }
  return params.toString();
}

export interface ExportQueryOptions {
  search?: string;
  /** `column:ASC|DESC`; omitted when empty so the report's default order applies. */
  sortBy?: string;
}

/**
 * Query string for the CSV export: the applied filters exactly as the table was
 * queried, plus the table's current search and sort so the file matches the screen.
 */
export function buildExportQuery(
  applied: ReportFilterValues,
  options: ExportQueryOptions = {},
): string {
  const params = new URLSearchParams({ format: "csv" });
  for (const key of REPORT_FILTER_KEYS) {
    const value = applied[key]?.trim();
    if (value) params.set(key, value);
  }
  const search = options.search?.trim();
  if (search) params.set("search", search);
  if (options.sortBy) params.set("sortBy", options.sortBy);
  return params.toString();
}

// ---------------------------------------------------------------- errors

export function isNotConfiguredMessage(message: string | null | undefined): boolean {
  return /is not configured/i.test(message ?? "");
}

// --------------------------------------------------------------- columns

export type ReportColumnKind =
  | "text"
  | "number"
  | "date"
  | "datetime"
  | "status"
  | "bloodGroup"
  | "boolean";

export type ReportCellValue = string | number | boolean | null | undefined;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const STATUS_KEY = /(^status$|Status$|^evaluation$|^finalOutcome$)/;

/**
 * The API sends `{ key, label }` only, so the kind comes from the key's name and
 * the first non-empty value. Anything unrecognised is plain text.
 */
export function pickColumnKind(
  key: string,
  sample: readonly ReportCellValue[],
): ReportColumnKind {
  const value = sample.find((item) => item !== null && item !== undefined && item !== "");
  if (/^bloodGroup$/i.test(key)) return "bloodGroup";
  if (STATUS_KEY.test(key) && (value === undefined || typeof value === "string")) {
    return "status";
  }
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (typeof value === "string") {
    if (ISO_DATETIME.test(value)) return "datetime";
    if (ISO_DATE.test(value)) return "date";
  }
  return "text";
}

function formatDateOnly(value: string): string {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Display text for the non-badge kinds. Never returns markup; React escapes it. */
export function formatReportValue(
  kind: ReportColumnKind,
  value: ReportCellValue,
): string {
  if (value === null || value === undefined || value === "") return "—";
  switch (kind) {
    case "boolean":
      return value === true || value === "true" ? "Yes" : "No";
    case "number":
      return typeof value === "number"
        ? value.toLocaleString("en-IN", { maximumFractionDigits: 2 })
        : String(value);
    case "date":
      return typeof value === "string" && ISO_DATE.test(value)
        ? formatDateOnly(value)
        : String(value);
    case "datetime":
      return typeof value === "string" ? formatTimestamp(value) : String(value);
    default:
      return String(value);
  }
}

export function isRightAligned(kind: ReportColumnKind): boolean {
  return kind === "number";
}
