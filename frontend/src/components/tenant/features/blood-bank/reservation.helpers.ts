// Pure reservation logic (no React, no `@/` value imports) so `node --test` can load it.
import { hoursUntil, type StatusTone } from "./blood-bank.helpers";
import { isAllocatableRequest } from "./request.helpers";

export const RESERVATION_PERMISSIONS = {
  read: "tenant:blood_bank.reservation:read",
  create: "tenant:blood_bank.reservation:create",
  update: "tenant:blood_bank.reservation:update",
} as const;

export const RESERVATION_STATUS_OPTIONS = [
  "ACTIVE",
  "RELEASED",
  "CONSUMED",
  "EXPIRED",
] as const;

export type ReservationRowAction = "release";

/** Only an ACTIVE reservation can be released. */
export function getReservationActions(
  status: string,
  can: (slug: string) => boolean,
): ReservationRowAction[] {
  return status === "ACTIVE" && can(RESERVATION_PERMISSIONS.update)
    ? ["release"]
    : [];
}

const SOON_HOURS = 4;

/** Time-left tone of an ACTIVE reservation: red once lapsed, orange in the last hours. */
export function reservationExpiryTone(
  expiresAt: string | null | undefined,
  status: string,
  now: Date,
): StatusTone {
  if (status !== "ACTIVE") return "neutral";
  const hours = hoursUntil(expiresAt, now);
  if (hours === null) return "neutral";
  if (hours < 0) return "danger";
  if (hours <= SOON_HOURS) return "orange";
  return "neutral";
}

export interface ReserveRuleInput {
  crossMatch: { id: string; status: string; componentId: string };
  request: {
    status: string;
    quantity: number;
    fulfilledQuantity: number;
  };
  /** All reservations of the request (any status). */
  reservations: Array<{
    status: string;
    componentId: string;
    crossMatchId: string | null;
  }>;
  canCreate: boolean;
}

export interface ReserveRuleResult {
  enabled: boolean;
  /** Why it is disabled, for a tooltip; null when enabled. */
  reason: string | null;
}

/**
 * The "Reserve" button rule: permission held, a COMPATIBLE cross-match, a request
 * that is still allocatable, the component not already actively reserved, and
 * units still outstanding (active + issued < requested). The backend enforces all
 * of it again and its 409 text is shown on a lost race.
 */
export function canReserve(input: ReserveRuleInput): ReserveRuleResult {
  if (!input.canCreate) {
    return { enabled: false, reason: "You do not have permission to reserve" };
  }
  if (input.crossMatch.status !== "COMPATIBLE") {
    return { enabled: false, reason: "Only a compatible cross-match can be reserved" };
  }
  if (!isAllocatableRequest(input.request.status)) {
    return { enabled: false, reason: "The request must be approved to reserve units" };
  }
  const active = input.reservations.filter((row) => row.status === "ACTIVE");
  if (active.some((row) => row.componentId === input.crossMatch.componentId)) {
    return { enabled: false, reason: "This unit is already reserved" };
  }
  if (active.length + input.request.fulfilledQuantity >= input.request.quantity) {
    return {
      enabled: false,
      reason: "All requested units are already reserved or issued",
    };
  }
  return { enabled: true, reason: null };
}
