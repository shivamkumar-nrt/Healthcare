// Pure disposal logic (no React, no `@/` value imports) so `node --test` can load it.
import type { StatusTone } from "./blood-bank.helpers";

export const DISPOSAL_STATUSES = [
  "PENDING",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "DISPOSED",
  "CANCELLED",
] as const;
export type DisposalStatus = (typeof DISPOSAL_STATUSES)[number];

export const DISPOSAL_PERMISSIONS = {
  read: "tenant:blood_bank.disposal:read",
  create: "tenant:blood_bank.disposal:create",
  review: "tenant:blood_bank.disposal:review",
  approve: "tenant:blood_bank.disposal:approve",
  execute: "tenant:blood_bank.disposal:execute",
  inventoryRead: "tenant:blood_bank.inventory:read",
  componentRead: "tenant:blood_bank.component:read",
  facilityRead: "tenant:blood_bank.facility:read",
  settingsRead: "tenant:blood_bank.settings:read",
} as const;

export type DisposalAction =
  | "view"
  | "review"
  | "approve"
  | "reject"
  | "execute"
  | "cancel";

const CANCEL_PERMISSIONS = [DISPOSAL_PERMISSIONS.create, DISPOSAL_PERMISSIONS.approve];

/**
 * PENDING -> UNDER_REVIEW -> APPROVED -> DISPOSED; reject and cancel are allowed
 * before disposal, but an APPROVED disposal can only be executed or cancelled.
 * DISPOSED, REJECTED and CANCELLED are read-only. Who may cancel (requester or
 * approver) and who may approve (not the requester) is decided by the server.
 */
export function getDisposalActions(
  status: string,
  can: (slug: string) => boolean,
): DisposalAction[] {
  const actions: DisposalAction[] = ["view"];
  const canCancel = CANCEL_PERMISSIONS.some((slug) => can(slug));
  const canApprove = can(DISPOSAL_PERMISSIONS.approve);
  switch (status) {
    case "PENDING":
      if (can(DISPOSAL_PERMISSIONS.review)) actions.push("review");
      if (canApprove) actions.push("approve", "reject");
      if (canCancel) actions.push("cancel");
      break;
    case "UNDER_REVIEW":
      if (canApprove) actions.push("approve", "reject");
      if (canCancel) actions.push("cancel");
      break;
    case "APPROVED":
      if (can(DISPOSAL_PERMISSIONS.execute)) actions.push("execute");
      if (canCancel) actions.push("cancel");
      break;
    default:
      break;
  }
  return actions;
}

export function isDisposalClosed(status: string): boolean {
  return status === "DISPOSED" || status === "REJECTED" || status === "CANCELLED";
}

export interface DisposalTimelineApiEntry {
  source: "EVENT" | "DISPOSAL";
  type: string;
  at: string;
  fromStatus: string | null;
  toStatus: string | null;
}

export interface DisposalTimelineItem {
  id: string;
  title: string;
  subtitle?: string;
  at: string;
  tone: StatusTone;
  /** True for entries that belong to the disposal itself rather than the unit's wider history. */
  disposalStep: boolean;
}

const MILESTONE_TITLES: Record<string, { title: string; tone: StatusTone }> = {
  REQUESTED: { title: "Disposal requested", tone: "warning" },
  REVIEWED: { title: "Reviewed", tone: "info" },
  APPROVED: { title: "Approved", tone: "success" },
  DISPOSED: { title: "Disposed", tone: "neutral" },
};

/** Unit events that the disposal's own milestone already represents. */
const EVENT_TO_MILESTONE: Record<string, string> = {
  DISPOSAL_REQUESTED: "REQUESTED",
  DISPOSAL_REVIEWED: "REVIEWED",
  DISPOSAL_APPROVED: "APPROVED",
  DISPOSED: "DISPOSED",
};

function humanize(value: string): string {
  const text = value.toLowerCase().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Merges the API's milestone entries and unit events into one list, oldest first.
 * A unit event that duplicates a milestone is dropped (the milestone wins). Events
 * unrelated to the disposal are kept but flagged `disposalStep: false` so the page
 * can hide the unit's wider history by default. `decisionReason` is attached to the
 * rejection entry.
 */
export function buildDisposalTimeline(
  entries: readonly DisposalTimelineApiEntry[],
  decisionReason?: string | null,
): DisposalTimelineItem[] {
  const milestones = new Set(
    entries.filter((entry) => entry.source === "DISPOSAL").map((entry) => entry.type),
  );
  const items: DisposalTimelineItem[] = [];
  entries.forEach((entry, index) => {
    const id = `${entry.source}-${entry.type}-${entry.at}-${index}`;
    if (entry.source === "DISPOSAL") {
      const known = MILESTONE_TITLES[entry.type];
      items.push({
        id,
        title: known?.title ?? humanize(entry.type),
        at: entry.at,
        tone: known?.tone ?? "neutral",
        disposalStep: true,
      });
      return;
    }
    const duplicateOf = EVENT_TO_MILESTONE[entry.type];
    if (duplicateOf && milestones.has(duplicateOf)) return;
    if (entry.type === "DISPOSAL_REJECTED") {
      items.push({
        id,
        title: "Disposal rejected",
        subtitle: decisionReason ?? undefined,
        at: entry.at,
        tone: "danger",
        disposalStep: true,
      });
      return;
    }
    const known = duplicateOf ? MILESTONE_TITLES[duplicateOf] : undefined;
    const transition =
      entry.fromStatus || entry.toStatus
        ? `${entry.fromStatus ? humanize(entry.fromStatus) : "—"} to ${entry.toStatus ? humanize(entry.toStatus) : "—"}`
        : undefined;
    items.push({
      id,
      title: known?.title ?? humanize(entry.type),
      subtitle: transition,
      at: entry.at,
      tone: known?.tone ?? "neutral",
      disposalStep: Boolean(duplicateOf),
    });
  });
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

/** Items shown by default (the disposal steps) or with the unit history included. */
export function selectTimelineItems(
  items: readonly DisposalTimelineItem[],
  includeUnitHistory: boolean,
): DisposalTimelineItem[] {
  return includeUnitHistory ? [...items] : items.filter((item) => item.disposalStep);
}
