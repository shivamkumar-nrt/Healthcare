// Pure reaction logic (no React, no `@/` value imports) so `node --test` can load it.
import type { ReactionCreateValues, ReactionUpdateValues } from "./reaction.validation";

export const REACTION_STATUSES = [
  "REPORTED",
  "UNDER_INVESTIGATION",
  "RESOLVED",
] as const;

export type ReactionRowAction = "view" | "update";

/** RESOLVED reactions are read-only; the server refuses any change. */
export function getReactionRowActions(
  status: string,
  can: (slug: string) => boolean,
): ReactionRowAction[] {
  const actions: ReactionRowAction[] = ["view"];
  if (status !== "RESOLVED" && can("tenant:blood_bank.reaction:update")) {
    actions.push("update");
  }
  return actions;
}

export function toReactionPayload(values: ReactionCreateValues) {
  return {
    transfusionId: values.transfusionId,
    occurredAt: new Date(values.occurredAt).toISOString(),
    ...(values.category ? { category: values.category } : {}),
    ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
  };
}

export function toReactionUpdatePayload(values: ReactionUpdateValues) {
  return {
    investigationStatus: values.investigationStatus,
    ...(values.resolution.trim() ? { resolution: values.resolution.trim() } : {}),
  };
}
