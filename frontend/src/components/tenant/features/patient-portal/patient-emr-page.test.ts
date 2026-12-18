import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient EMR page handles missing vitals without crashing the overview tab", () => {
  const filePath = path.join(import.meta.dirname, "PatientEMRPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const latestVitals = emr\.vitals\[0\] \?\? null/);
  assert.match(source, /const hasVitals = emr\.vitals\.length > 0/);
  assert.match(source, /No Vitals Recorded Yet/);
  assert.match(source, /\{hasVitals && \(/);
  assert.match(source, /downloadPdf\(getPatientEmrPdfUrl\(\)\)/);
  assert.match(source, /isRefillSoon/);
  assert.doesNotMatch(source, /2026-03-31/);
  assert.match(source, /toHumanReadableEmrText.*@\/lib\/emr-note-display/);
  assert.match(source, /toHumanReadableEmrText\(c\.notes\)/);
  assert.match(source, /toHumanReadableEmrText\(vn\.plan\)/);
});

// QA 04-12 #236: the card said "Active Medications (9)" but listed only the
// first five, so four medicines could not be reached from the overview.
test("patient EMR overview lists every active medication it counts", () => {
  const filePath = path.join(import.meta.dirname, "PatientEMRPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /Active Medications \(\{activeMeds\.length\}\)/);
  assert.match(source, /\{activeMeds\.map\(\(m\) =>/);
  assert.doesNotMatch(source, /activeMeds\.slice\(/);
});
