// Pure cross-match logic (no React, no `@/` value imports) so `node --test` can load it.

export const CROSSMATCH_PERMISSIONS = {
  read: "tenant:blood_bank.crossmatch:read",
  create: "tenant:blood_bank.crossmatch:create",
  results: "tenant:blood_bank.crossmatch:results",
} as const;

export const CROSSMATCH_STATUS_OPTIONS = [
  "PENDING",
  "COMPATIBLE",
  "INCOMPATIBLE",
  "CANCELLED",
] as const;

export type CrossMatchRowAction = "result" | "verify" | "cancel";

/**
 * Actions valid for a cross-match now. Result needs a PENDING one, verify a
 * COMPATIBLE one that is not verified yet, cancel a PENDING or COMPATIBLE one
 * (backend: CROSS_MATCH_TRANSITIONS and `crossmatch:results` / `crossmatch:create`).
 */
export function getCrossMatchActions(
  crossMatch: { status: string; verifiedAt: string | null },
  can: (slug: string) => boolean,
): CrossMatchRowAction[] {
  const actions: CrossMatchRowAction[] = [];
  const canResults = can(CROSSMATCH_PERMISSIONS.results);
  if (crossMatch.status === "PENDING" && canResults) actions.push("result");
  if (crossMatch.status === "COMPATIBLE" && !crossMatch.verifiedAt && canResults) {
    actions.push("verify");
  }
  if (
    (crossMatch.status === "PENDING" || crossMatch.status === "COMPATIBLE") &&
    can(CROSSMATCH_PERMISSIONS.create)
  ) {
    actions.push("cancel");
  }
  return actions;
}
