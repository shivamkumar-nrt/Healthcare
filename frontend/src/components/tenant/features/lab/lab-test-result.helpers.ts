import type { LabOrderTest } from "@/services/lab.service";

/** Done at an outside lab with that lab's report attached: the report is its result. */
export function isOutsideReportTest(
  test: Pick<LabOrderTest, "source" | "externalReportUrl">,
): boolean {
  return test.source === "EXTERNAL" && Boolean(test.externalReportUrl);
}

/**
 * A test that has its result: values entered, or an outside lab's report.
 * Counting typed values alone left an order whose outside test was verified
 * on its report showing "Partial", with Submit & Verify still offered.
 */
export function hasReportedResult(
  test: Pick<LabOrderTest, "source" | "externalReportUrl" | "results">,
): boolean {
  return (test.results?.length ?? 0) > 0 || isOutsideReportTest(test);
}

const normaliseTestName = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The tests on an outside report that are this order's test, matched by name
 * or short name. A report whose names match nothing is shown whole, so the
 * result is never hidden behind a naming difference.
 */
export function pickReportTests<T extends { testName: string }>(
  tests: T[],
  testName: string,
  shortName: string,
): T[] {
  const wanted = [testName, shortName].map(normaliseTestName).filter(Boolean);
  const matching = tests.filter((test) => {
    const name = normaliseTestName(test.testName);
    return wanted.some(
      (candidate) => name === candidate || name.includes(candidate) || candidate.includes(name),
    );
  });
  return matching.length > 0 ? matching : tests;
}
