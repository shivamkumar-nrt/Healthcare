import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { summariseAiReading, documentKindLabel } from "../patients/patient-record-details.helpers.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("the lab and reception can attach an outside lab's report", () => {
  const dialog = read("./ExternalLabReportDialog.tsx");
  // Upload a new report, or link one the patient already uploaded.
  assert.match(dialog, /labService\.importExternalReport\(order\.id/);
  assert.match(dialog, /labService\.linkExternalReport\(order\.id/);
  assert.match(dialog, /labService\s*\.listExternalReports\(order\.id\)/);
  // Only tests not yet verified can be marked as done outside.
  assert.match(dialog, /order\.tests\.filter\(\(test\) => !test\.verifiedAt\)/);
  // React Hook Form + Zod, as every form here.
  assert.match(dialog, /zodResolver\(schema\)/);

  const entry = read("./ResultEntryPage.tsx");
  assert.match(entry, /<ExternalLabReportDialog/);
  assert.match(entry, /labService\.revertExternalTest\(o\.id, test\.testId\)/);
  assert.match(entry, /Outside lab\{test\.externalLabName/);

  const view = read("./ViewLabOrderPage.tsx");
  assert.match(view, /can\("patient\.registration", "documents"\)/);
  assert.match(view, /label: "Outside Lab Report"/);
  assert.match(view, /test\.source === "EXTERNAL" \? "Not billed"/);
});

test("the patient can upload an outside report from the portal", () => {
  const upload = read("../patient-portal/PortalExternalLabReportUpload.tsx");
  assert.match(upload, /uploadPatientPortalLabReport\(\{/);
  assert.match(upload, /Had a test done at another lab\?/);
  const home = read("../patient-portal/PatientHomePage.tsx");
  // Under Reports only, not Documents.
  assert.match(home, /\{view === "report" \? <PortalExternalLabReportUpload \/> : null\}/);
  const service = read("../../../../services/patient-portal.service.ts");
  assert.match(service, /"\/patient-portal\/lab-reports"/);
});

test("the doctor sees outside reports with AI's reading marked unverified", () => {
  assert.equal(
    documentKindLabel({ documentType: "EXTERNAL_LAB_REPORT" }),
    "Outside lab report",
  );
  assert.equal(
    summariseAiReading({
      aiExtraction: {
        source: "gemini",
        tests: [
          {
            testId: "TSH",
            testName: "TSH",
            results: [
              { paramName: "TSH", value: "2.1" },
              { paramName: "T4", value: "" },
            ],
          },
          {
            testId: "HBA1C",
            testName: "HbA1c",
            results: [{ paramName: "HbA1c", value: "6.1" }],
          },
        ],
      },
    }),
    "TSH 2.1 · HbA1c 6.1",
  );
  assert.equal(summariseAiReading({ aiExtraction: null }), "");
  const card = read("../patients/components/PatientRecordDocuments.tsx");
  assert.match(card, /AI read \(unverified\):/);
});

test("the lab decides which tests a patient's upload covers", () => {
  // User request 26-10-2026: nothing is marked outside on its own; Result
  // Entry calls out the patient's unlinked upload and the lab ticks the tests
  // (the bill follows), or moves one back to run it here.
  const page = read("./ResultEntryPage.tsx");
  assert.match(page, /labService\s*\.listExternalReports\(resultSheetId\)/);
  assert.match(page, /reports\.filter\(\(report\) => !report\.labOrderId\)/);
  assert.match(page, /"Mark tests outside"/);
  assert.match(page, /labService\.revertExternalTest\(o\.id, test\.testId\)/);

  // The consultation sees which tests were done outside, with the report.
  const history = read("../consultations/components/LabReportsHistory.tsx");
  assert.match(history, /const outside = test\.source === "EXTERNAL";/);
  assert.match(history, /View report/);
});

test("an outside test reports on its attached report: no entry, verifiable", () => {
  // User request 26-10-2026: value boxes close, the test can be verified
  // without typed values, and the bill change is said out loud.
  const page = read("./ResultEntryPage.tsx");
  assert.match(page, /isOutsideReportTest\(test\)/);
  assert.match(page, /\(hasResults \|\| typedValues \|\| outsideReport\)/);
  assert.match(page, /testVerified \|\| outsideReport\}/);
  assert.match(page, /order\.tests\.filter\(\(test\) => !isOutsideReportTest\(test\)\)/);
  assert.match(page, /Not billed/);
  const dialog = read("./ExternalLabReportDialog.tsx");
  assert.match(dialog, /Bill adjusted/);
});

test("an order whose outside test is verified on its report reads Verified", async () => {
  // 26-10-2026: Lipid verified on the Labmart report showed "Partial" and
  // Submit & Verify answered "Every test on this order is already verified".
  const { hasReportedResult } = await import("./lab-test-result.helpers");
  assert.equal(
    hasReportedResult({ source: "EXTERNAL", externalReportUrl: "/r.pdf", results: [] }),
    true,
  );
  assert.equal(hasReportedResult({ source: "EXTERNAL", externalReportUrl: null, results: [] }), false);
  assert.equal(hasReportedResult({ source: "IN_HOUSE", externalReportUrl: null, results: [] }), false);
  const page = read("./ResultEntryPage.tsx");
  assert.match(page, /order\.tests\.filter\(hasReportedResult\)/);
});

test("an outside test's order page reads its report into the results table", async () => {
  // User request 26-10-2026: no "Results pending" on a test done outside.
  const { pickReportTests } = await import("./lab-test-result.helpers");
  const tests = [{ testName: "LIPID PROFILE" }, { testName: "Complete Blood Count" }];
  assert.deepEqual(pickReportTests(tests, "Lipid Profile", "LIPID"), [tests[0]]);
  // Names that match nothing: the whole report, never an empty table.
  assert.deepEqual(pickReportTests(tests, "Vitamin D", "VITD"), tests);

  const page = read("./ViewLabOrderPage.tsx");
  assert.match(page, /test\.source === "EXTERNAL" && test\.externalDocumentId \? \(/);
  assert.match(page, /<OutsideReportResults/);
  const results = read("./OutsideReportResults.tsx");
  assert.match(results, /labService\.generateExternalReportTable\(patientId, documentId\)/);
  assert.match(results, /"Generate from report"/);
  assert.match(results, /unverified; check it against the original/);
});

test("tests can be sent to an outside lab now, their report attached later", () => {
  // User request 26-10-2026: "done" and "to be done" at an outside lab; the
  // second needs no report and adjusts the bill.
  const dialog = read("./ExternalLabReportDialog.tsx");
  assert.match(dialog, /\["toBeDone", "To be done at an outside lab"\]/);
  assert.match(dialog, /labService\.sendTestsOutside\(order\.id, \{/);
  assert.match(dialog, /\{!toBeDone && !documentId \? \(/);
  assert.match(dialog, /"Send to outside lab"/);
  const view = read("./ViewLabOrderPage.tsx");
  assert.match(view, /awaiting its report/);
});

test("an entered but unverified test can be sent outside, its values cleared (27-10-2026)", () => {
  const dialog = read("./ExternalLabReportDialog.tsx");
  assert.match(dialog, /openTests\.filter\(\(test\) => test\.source !== "EXTERNAL"\)/);
  assert.match(dialog, /will\s+be cleared; the outside lab&apos;s report becomes the result/);
  assert.match(dialog, /each is verified or already outside/);
});

test("result entry shows no Clinical Notes block (27-10-2026)", () => {
  const page = read("./ResultEntryPage.tsx");
  assert.doesNotMatch(page, /o\.clinicalNotes/);
  assert.doesNotMatch(page, />\s*Clinical Notes\s*</);
});

// 27-10-2026: the lab writes Lab Observations - in Result Entry with the
// results, or when marking delivered. The Lab Instructions stay the doctor's.
test("the lab writes its observations in Result Entry and when delivering", () => {
  const entry = read("./ResultEntryPage.tsx");
  assert.match(entry, /Lab Observations/);
  assert.match(entry, /labObservations: labObservations\.trim\(\)/);
  assert.match(entry, /onClick=\{\(\) => setDeliverOrder\(o\)\}/);
  assert.doesNotMatch(entry, /updateOrderStatus\(o\.id, "Delivered"\)/);

  const dialog = read("./MarkDeliveredDialog.tsx");
  assert.match(dialog, /updateOrderStatus\(order\.id, "Delivered", \{\s*labObservations: observations\.trim\(\),/);
  assert.match(dialog, /Lab Instructions \(from the doctor\)/);

  const order = read("./ViewLabOrderPage.tsx");
  assert.match(order, />Lab Instructions</);
  assert.match(order, />Lab Observations</);
  assert.doesNotMatch(order, />Internal Notes</);
  assert.doesNotMatch(order, />Clinical Notes</);
  assert.match(order, /onClick: \(\) => setIsDeliverOpen\(true\)/);
});
