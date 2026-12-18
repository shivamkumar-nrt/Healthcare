// Pure wastage logic (no React, no `@/` value imports) so `node --test` can load it.

export const WASTAGE_STATUSES = ["RECORDED", "APPROVED", "REJECTED"] as const;
export type WastageStatus = (typeof WASTAGE_STATUSES)[number];

export const WASTAGE_PERMISSIONS = {
  read: "tenant:blood_bank.wastage:read",
  create: "tenant:blood_bank.wastage:create",
  approve: "tenant:blood_bank.wastage:approve",
  inventoryRead: "tenant:blood_bank.inventory:read",
  facilityRead: "tenant:blood_bank.facility:read",
  settingsRead: "tenant:blood_bank.settings:read",
  disposalRead: "tenant:blood_bank.disposal:read",
} as const;

export type WastageAction = "approve" | "reject";

/** Only a RECORDED entry can still be decided; the server refuses the reporter approving their own. */
export function getWastageActions(
  status: string,
  can: (slug: string) => boolean,
): WastageAction[] {
  if (status !== "RECORDED" || !can(WASTAGE_PERMISSIONS.approve)) return [];
  return ["approve", "reject"];
}

export const WASTAGE_SCOPE_NOTE =
  "Wastage is its own record: volume lost during handling, such as a spill, a broken bag or a failed process. It is not a disposal (the approved, physical destruction of a unit) and not expiry (stock that passed its date). Link a disposal only when one exists.";

/** `datetime-local` value for "now" in the browser's local time. */
export function toLocalDateTimeInput(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Local `datetime-local` text to the ISO instant the API expects, or null when unparsable. */
export function localDateTimeToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
