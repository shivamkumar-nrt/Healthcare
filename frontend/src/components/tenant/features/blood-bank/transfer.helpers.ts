// Pure transfer logic (no React, no `@/` value imports) so `node --test` can load it.

export const TRANSFER_STATUSES = [
  "DRAFT",
  "REQUESTED",
  "APPROVED",
  "DISPATCHED",
  "IN_TRANSIT",
  "RECEIVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const TRANSFER_PERMISSIONS = {
  read: "tenant:blood_bank.transfer:read",
  create: "tenant:blood_bank.transfer:create",
  update: "tenant:blood_bank.transfer:update",
  approve: "tenant:blood_bank.transfer:approve",
  dispatch: "tenant:blood_bank.transfer:dispatch",
  receive: "tenant:blood_bank.transfer:receive",
  inventoryRead: "tenant:blood_bank.inventory:read",
  facilityRead: "tenant:blood_bank.facility:read",
} as const;

export type TransferAction =
  | "view"
  | "edit"
  | "request"
  | "approve"
  | "reject"
  | "dispatch"
  | "in-transit"
  | "receive"
  | "cancel";

/** Mirrors the backend state machine: DRAFT, REQUESTED, APPROVED, DISPATCHED, IN_TRANSIT, RECEIVED. */
const STATUS_ACTIONS: Record<
  string,
  Array<{ action: Exclude<TransferAction, "view">; permission: string }>
> = {
  DRAFT: [
    { action: "edit", permission: TRANSFER_PERMISSIONS.update },
    { action: "request", permission: TRANSFER_PERMISSIONS.create },
    { action: "cancel", permission: TRANSFER_PERMISSIONS.update },
  ],
  REQUESTED: [
    { action: "approve", permission: TRANSFER_PERMISSIONS.approve },
    { action: "reject", permission: TRANSFER_PERMISSIONS.approve },
    { action: "cancel", permission: TRANSFER_PERMISSIONS.update },
  ],
  APPROVED: [
    { action: "dispatch", permission: TRANSFER_PERMISSIONS.dispatch },
    { action: "cancel", permission: TRANSFER_PERMISSIONS.update },
  ],
  DISPATCHED: [
    { action: "in-transit", permission: TRANSFER_PERMISSIONS.dispatch },
    { action: "receive", permission: TRANSFER_PERMISSIONS.receive },
    // The destination can refuse a shipment that is already on its way.
    { action: "reject", permission: TRANSFER_PERMISSIONS.approve },
  ],
  IN_TRANSIT: [
    { action: "receive", permission: TRANSFER_PERMISSIONS.receive },
    { action: "reject", permission: TRANSFER_PERMISSIONS.approve },
  ],
};

/** Actions to offer for a status; only a convenience, the backend re-validates both. */
export function getTransferActions(
  status: string,
  can: (slug: string) => boolean,
): TransferAction[] {
  const actions: TransferAction[] = ["view"];
  for (const entry of STATUS_ACTIONS[status] ?? []) {
    if (can(entry.permission)) actions.push(entry.action);
  }
  return actions;
}

export interface TransferTimelineSource {
  status: string;
  createdAt: string;
  approvedAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  decisionReason: string | null;
}

export interface TransferTimelineItem {
  id: string;
  title: string;
  subtitle?: string;
  at: string;
  tone: "success" | "warning" | "info" | "danger" | "neutral";
}

/**
 * Timeline from the dated fields the API returns. The backend keeps no date for
 * request, in-transit, reject or cancel, so none is invented here.
 */
export function buildTransferTimeline(
  transfer: TransferTimelineSource,
): TransferTimelineItem[] {
  const entries: TransferTimelineItem[] = [
    { id: "created", title: "Transfer created", at: transfer.createdAt, tone: "warning" },
  ];
  if (transfer.approvedAt) {
    entries.push({
      id: "approved",
      title: "Approved",
      subtitle: transfer.decisionReason ?? undefined,
      at: transfer.approvedAt,
      tone: "success",
    });
  }
  if (transfer.dispatchedAt) {
    entries.push({
      id: "dispatched",
      title: "Dispatched",
      subtitle: transfer.status === "IN_TRANSIT" ? "Now in transit" : undefined,
      at: transfer.dispatchedAt,
      tone: "info",
    });
  }
  if (transfer.receivedAt) {
    entries.push({
      id: "received",
      title: "Received",
      at: transfer.receivedAt,
      tone: "success",
    });
  }
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

export const MAX_TRANSFER_ITEMS = 100;

/** Adds components to the picked list, skipping ids already there and capping at the server limit. */
export function addPickedComponents<T extends { id: string }>(
  current: readonly T[],
  additions: readonly T[],
  max = MAX_TRANSFER_ITEMS,
): T[] {
  const seen = new Set(current.map((item) => item.id));
  const next = [...current];
  for (const item of additions) {
    if (seen.has(item.id) || next.length >= max) continue;
    seen.add(item.id);
    next.push(item);
  }
  return next;
}

export function removePickedComponent<T extends { id: string }>(
  current: readonly T[],
  id: string,
): T[] {
  return current.filter((item) => item.id !== id);
}

export interface ReceiveDecision {
  componentId: string;
  accept: boolean;
}

export function countReceiveDecisions(decisions: readonly ReceiveDecision[]): {
  accepted: number;
  returned: number;
} {
  const accepted = decisions.filter((decision) => decision.accept).length;
  return { accepted, returned: decisions.length - accepted };
}
