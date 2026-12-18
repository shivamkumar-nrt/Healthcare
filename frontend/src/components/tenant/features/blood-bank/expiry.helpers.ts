// Pure expiry logic (no React, no `@/` value imports) so `node --test` can load it.
import type { StatusTone } from "./blood-bank.helpers";

export const EXPIRY_TABS = ["near", "expired", "events", "queue"] as const;
export type ExpiryTab = (typeof EXPIRY_TABS)[number];

export const EXPIRY_TAB_LABELS: Record<ExpiryTab, string> = {
  near: "Near expiry",
  expired: "Expired",
  events: "Events",
  queue: "Disposal queue",
};

export function parseExpiryTab(value: string | null | undefined): ExpiryTab {
  return (EXPIRY_TABS as readonly string[]).includes(value ?? "")
    ? (value as ExpiryTab)
    : "near";
}

export const EXPIRY_PERMISSIONS = {
  read: "tenant:blood_bank.expiry:read",
  update: "tenant:blood_bank.expiry:update",
  disposalCreate: "tenant:blood_bank.disposal:create",
  settingsRead: "tenant:blood_bank.settings:read",
  facilityRead: "tenant:blood_bank.facility:read",
} as const;

export const EXPIRY_EVENT_TYPES = ["NEAR_EXPIRY", "EXPIRED"] as const;

export interface ThresholdMeta {
  configured: boolean;
  message?: string;
}

/**
 * The near-expiry endpoint answers with an empty page and
 * `meta.thresholdConfigured: false` when the tenant has no near-expiry window.
 * Anything else (including a missing flag, as on the other tabs) counts as configured.
 */
export function readThresholdMeta(meta: unknown): ThresholdMeta {
  if (!meta || typeof meta !== "object") return { configured: true };
  const raw = meta as { thresholdConfigured?: unknown; message?: unknown };
  if (raw.thresholdConfigured === false) {
    return {
      configured: false,
      message: typeof raw.message === "string" ? raw.message : undefined,
    };
  }
  return { configured: true };
}

/** True when the tab must show the "set a threshold" note instead of an empty table. */
export function shouldShowThresholdNote(
  tab: ExpiryTab,
  meta: ThresholdMeta,
): boolean {
  return tab === "near" && !meta.configured;
}

/** Red once past expiry, orange while still inside the window (hoursToExpiry from the API). */
export function expiryToneFromHours(hoursToExpiry: number | null | undefined): StatusTone {
  if (typeof hoursToExpiry !== "number" || Number.isNaN(hoursToExpiry)) return "neutral";
  return hoursToExpiry < 0 ? "danger" : "orange";
}

export interface ExpiryRunResult {
  nearExpiry: number;
  expired: number;
  reservationsReleased: number;
  failed: number;
}

export function summarizeExpiryRun(result: ExpiryRunResult): string {
  const plural = (count: number, word: string) =>
    `${count} ${word}${count === 1 ? "" : "s"}`;
  return [
    `${plural(result.nearExpiry, "near-expiry item")} flagged`,
    `${plural(result.expired, "item")} marked expired`,
    `${plural(result.reservationsReleased, "reservation")} released`,
    `${result.failed} failed`,
  ].join(", ");
}

export const EXPIRY_RUN_EXPLANATION =
  "Detection flags components that are near expiry, marks components past their expiry as Expired and releases reservations on them. It only marks stock: it never disposes anything. Disposal stays a separate, approved step.";
