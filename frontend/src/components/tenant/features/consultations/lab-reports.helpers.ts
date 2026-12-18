import type {
  AppointmentPatientJourneyLabOrder,
  AppointmentPatientJourneyLabResultLine,
} from "@/services/appointments.service";

export type LabFlagTone = "normal" | "abnormal" | "critical" | "unset";

/** How a result's flag should read: a critical value is not just "abnormal". */
export function resolveLabFlagTone(flag: string | null | undefined): LabFlagTone {
  const value = (flag ?? "").trim().toLowerCase();
  if (!value) return "unset";
  if (value === "normal") return "normal";
  if (value.includes("critical") || value === "panic") return "critical";
  return "abnormal";
}

export interface LabOrderOverview {
  testNames: string[];
  resultCount: number;
  abnormalCount: number;
  criticalCount: number;
  /** Tests on the order with no results in yet. */
  awaitingTests: string[];
  hasReportFile: boolean;
}

/** What an order's fold says before it is opened. */
export function summarizeLabOrder(
  order: Pick<AppointmentPatientJourneyLabOrder, "tests" | "reportFile">,
): LabOrderOverview {
  const tests = order.tests ?? [];
  const results: AppointmentPatientJourneyLabResultLine[] = tests.flatMap(
    (test) => test.results ?? [],
  );
  const tones = results.map((result) => resolveLabFlagTone(result.flag));
  return {
    testNames: tests.map((test) => test.testName).filter(Boolean),
    resultCount: results.length,
    abnormalCount: tones.filter((tone) => tone === "abnormal" || tone === "critical")
      .length,
    criticalCount: tones.filter((tone) => tone === "critical").length,
    awaitingTests: tests
      .filter((test) => !(test.results ?? []).length)
      .map((test) => test.testName)
      .filter(Boolean),
    hasReportFile: Boolean(order.reportFile?.url),
  };
}
