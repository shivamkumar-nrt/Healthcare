// Pure request-workflow logic (no React, no `@/` value imports) so `node --test` can load it.
import { hoursUntil, type StatusTone } from "./blood-bank.helpers";

export const REQUEST_PERMISSIONS = {
  read: "tenant:blood_bank.request:read",
  create: "tenant:blood_bank.request:create",
  update: "tenant:blood_bank.request:update",
  approve: "tenant:blood_bank.request:approve",
} as const;

export const REQUEST_STATUS_OPTIONS = [
  "DRAFT",
  "SUBMITTED",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "CANCELLED",
  "COMPLETED",
] as const;

export const ENCOUNTER_TYPES = ["OPD", "IPD", "EMERGENCY"] as const;

/** Statuses the backend accepts for cross-matching and reserving (`assertRequestAllocatable`). */
export const ALLOCATABLE_REQUEST_STATUSES: readonly string[] = [
  "APPROVED",
  "PARTIALLY_FULFILLED",
];

const OPEN_REQUEST_STATUSES: readonly string[] = [
  "DRAFT",
  "SUBMITTED",
  "PENDING",
  "APPROVED",
  "PARTIALLY_FULFILLED",
];

export type RequestRowAction =
  | "view"
  | "edit"
  | "submit"
  | "acknowledge"
  | "approve"
  | "reject"
  | "cancel"
  | "complete";

type RequestPermissionKey = "update" | "approve";

// Status → actions and the permission each needs. Mirrors REQUEST_TRANSITIONS
// and the controller's @RequirePermission; the backend re-validates both.
const REQUEST_ACTION_MATRIX: Record<
  string,
  Array<{ action: RequestRowAction; needs: RequestPermissionKey }>
> = {
  DRAFT: [
    { action: "edit", needs: "update" },
    { action: "submit", needs: "update" },
    { action: "cancel", needs: "update" },
  ],
  SUBMITTED: [
    { action: "acknowledge", needs: "approve" },
    { action: "approve", needs: "approve" },
    { action: "reject", needs: "approve" },
    { action: "cancel", needs: "update" },
  ],
  PENDING: [
    { action: "approve", needs: "approve" },
    { action: "reject", needs: "approve" },
    { action: "cancel", needs: "update" },
  ],
  APPROVED: [{ action: "cancel", needs: "update" }],
  PARTIALLY_FULFILLED: [
    { action: "complete", needs: "update" },
    { action: "cancel", needs: "update" },
  ],
  FULFILLED: [{ action: "complete", needs: "update" }],
};

export function getRequestActions(
  status: string,
  can: (slug: string) => boolean,
  /** True when the signed-in user raised the request: the server refuses self-approval. */
  isRequester = false,
): RequestRowAction[] {
  const actions: RequestRowAction[] = ["view"];
  for (const entry of REQUEST_ACTION_MATRIX[status] ?? []) {
    if (isRequester && entry.action === "approve") continue;
    if (can(REQUEST_PERMISSIONS[entry.needs])) actions.push(entry.action);
  }
  return actions;
}

export function isAllocatableRequest(status: string): boolean {
  return ALLOCATABLE_REQUEST_STATUSES.includes(status);
}

export interface RequestProgress {
  requested: number;
  issued: number;
  reserved: number;
  /** Units still to be reserved or issued; never negative. */
  remaining: number;
  issuedPercent: number;
  reservedPercent: number;
  /** "1/2" style label for the fulfilled column. */
  fulfilledLabel: string;
}

function clampPercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
}

/**
 * Reserved units are held for the request but not yet issued; together with the
 * issued units the bar never exceeds 100%, even if the data briefly says so.
 */
export function requestProgress(input: {
  quantity: number;
  fulfilledQuantity: number;
  activeReservations: number;
}): RequestProgress {
  const requested = Math.max(0, input.quantity);
  const issued = Math.max(0, input.fulfilledQuantity);
  const reserved = Math.max(0, input.activeReservations);
  const issuedPercent = clampPercent(issued, requested);
  const reservedPercent = Math.min(
    100 - issuedPercent,
    clampPercent(reserved, requested),
  );
  return {
    requested,
    issued,
    reserved,
    remaining: Math.max(0, requested - issued - reserved),
    issuedPercent,
    reservedPercent,
    fulfilledLabel: `${issued}/${requested}`,
  };
}

const NEAR_REQUIRED_HOURS = 4;

/** Red once an open request is past its required time, orange inside the last few hours. */
export function requiredAtTone(
  requiredAt: string | null | undefined,
  status: string,
  now: Date,
): StatusTone {
  if (!OPEN_REQUEST_STATUSES.includes(status)) return "neutral";
  const hours = hoursUntil(requiredAt, now);
  if (hours === null) return "neutral";
  if (hours < 0) return "danger";
  if (hours <= NEAR_REQUIRED_HOURS) return "orange";
  return "neutral";
}

/**
 * Turns two local calendar dates (YYYY-MM-DD) into the inclusive ISO date-time
 * bounds the request list filters take; an empty date stays empty.
 */
export function dayRangeToIso(
  from: string,
  to: string,
): { from: string; to: string } {
  const start = from ? new Date(`${from}T00:00:00`) : null;
  const end = to ? new Date(`${to}T23:59:59.999`) : null;
  return {
    from: start && !Number.isNaN(start.getTime()) ? start.toISOString() : "",
    to: end && !Number.isNaN(end.getTime()) ? end.toISOString() : "",
  };
}
