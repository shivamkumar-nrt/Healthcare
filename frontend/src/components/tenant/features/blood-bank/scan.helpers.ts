// Pure helpers for the QR scan screens. Kept free of React so they are testable.
import { humanizeStatus, type StatusTone } from "./blood-bank.helpers";

/** Mirrors the server's token shape: 24 random bytes in base64url. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const SCAN_PATH_PATTERN = /\/blood-bank\/scan\/([^/?#\s]+)/;

/**
 * Accepts what a handheld scanner or a paste produces: the bare token or a
 * full/relative `/blood-bank/scan/<token>` URL (trailing slash, query and hash
 * tolerated). Anything else is null, so garbage never reaches the API.
 */
export function extractScanToken(
  input: string | null | undefined,
): string | null {
  const value = input?.trim();
  if (!value) return null;
  if (TOKEN_PATTERN.test(value)) return value;
  const match = SCAN_PATH_PATTERN.exec(value);
  if (!match) return null;
  let candidate = match[1];
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return null;
  }
  return TOKEN_PATTERN.test(candidate) ? candidate : null;
}

export interface RecentScan {
  kind: "UNIT" | "COMPONENT";
  unitNumber: string;
  componentNumber: string | null;
  unitId: string;
  componentId: string | null;
  scannedAt: string;
}

export const MAX_RECENT_SCANS = 10;
export const RECENT_SCANS_STORAGE_KEY = "bb-recent-scans";

function recentKey(
  scan: Pick<RecentScan, "kind" | "unitNumber" | "componentNumber">,
) {
  return `${scan.kind}:${scan.componentNumber ?? scan.unitNumber}`;
}

/** Newest first; a re-scan moves the existing entry to the top. */
export function addRecentScan(
  list: RecentScan[],
  scan: RecentScan,
  max = MAX_RECENT_SCANS,
): RecentScan[] {
  const key = recentKey(scan);
  return [scan, ...list.filter((entry) => recentKey(entry) !== key)].slice(
    0,
    max,
  );
}

export function parseRecentScans(raw: string | null | undefined): RecentScan[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentScan => {
        if (!item || typeof item !== "object") return false;
        const value = item as Record<string, unknown>;
        return (
          (value.kind === "UNIT" || value.kind === "COMPONENT") &&
          typeof value.unitNumber === "string" &&
          typeof value.unitId === "string" &&
          typeof value.scannedAt === "string"
        );
      })
      .map((item) => ({
        kind: item.kind,
        unitNumber: item.unitNumber,
        componentNumber:
          typeof item.componentNumber === "string" ? item.componentNumber : null,
        unitId: item.unitId,
        componentId:
          typeof item.componentId === "string" ? item.componentId : null,
        scannedAt: item.scannedAt,
      }))
      .slice(0, MAX_RECENT_SCANS);
  } catch {
    return [];
  }
}

export interface ScanActionTarget {
  label: string;
  /** `route` navigates inside the app; `label-pdf` opens the printable label. */
  type: "route" | "label-pdf";
  path?: string;
}

interface ScanTargetContext {
  kind: "UNIT" | "COMPONENT";
  unitId: string;
  componentId: string | null;
}

const ACTION_LABELS: Record<string, string> = {
  VIEW: "View details",
  VIEW_HISTORY: "View history",
  PRINT_LABEL: "Print label",
  RESERVE: "Open inventory item",
  VIEW_RESERVATION: "Open inventory item",
  VIEW_ISSUE: "Open inventory item",
  QUARANTINE: "Open to quarantine",
  RELEASE_QUARANTINE: "Open to release quarantine",
  REQUEST_DISPOSAL: "Open item",
  RECORD_TEST: "Open testing",
  VERIFY_TEST: "Open testing",
  RELEASE_UNIT: "Open testing",
  PROCESS_COMPONENTS: "Process into components",
};

/**
 * Maps a backend `allowedActions` entry to a destination. Scanning executes
 * nothing: every target is a navigation, and the destination screen runs its
 * own confirmation and permission checks.
 */
export function scanActionTarget(
  action: string,
  context: ScanTargetContext,
): ScanActionTarget {
  const label = ACTION_LABELS[action] ?? humanizeStatus(action);
  const itemPath =
    context.kind === "COMPONENT" && context.componentId
      ? `/blood-bank/inventory/${context.componentId}`
      : `/blood-bank/inventory/units/${context.unitId}`;
  switch (action) {
    case "PRINT_LABEL":
      return { label, type: "label-pdf" };
    case "VIEW_HISTORY":
      return {
        label,
        type: "route",
        path: `/blood-bank/inventory/units/${context.unitId}`,
      };
    case "RECORD_TEST":
    case "VERIFY_TEST":
    case "RELEASE_UNIT":
      return { label, type: "route", path: "/blood-bank/testing" };
    case "PROCESS_COMPONENTS":
      return {
        label,
        type: "route",
        path: `/blood-bank/inventory?tab=components&processUnit=${context.unitId}`,
      };
    default:
      return { label, type: "route", path: itemPath };
  }
}

const DANGER_EVENTS = new Set([
  "REJECTED",
  "EXPIRED",
  "REACTION_REPORTED",
  "DISPOSAL_REJECTED",
  "TRANSFUSION_STOPPED",
]);
const WARNING_EVENTS = new Set([
  "QUARANTINED",
  "NEAR_EXPIRY",
  "DISPOSAL_REQUESTED",
  "DISPOSAL_REVIEWED",
  "WASTAGE_RECORDED",
]);
const SUCCESS_EVENTS = new Set([
  "RELEASED",
  "TEST_VERIFIED",
  "TRANSFUSION_COMPLETED",
  "DISPOSAL_APPROVED",
  "RETURN_EVALUATED",
  "TRANSFER_RECEIVED",
]);

export function timelineEventTone(eventType: string): StatusTone {
  if (DANGER_EVENTS.has(eventType)) return "danger";
  if (eventType === "DISPOSED") return "neutral";
  if (WARNING_EVENTS.has(eventType)) return "warning";
  if (SUCCESS_EVENTS.has(eventType)) return "success";
  return "info";
}

/**
 * The server answers unknown and foreign tokens identically with a 404 whose
 * message is not meant to be parsed as an error; `clientApi` only surfaces the
 * message, so the screen recognises those two phrasings and stays neutral.
 */
export function isScanNotFoundMessage(message: string | null | undefined): boolean {
  return /not recogni[sz]ed|not found/i.test(message ?? "");
}
