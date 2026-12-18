// Pure inventory logic (no React, no `@/` value imports) so `node --test` can load it.
import { hoursUntil, type StatusTone } from "./blood-bank.helpers";

export type InventoryTab = "components" | "units";

export function parseInventoryTab(value: string | null | undefined): InventoryTab {
  return value === "units" ? "units" : "components";
}

export type InventoryRowAction =
  | "quarantine"
  | "release"
  | "move"
  | "view"
  | "qr"
  | "label";

export const INVENTORY_PERMISSIONS = {
  read: "tenant:blood_bank.inventory:read",
  status: "tenant:blood_bank.inventory:status",
  qrRead: "tenant:blood_bank.qr:read",
  qrCreate: "tenant:blood_bank.qr:create",
  componentCreate: "tenant:blood_bank.component:create",
  componentRead: "tenant:blood_bank.component:read",
  facilityRead: "tenant:blood_bank.facility:read",
  storageRead: "tenant:blood_bank.storage:read",
  settingsRead: "tenant:blood_bank.settings:read",
} as const;

const STATUS_ACTIONS: Record<string, InventoryRowAction[]> = {
  AVAILABLE: ["quarantine", "move"],
  QUARANTINE: ["release", "move"],
  RESERVED: ["move"],
  RETURNED: ["move"],
};

/**
 * Actions worth offering for a row. Only a convenience filter: the backend
 * re-validates both the status transition and the permission.
 */
export function getInventoryRowActions(
  status: string,
  can: (slug: string) => boolean,
): InventoryRowAction[] {
  const actions: InventoryRowAction[] = ["view"];
  if (can(INVENTORY_PERMISSIONS.status)) {
    actions.push(...(STATUS_ACTIONS[status] ?? []));
  }
  if (can(INVENTORY_PERMISSIONS.qrRead)) actions.push("qr");
  if (can(INVENTORY_PERMISSIONS.qrCreate)) actions.push("label");
  return actions;
}

/**
 * Red once expired, orange inside the tenant's configured near-expiry window.
 * The window comes from settings; when it is unknown only "expired" is flagged.
 */
export function expiryTone(
  hoursLeft: number | null,
  nearExpiryHours: number | null,
): StatusTone {
  if (hoursLeft === null) return "neutral";
  if (hoursLeft < 0) return "danger";
  if (nearExpiryHours !== null && nearExpiryHours > 0 && hoursLeft <= nearExpiryHours) {
    return "orange";
  }
  return "neutral";
}

export function expiryToneFor(
  expiresAt: string | null | undefined,
  nearExpiryHours: number | null,
  now: Date,
): StatusTone {
  return expiryTone(hoursUntil(expiresAt, now), nearExpiryHours);
}

/**
 * The stock endpoints take plain query keys (`status=AVAILABLE`), not
 * nestjs-paginate `filter.status=$eq:AVAILABLE`, and reject unknown keys.
 * Lists build criteria with the shared hook (so paging resets on change) and
 * this rewrites `filter.X=$eq:V` into `X=V` just before the request.
 */
export function toPlainFilterQuery(query: string): string {
  const source = new URLSearchParams(query);
  const target = new URLSearchParams();
  source.forEach((value, key) => {
    if (!key.startsWith("filter.")) {
      target.append(key, value);
      return;
    }
    const plainKey = key.slice("filter.".length);
    target.set(plainKey, value.startsWith("$eq:") ? value.slice(4) : value);
  });
  return target.toString();
}

export interface NearExpiryMeta {
  applied: boolean;
  withinHours: number | null;
  reason?: string;
}

export function readNearExpiryMeta(meta: unknown): NearExpiryMeta | null {
  if (!meta || typeof meta !== "object") return null;
  const raw = (meta as { nearExpiry?: unknown }).nearExpiry;
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.applied !== "boolean") return null;
  return {
    applied: value.applied,
    withinHours: typeof value.withinHours === "number" ? value.withinHours : null,
    reason: typeof value.reason === "string" ? value.reason : undefined,
  };
}

export interface SummaryRow {
  bloodGroup: string;
  componentCode: string;
  status: string;
  count: number;
}

export function summarizeByStatus(rows: SummaryRow[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    totals[row.status] = (totals[row.status] ?? 0) + row.count;
  }
  return totals;
}

/** Blood-group x status counts for the matrix; `statuses` keeps column order stable. */
export function buildStatusMatrix(
  rows: SummaryRow[],
  groups: readonly string[],
  statuses: readonly string[],
): Array<{ bloodGroup: string; counts: Record<string, number>; total: number }> {
  return groups.map((bloodGroup) => {
    const counts: Record<string, number> = {};
    for (const status of statuses) counts[status] = 0;
    for (const row of rows) {
      if (row.bloodGroup === bloodGroup) {
        counts[row.status] = (counts[row.status] ?? 0) + row.count;
      }
    }
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    return { bloodGroup, counts, total };
  });
}

export const INVENTORY_STATUSES = [
  "AVAILABLE",
  "QUARANTINE",
  "RESERVED",
  "ISSUED",
  "RETURNED",
  "TRANSFUSED",
  "TRANSFERRED",
  "EXPIRED",
  "DISPOSAL_PENDING",
  "DISPOSED",
  "REJECTED",
] as const;

export const UNIT_LIST_STATUSES = [
  "COLLECTED",
  "TESTING",
  "QUARANTINE",
  "RELEASED",
  "PROCESSED",
  "REJECTED",
  "DISPOSAL_PENDING",
  "DISPOSED",
] as const;
