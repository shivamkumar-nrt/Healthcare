// Pure issue logic (no React, no `@/` value imports) so `node --test` can load it.
import type { AuthoriserMode, IssueFormValues } from "./issue.validation";

export const ISSUE_PERMISSIONS = {
  read: "tenant:blood_bank.issue:read",
  create: "tenant:blood_bank.issue:create",
  approve: "tenant:blood_bank.issue:approve",
  transfusionCreate: "tenant:blood_bank.transfusion:create",
  returnCreate: "tenant:blood_bank.return:create",
} as const;

export const ISSUE_STATUSES = ["ISSUED", "TRANSFUSED", "RETURNED"] as const;

export function resolveAuthoriserMode(
  can: (slug: string) => boolean,
): AuthoriserMode {
  return can(ISSUE_PERMISSIONS.approve) ? "self" : "pick";
}

export type IssueRowAction = "view" | "startTransfusion" | "recordReturn";

/**
 * Only an ISSUED bag can start a transfusion or come back. Whether a transfusion
 * already exists is not on the issue row; the server refuses with its own message.
 */
export function getIssueRowActions(
  status: string,
  can: (slug: string) => boolean,
): IssueRowAction[] {
  const actions: IssueRowAction[] = ["view"];
  if (status === "ISSUED") {
    if (can(ISSUE_PERMISSIONS.transfusionCreate)) actions.push("startTransfusion");
    if (can(ISSUE_PERMISSIONS.returnCreate)) actions.push("recordReturn");
  }
  return actions;
}

export interface IssueSummaryParts {
  componentNumber?: string | null;
  componentCode?: string | null;
  bloodGroup?: string | null;
  requestNumber?: string | null;
}

/** "Unit BB-2026-000123 · PRBC · O+ for request REQ-2026-000045". */
export function issueSummaryLine(parts: IssueSummaryParts): string {
  const unit = [
    parts.componentNumber ? `Unit ${parts.componentNumber}` : "Unit",
    parts.componentCode,
    parts.bloodGroup,
  ]
    .filter(Boolean)
    .join(" · ");
  return parts.requestNumber ? `${unit} for request ${parts.requestNumber}` : unit;
}

export function toIssuePayload(
  values: IssueFormValues,
  mode: AuthoriserMode,
  idempotencyKey: string,
) {
  const payload: {
    reservationId: string;
    receivingDepartmentId?: string;
    receivedByName?: string;
    remarks?: string;
    authorizedByUserId?: string;
    idempotencyKey: string;
  } = { reservationId: values.reservationId, idempotencyKey };
  if (values.receivingDepartmentId) {
    payload.receivingDepartmentId = values.receivingDepartmentId;
  }
  if (values.receivedByName.trim()) {
    payload.receivedByName = values.receivedByName.trim();
  }
  if (values.remarks.trim()) payload.remarks = values.remarks.trim();
  if (mode === "pick" && values.authorizedByUserId) {
    payload.authorizedByUserId = values.authorizedByUserId;
  }
  return payload;
}

/**
 * Adds a short plain-language lead to the backend refusal (shown verbatim after it)
 * for the cases a nurse is most likely to hit.
 */
export function describeIssueFailure(message: string): {
  title: string;
  message: string;
} {
  const lowered = message.toLowerCase();
  if (lowered.includes("expired") || lowered.includes("lapsed")) {
    return { title: "The reservation is no longer valid", message };
  }
  if (lowered.includes("cannot be issued") || lowered.includes("already")) {
    return { title: "This unit cannot be issued again", message };
  }
  if (lowered.includes("authori")) {
    return { title: "Authorisation is required", message };
  }
  return { title: "The unit could not be issued", message };
}
