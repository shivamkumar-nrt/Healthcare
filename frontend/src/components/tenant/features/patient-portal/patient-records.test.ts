import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient records page wires per-record downloads and export all", () => {
  const filePath = path.join(import.meta.dirname, "PatientRecordsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /downloadPdf/);
  assert.match(source, /getPatientInvoicePdfUrl/);
  assert.match(source, /getPatientPrescriptionPdfUrl/);
  assert.match(source, /getPatientAppointmentSummaryPdfUrl/);
  assert.match(source, /getPatientVitalPdfUrl/);
  assert.match(source, /handleExportAll/);
  // Export all saves from the page; new-window links were pop-up blocked.
  assert.match(source, /saveFileFromUrl\(/);
  assert.match(source, /onClick=\{\(\) => handleDownloadRecord\(rec\)\}/);
});
