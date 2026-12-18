// Pure view-model for the donor eligibility check. The backend decides
// eligibility; this only turns its answer into copy and ordered rows.

export interface EligibilityCheckItem {
  code: string;
  passed: boolean;
  message: string;
}

export interface EligibilityCheckInput {
  allowed: boolean;
  message: string | null;
  lastDonationDate: string | null;
  totalDonations: number;
  nextEligibleDate: string | null;
  remainingDays: number | null;
  rule: { intervalValue: number; intervalUnit: string } | null;
  checks: EligibilityCheckItem[];
}

export const BLOCKED_HEADLINE = "Donor is currently not eligible for donation.";
export const ALLOWED_HEADLINE = "Donor is eligible for donation.";

/** `(3, "MONTHS")` is "3 months", `(1, "WEEKS")` is "1 week". */
export function describeInterval(
  value: number | null | undefined,
  unit: string | null | undefined,
): string {
  if (value === null || value === undefined || !unit) return "Not configured";
  const singular = unit.toLowerCase().replace(/s$/, "");
  return `${value} ${value === 1 ? singular : `${singular}s`}`;
}

export function describeRemainingDays(days: number | null | undefined): string {
  if (days === null || days === undefined) return "—";
  if (days <= 0) return "Eligible today";
  return `${days} ${days === 1 ? "day" : "days"} remaining`;
}

export interface EligibilityView {
  allowed: boolean;
  headline: string;
  /** Backend explanation, shown verbatim under the headline. */
  detail: string | null;
  facts: Array<{ label: string; value: string | null; isDate?: boolean }>;
  failedChecks: EligibilityCheckItem[];
  passedChecks: EligibilityCheckItem[];
}

export function buildEligibilityView(
  check: EligibilityCheckInput,
): EligibilityView {
  const allowed = check.allowed;
  return {
    allowed,
    headline: allowed ? ALLOWED_HEADLINE : BLOCKED_HEADLINE,
    detail: check.message,
    facts: [
      { label: "Last donation", value: check.lastDonationDate, isDate: true },
      { label: "Donation count", value: String(check.totalDonations) },
      {
        label: "Configured interval",
        value: describeInterval(
          check.rule?.intervalValue,
          check.rule?.intervalUnit,
        ),
      },
      { label: "Next eligible date", value: check.nextEligibleDate, isDate: true },
      {
        label: "Remaining",
        value: allowed ? null : describeRemainingDays(check.remainingDays),
      },
    ],
    failedChecks: check.checks.filter((item) => !item.passed),
    passedChecks: check.checks.filter((item) => item.passed),
  };
}

// Collection-stage checks about an assessment that may not exist yet; they fail
// before the first assessment, so they must not block recording one.
const ASSESSMENT_STAGE_CODES = new Set([
  "ASSESSMENT_PRESENT",
  "ASSESSMENT_ELIGIBLE",
  "ASSESSMENT_UNUSED",
  "ASSESSMENT_FRESH",
]);

/** Whether the "Eligible" outcome may be offered, and why not when it may not. */
export function eligibleOutcomeGate(check: EligibilityCheckInput | null): {
  allowed: boolean;
  reason: string | null;
} {
  if (!check) return { allowed: true, reason: null };
  const blockers = check.checks.filter(
    (item) => !item.passed && !ASSESSMENT_STAGE_CODES.has(item.code),
  );
  if (blockers.length === 0) return { allowed: true, reason: null };
  return {
    allowed: false,
    reason: blockers.map((item) => item.message).join(" "),
  };
}

export interface IntervalSnapshot {
  intervalValue: number | null;
  intervalUnit: string | null;
  donationType: string | null;
  lastDonationDate: string | null;
  nextEligibleDate: string | null;
  remainingDays: number | null;
  allowed: boolean | null;
  checks: EligibilityCheckItem[];
  evaluatedAt: string | null;
}

const asString = (value: unknown): string | null =>
  typeof value === "string" ? value : null;
const asNumber = (value: unknown): number | null =>
  typeof value === "number" ? value : null;

/** Reads the frozen `intervalCheck` object of an assessment defensively; its shape is not typed by the API. */
export function parseIntervalSnapshot(raw: unknown): IntervalSnapshot {
  const record =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const checks = Array.isArray(record.checks)
    ? record.checks.flatMap((item): EligibilityCheckItem[] => {
        if (!item || typeof item !== "object") return [];
        const entry = item as Record<string, unknown>;
        return typeof entry.message === "string"
          ? [
              {
                code: asString(entry.code) ?? "",
                passed: entry.passed === true,
                message: entry.message,
              },
            ]
          : [];
      })
    : [];
  return {
    intervalValue: asNumber(record.intervalValue),
    intervalUnit: asString(record.intervalUnit),
    donationType: asString(record.donationType),
    lastDonationDate: asString(record.lastDonationDate),
    nextEligibleDate: asString(record.nextEligibleDate),
    remainingDays: asNumber(record.remainingDays),
    allowed: typeof record.allowed === "boolean" ? record.allowed : null,
    checks,
    evaluatedAt: asString(record.evaluatedAt),
  };
}
