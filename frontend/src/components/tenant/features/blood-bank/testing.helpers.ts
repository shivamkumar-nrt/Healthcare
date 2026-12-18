// Pure mandatory-test progress and release-readiness logic for the testing
// workspace. Mirrors the backend's `evaluateUnitTests`; the server still decides.

export interface TestLike {
  testType: string;
  resultStatus: string;
  verifiedAt: string | null;
}

export type RequiredTestState =
  | "MISSING"
  | "PENDING"
  | "UNVERIFIED"
  | "VERIFIED"
  | "ADVERSE";

export interface RequiredTestRow<T extends TestLike> {
  testType: string;
  state: RequiredTestState;
  test: T | null;
}

export interface TestProgress<T extends TestLike> {
  rows: Array<RequiredTestRow<T>>;
  required: number;
  recorded: number;
  verified: number;
  hasAdverse: boolean;
  /** True only when the tenant has configured mandatory tests. */
  configured: boolean;
  canRelease: boolean;
  /** Why release is unavailable; null when it is available. */
  blockedReason: string | null;
  summary: string;
}

const ADVERSE = new Set(["REACTIVE", "REJECTED"]);

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function computeTestProgress<T extends TestLike>(
  tests: T[],
  requiredTypes: string[],
): TestProgress<T> {
  const live = tests.filter((test) => test.resultStatus !== "CANCELLED");
  const hasAdverse = live.some((test) => ADVERSE.has(test.resultStatus));

  const rows = requiredTypes.map((testType): RequiredTestRow<T> => {
    const forType = live.filter((test) => test.testType === testType);
    const adverse = forType.find((test) => ADVERSE.has(test.resultStatus));
    if (adverse) return { testType, state: "ADVERSE", test: adverse };
    const acceptable = forType.filter(
      (test) => test.resultStatus === "ACCEPTABLE",
    );
    const verified = acceptable.find((test) => test.verifiedAt !== null);
    if (verified) return { testType, state: "VERIFIED", test: verified };
    if (acceptable[0]) {
      return { testType, state: "UNVERIFIED", test: acceptable[0] };
    }
    if (forType[0]) return { testType, state: "PENDING", test: forType[0] };
    return { testType, state: "MISSING", test: null };
  });

  const required = requiredTypes.length;
  const recorded = rows.filter(
    (row) => row.state === "UNVERIFIED" || row.state === "VERIFIED",
  ).length;
  const verified = rows.filter((row) => row.state === "VERIFIED").length;
  const configured = required > 0;

  let blockedReason: string | null = null;
  if (!configured) {
    blockedReason =
      "No mandatory unit tests are configured, so a unit cannot be released. Configure them in Blood Bank settings.";
  } else if (hasAdverse) {
    blockedReason =
      "A reactive or rejected result was recorded. The unit is rejected and cannot be released.";
  } else if (recorded < required) {
    blockedReason = `${plural(required - recorded, "mandatory test")} still need an acceptable result.`;
  } else if (verified < required) {
    blockedReason = `${plural(required - verified, "acceptable result")} still need verification.`;
  }

  return {
    rows,
    required,
    recorded,
    verified,
    hasAdverse,
    configured,
    canRelease: blockedReason === null,
    blockedReason,
    summary: configured
      ? `${recorded}/${required} recorded · ${verified}/${required} verified`
      : "No mandatory tests configured",
  };
}
