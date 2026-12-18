// Pure helpers shared by every Blood Bank screen. No React and no `@/` imports,
// so `node --test` can load this file directly (see blood-bank.helpers.test.ts).

export const BLOOD_GROUPS = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export type StatusTone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "orange"
  | "neutral";

export const TONE_STYLES: Record<StatusTone, { color: string; bg: string }> = {
  success: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  warning: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  danger: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  info: { color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
  orange: { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  neutral: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

const TONE_BY_STATUS: Record<string, StatusTone> = {
  // settled / good
  ACTIVE: "success",
  AVAILABLE: "success",
  ELIGIBLE: "success",
  ACCEPTABLE: "success",
  COMPLETED: "success",
  COMPATIBLE: "success",
  RELEASED: "success",
  PROCESSED: "success",
  APPROVED: "success",
  RECEIVED: "success",
  FULFILLED: "success",
  EVALUATED: "success",
  // waiting on someone
  PENDING: "warning",
  PENDING_REVIEW: "warning",
  PENDING_EVALUATION: "warning",
  QUARANTINE: "warning",
  TESTING: "warning",
  COLLECTED: "warning",
  IN_PROGRESS: "warning",
  DRAFT: "warning",
  SUBMITTED: "warning",
  REQUESTED: "warning",
  UNDER_REVIEW: "warning",
  RECORDED: "warning",
  // out with someone / moving
  RESERVED: "info",
  ISSUED: "info",
  TRANSFERRED: "info",
  DISPATCHED: "info",
  IN_TRANSIT: "info",
  TRANSFUSED: "info",
  STARTED: "info",
  RETURNED: "info",
  PARTIALLY_FULFILLED: "info",
  TEMPORARILY_DEFERRED: "orange",
  DISPOSAL_PENDING: "orange",
  NEAR_EXPIRY: "orange",
  // stop
  REACTIVE: "danger",
  REJECTED: "danger",
  INCOMPATIBLE: "danger",
  EXPIRED: "danger",
  PERMANENTLY_DEFERRED: "danger",
  CANCELLED: "danger",
  ABORTED: "danger",
  STOPPED: "danger",
  REACTION: "danger",
  // inert
  INACTIVE: "neutral",
  DISPOSED: "neutral",
};

export function statusTone(status: string | null | undefined): StatusTone {
  return (status && TONE_BY_STATUS[status]) || "neutral";
}

/** `PARTIALLY_FULFILLED` → `Partially Fulfilled`. */
export function humanizeStatus(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  return value
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export interface ListQueryInput {
  page?: number;
  limit?: number;
  search?: string;
  /** `column:ASC|DESC`, already in nestjs-paginate form. */
  sortBy?: string;
  /** Exact-match filters. `undefined`, empty and "all" are left out. */
  filters?: Record<string, string | undefined>;
  /** Range filters on date or number columns. */
  ranges?: Record<string, { from?: string; to?: string } | undefined>;
}

const OMITTED = new Set(["", "all", "ALL"]);

/**
 * Builds the query string the backend's nestjs-paginate endpoints understand:
 * `filter.status=$eq:X`, `filter.createdAt=$btw:a,b`. Filtering, sorting and
 * paging stay on the server; nothing here narrows rows in the browser.
 */
export function buildListQuery(input: ListQueryInput): string {
  const params = new URLSearchParams();
  if (input.page && input.page > 0) params.set("page", String(input.page));
  if (input.limit && input.limit > 0) params.set("limit", String(input.limit));
  const search = input.search?.trim();
  if (search) params.set("search", search);
  if (input.sortBy) params.set("sortBy", input.sortBy);

  for (const [column, value] of Object.entries(input.filters ?? {})) {
    if (value === undefined || OMITTED.has(value)) continue;
    params.append(`filter.${column}`, `$eq:${value}`);
  }

  for (const [column, range] of Object.entries(input.ranges ?? {})) {
    const from = range?.from?.trim();
    const to = range?.to?.trim();
    if (from && to) {
      params.append(`filter.${column}`, `$btw:${from},${to}`);
    } else if (from) {
      params.append(`filter.${column}`, `$gte:${from}`);
    } else if (to) {
      params.append(`filter.${column}`, `$lte:${to}`);
    }
  }
  return params.toString();
}

/**
 * For endpoints whose backend query DTO takes plain keys (`status=AVAILABLE`,
 * `from=2026-01-01`) instead of nestjs-paginate `filter.*`. `filters` are sent
 * as-is (so a range is just the `from` / `to` entries); `ranges` is ignored.
 * Always read the endpoint's query DTO to see which style it accepts.
 */
export function buildPlainListQuery(input: ListQueryInput): string {
  const params = new URLSearchParams();
  if (input.page && input.page > 0) params.set("page", String(input.page));
  if (input.limit && input.limit > 0) params.set("limit", String(input.limit));
  const search = input.search?.trim();
  if (search) params.set("search", search);
  if (input.sortBy) params.set("sortBy", input.sortBy);
  for (const [key, value] of Object.entries(input.filters ?? {})) {
    if (value === undefined || OMITTED.has(value)) continue;
    params.set(key, value);
  }
  return params.toString();
}

/** Appends a built query to an endpoint, leaving a bare endpoint alone when empty. */
export function withQuery(endpoint: string, query: string): string {
  return query ? `${endpoint}?${query}` : endpoint;
}

export function toSortBy(
  sorting: Array<{ id: string; desc: boolean }>,
  fallback: string,
): string {
  const first = sorting[0];
  return first ? `${first.id}:${first.desc ? "DESC" : "ASC"}` : fallback;
}

/**
 * Routes a server error message onto the form field it names, otherwise onto the
 * form root. The API sends a message string, not per-field details, so this is a
 * best-effort match on the field name; the root error is always shown.
 */
export function mapServerErrorToField<TField extends string>(
  error: unknown,
  fields: readonly TField[],
  fallback = "Request failed",
): { field: TField | "root"; message: string } {
  const message = error instanceof Error && error.message ? error.message : fallback;
  const lowered = message.toLowerCase();
  const field = fields.find((candidate) =>
    lowered.includes(candidate.toLowerCase()),
  );
  return { field: field ?? "root", message };
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVolume(valueMl: number | null | undefined): string {
  return typeof valueMl === "number" && Number.isFinite(valueMl)
    ? `${valueMl} mL`
    : "—";
}

/**
 * Whole hours until `iso`, negative once passed. `now` is a parameter so the
 * result is reproducible.
 */
export function hoursUntil(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.floor((target - now.getTime()) / 3_600_000);
}

/** "3d 4h left", "5h left", "Expired 2d ago". */
export function describeTimeLeft(iso: string | null | undefined, now: Date): string {
  const hours = hoursUntil(iso, now);
  if (hours === null) return "—";
  const abs = Math.abs(hours);
  const days = Math.floor(abs / 24);
  const rest = abs % 24;
  const span = days > 0 ? `${days}d${rest ? ` ${rest}h` : ""}` : `${abs}h`;
  return hours >= 0 ? `${span} left` : `Expired ${span} ago`;
}

export function isBloodGroup(value: unknown): value is BloodGroup {
  return (BLOOD_GROUPS as readonly unknown[]).includes(value);
}

/** Today as `YYYY-MM-DD` in the browser's local calendar. */
export function todayLocalDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
