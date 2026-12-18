// Pure gating logic for the new-collection stepper. No React, no `@/` imports.

export const NOT_ELIGIBLE_MESSAGE =
  "Donor is currently not eligible for donation.";

export const COLLECTION_STEPS = [
  "Donor",
  "Assessment",
  "Details",
  "Review & create",
  "Complete",
] as const;

export interface EligibilitySnapshot {
  allowed: boolean;
  message: string | null;
  checks: Array<{ code: string; passed: boolean; message: string }>;
}

export interface DonorStepInput {
  donorId: string;
  bloodBankId: string;
  /** Result of the eligibility check for exactly this donor and bank, once it has returned. */
  eligibility: EligibilitySnapshot | null;
  checking: boolean;
}

export interface StepGate {
  canContinue: boolean;
  /** Why the step is blocked; the backend's own wording when the donor is blocked. */
  reason: string | null;
}

/** There is no override: a blocked donor can never pass this gate. */
export function donorStepGate(input: DonorStepInput): StepGate {
  if (!input.donorId) return { canContinue: false, reason: "Select a donor." };
  if (!input.bloodBankId) {
    return { canContinue: false, reason: "Select the blood bank." };
  }
  if (input.checking || !input.eligibility) {
    return { canContinue: false, reason: "Checking donor eligibility..." };
  }
  if (!input.eligibility.allowed) {
    return {
      canContinue: false,
      reason: input.eligibility.message?.trim() || NOT_ELIGIBLE_MESSAGE,
    };
  }
  return { canContinue: true, reason: null };
}

export function failedChecks(
  eligibility: EligibilitySnapshot | null,
): EligibilitySnapshot["checks"] {
  return eligibility ? eligibility.checks.filter((check) => !check.passed) : [];
}

export interface AssessmentLike {
  id: string;
  status: string;
  assessedAt: string;
  /** Typed loosely: the generated schema emits an object type for a nullable uuid. */
  consumedByCollectionId: unknown;
}

/**
 * ELIGIBLE, not yet consumed by a collection, and (when the tenant configures a
 * validity window) assessed within it. The server enforces the same rules.
 */
export function usableAssessments<T extends AssessmentLike>(
  assessments: T[],
  validityHours: number | null,
  now: Date,
): T[] {
  return assessments.filter((assessment) => {
    if (assessment.status !== "ELIGIBLE") return false;
    if (assessment.consumedByCollectionId) return false;
    if (validityHours === null || validityHours <= 0) return true;
    const assessed = new Date(assessment.assessedAt).getTime();
    if (Number.isNaN(assessed)) return false;
    return assessed + validityHours * 3_600_000 > now.getTime();
  });
}

export function assessmentStepGate(
  selectedId: string,
  usable: Array<{ id: string }>,
): StepGate {
  if (usable.length === 0) {
    return {
      canContinue: false,
      reason:
        "This donor has no eligible, unused assessment. Create one in the eligibility workspace first.",
    };
  }
  if (!selectedId) {
    return { canContinue: false, reason: "Select the assessment to use." };
  }
  if (!usable.some((assessment) => assessment.id === selectedId)) {
    return {
      canContinue: false,
      reason: "The selected assessment is no longer available.",
    };
  }
  return { canContinue: true, reason: null };
}

/** `datetime-local` value for a Date in the browser's local zone. */
export function toDateTimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Collections, units and tests take their domain filters as plain query keys
 * (`status=COMPLETED`), not nestjs-paginate `filter.*` columns. Empty values are
 * left out so "all" never reaches the server.
 */
export function withDomainParams(
  query: string,
  params: Record<string, string | undefined>,
): string {
  const search = new URLSearchParams(query);
  for (const [key, value] of Object.entries(params)) {
    const trimmed = value?.trim();
    if (trimmed) search.set(key, trimmed);
  }
  return search.toString();
}
