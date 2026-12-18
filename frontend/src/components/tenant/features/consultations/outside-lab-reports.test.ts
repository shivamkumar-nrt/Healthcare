import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("outside lab reports show in the consultation's Lab Reports", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(
    page,
    /section\.id === "lab-orders" \? \(\s*\/\/[^\n]*\n\s*<OutsideLabReports patientId=\{consultation\.patientId\} \/>/,
  );
});

test("Generate outside report lays the report's tests out as the clinic's table", () => {
  const outside = read("./components/OutsideLabReports.tsx");
  assert.match(outside, /labService\s*\.listPatientExternalReports\(patientId\)/);
  assert.match(outside, /labService\.generateExternalReportTable\(\s*patientId,\s*report\.id,?\s*\)/);
  assert.match(outside, /"Generate outside report"/);
  // The same results table the clinic's own tests use.
  assert.match(outside, /<LabResultsTable results=\{test\.results\} \/>/);
  // Always marked as AI-read and unverified, with the original beside it.
  assert.match(outside, /unverified; check it/);
  assert.match(outside, /View original report/);

  const history = read("./components/LabReportsHistory.tsx");
  assert.match(history, /export function LabResultsTable\(/);
  assert.match(history, /<LabResultsTable results=\{results\} \/>/);
});
