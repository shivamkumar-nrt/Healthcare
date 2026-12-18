import type {
  AdmissionInsurance,
  AdmissionInsuranceDocument,
  CoveragePosition,
  InsuranceDocumentKind,
  LiabilitySplit,
} from "@/services/ipd-insurance.service";

/**
 * Reading an admission's insurance position, kept out of the component.
 *
 * The parts worth testing without rendering a ward are the wording of who owes
 * what - a figure a family is shown and may dispute - and the ordering of the
 * documents, which follows the real sequence of a cashless stay rather than
 * the order rows happen to come back in.
 */

export const DOCUMENT_KIND_LABELS: Record<InsuranceDocumentKind, string> = {
  "pre-authorization": "Pre-authorisation",
  "cashless-claim": "Cashless claim",
  "reimbursement-claim": "Reimbursement claim",
  "discharge-authorization": "Discharge authorisation",
};

/** The order a cashless stay actually happens in. */
const KIND_ORDER: InsuranceDocumentKind[] = [
  "pre-authorization",
  "discharge-authorization",
  "cashless-claim",
  "reimbursement-claim",
];

export type StatusTone = "approved" | "pending" | "rejected" | "settled" | "draft";

const TONES: Record<string, StatusTone> = {
  DRAFT: "draft",
  SUBMITTED: "pending",
  UNDER_REVIEW: "pending",
  QUERY: "pending",
  APPROVED: "approved",
  PARTIALLY_APPROVED: "approved",
  REJECTED: "rejected",
  EXPIRED: "rejected",
  CANCELLED: "draft",
  SETTLED: "settled",
};

/** A badge tone for an insurer's verdict. Unknown statuses read as pending. */
export function statusTone(status: string): StatusTone {
  return TONES[status?.toUpperCase?.() ?? ""] ?? "pending";
}

/** QUERY means the insurer asked a question; it reads worse than "pending". */
export function statusLabel(status: string): string {
  const upper = status?.toUpperCase?.() ?? "";
  if (upper === "QUERY") return "Query raised";
  if (upper === "UNDER_REVIEW") return "Under review";
  if (upper === "PARTIALLY_APPROVED") return "Partly approved";
  return upper
    ? upper.charAt(0) + upper.slice(1).toLowerCase().replace(/_/g, " ")
    : "Unknown";
}

export interface DocumentGroup {
  kind: InsuranceDocumentKind;
  label: string;
  documents: AdmissionInsuranceDocument[];
}

/**
 * Documents grouped by kind in the sequence of a stay, newest first inside each
 * group, and groups with nothing in them left out.
 */
export function groupDocuments(
  documents: AdmissionInsuranceDocument[],
): DocumentGroup[] {
  return KIND_ORDER.map((kind) => ({
    kind,
    label: DOCUMENT_KIND_LABELS[kind],
    documents: documents
      .filter((document) => document.kind === kind)
      .slice()
      .reverse(),
  })).filter((group) => group.documents.length > 0);
}

/** ₹1,23,456 — whole rupees, matching the billing panel. */
export function formatMoney(value: number): string {
  const abs = Math.abs(value);
  const text = abs.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? "-" : ""}₹${text}`;
}

export interface LiabilityLine {
  label: string;
  amount: number;
  /** Set on the figure the patient is actually asked for. */
  emphasis?: boolean;
  hint?: string;
}

/**
 * The split, as rows. The insurer's share is shown as approved rather than
 * settled on purpose: a family is told what the insurer has agreed to cover,
 * which is what limits their own bill, not when the money arrives.
 */
export function liabilityLines(liability: LiabilitySplit): LiabilityLine[] {
  const lines: LiabilityLine[] = [
    { label: "Charges so far", amount: liability.chargesTotal },
    { label: "Insurer approved", amount: -liability.insurerApproved },
  ];
  if (liability.depositsHeld > 0) {
    lines.push({ label: "Deposit held", amount: -liability.depositsHeld });
  }
  lines.push({
    label: "Patient to pay",
    amount: liability.patientPayable,
    emphasis: true,
    hint:
      liability.aboveApproved > 0 && liability.insurerApproved > 0
        ? `${formatMoney(liability.aboveApproved)} of the bill is above what the insurer approved`
        : undefined,
  });
  return lines;
}

/** One line for the top of the tab. */
export function describeLiability(
  liability: LiabilitySplit,
  hasPolicy: boolean,
): string {
  if (!hasPolicy) {
    return liability.chargesTotal > 0
      ? `Self-paying — ${formatMoney(liability.patientPayable)} to pay`
      : "Self-paying";
  }
  if (liability.insurerApproved <= 0) {
    return "Nothing approved by the insurer yet";
  }
  if (liability.patientPayable <= 0) {
    return `Fully covered — ${formatMoney(liability.insurerApproved)} approved`;
  }
  return `${formatMoney(liability.insurerApproved)} approved, ${formatMoney(liability.patientPayable)} to pay`;
}

/** "2 pending, 1 approved" — what to put beside a coverage heading. */
export function coverageSummary(position: CoveragePosition): string {
  const parts: string[] = [];
  if (position.pending > 0) parts.push(`${position.pending} pending`);
  if (position.approved > 0) parts.push(`${formatMoney(position.approved)} approved`);
  if (position.settled > 0) parts.push(`${formatMoney(position.settled)} settled`);
  if (position.rejected > 0) parts.push(`${position.rejected} rejected`);
  if (position.expired > 0) parts.push(`${position.expired} expired`);
  return parts.length > 0 ? parts.join(", ") : "Nothing raised";
}

export interface PreAuthForm {
  procedure: string;
  estimatedAmount: string;
  diagnosis: string;
}

export const emptyPreAuthForm = (): PreAuthForm => ({
  procedure: "",
  estimatedAmount: "",
  diagnosis: "",
});

/**
 * Field errors for the pre-authorisation form, so the server's rejection is
 * not the first thing a clerk sees.
 */
export function preAuthErrors(form: PreAuthForm): Partial<Record<keyof PreAuthForm, string>> {
  const errors: Partial<Record<keyof PreAuthForm, string>> = {};
  if (!form.procedure.trim()) errors.procedure = "Say what is being done.";
  const amount = Number(form.estimatedAmount);
  if (!form.estimatedAmount.trim()) {
    errors.estimatedAmount = "Give the estimate.";
  } else if (!Number.isFinite(amount) || amount <= 0) {
    errors.estimatedAmount = "The estimate has to be an amount above zero.";
  }
  return errors;
}

export const canSubmitPreAuth = (form: PreAuthForm): boolean =>
  Object.keys(preAuthErrors(form)).length === 0;

/** What to send, with blanks dropped so the server's defaults apply. */
export function preAuthPayload(form: PreAuthForm): {
  procedure: string;
  estimatedAmount: number;
  diagnosis?: string;
} {
  const diagnosis = form.diagnosis.trim();
  return {
    procedure: form.procedure.trim(),
    estimatedAmount: Number(form.estimatedAmount),
    ...(diagnosis ? { diagnosis } : {}),
  };
}

/**
 * Whether the discharge tab should carry a warning, and what it says. A stay
 * with no policy is nobody's problem on the insurance side.
 */
export function dischargeWarning(
  position: Pick<AdmissionInsurance, "policy" | "dischargeReadiness">,
): string | null {
  if (!position.policy) return null;
  if (position.dischargeReadiness.ready) return null;
  const { blockers } = position.dischargeReadiness;
  return blockers.length === 1
    ? blockers[0]
    : `${blockers.length} things are outstanding with the insurer`;
}
