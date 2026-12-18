// Pure return logic (no React, no `@/` value imports) so `node --test` can load it.
import type { ReturnCreateValues, ReturnEvaluateValues } from "./return.validation";

export const RETURN_PERMISSIONS = {
  read: "tenant:blood_bank.return:read",
  create: "tenant:blood_bank.return:create",
  update: "tenant:blood_bank.return:update",
} as const;

export const RETURN_STATUSES = ["PENDING_EVALUATION", "EVALUATED"] as const;

export const OUTCOME_LABELS = {
  AVAILABLE: "Available (back to stock)",
  QUARANTINE: "Quarantine",
  DISPOSAL_PENDING: "Disposal pending",
} as const;

export const OUTCOME_HINTS = {
  AVAILABLE:
    "Refused for expired units and for units with a reactive or rejected test.",
  QUARANTINE: "The component is held in quarantine until it is released.",
  DISPOSAL_PENDING:
    "The component is queued for disposal. A disposal reason is required.",
} as const;

export type ReturnRowAction = "view" | "evaluate";

export function getReturnRowActions(
  status: string,
  can: (slug: string) => boolean,
): ReturnRowAction[] {
  const actions: ReturnRowAction[] = ["view"];
  if (status === "PENDING_EVALUATION" && can(RETURN_PERMISSIONS.update)) {
    actions.push("evaluate");
  }
  return actions;
}

export function toReturnPayload(values: ReturnCreateValues) {
  return {
    issueId: values.issueId,
    reason: values.reason,
    ...(values.condition.trim() ? { condition: values.condition.trim() } : {}),
    ...(values.remarks.trim() ? { remarks: values.remarks.trim() } : {}),
  };
}

/** Disposal fields are only sent for DISPOSAL_PENDING so a stale selection cannot leak into another outcome. */
export function toEvaluatePayload(values: ReturnEvaluateValues) {
  const base = { outcome: values.outcome, evaluation: values.evaluation.trim() };
  if (values.outcome !== "DISPOSAL_PENDING") return base;
  return {
    ...base,
    disposalReasonCode: values.disposalReasonCode,
    ...(values.disposalCategory.trim()
      ? { disposalCategory: values.disposalCategory.trim() }
      : {}),
  };
}
