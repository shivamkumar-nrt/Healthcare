import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const source = fs.readFileSync(
  path.join(import.meta.dirname, "StartConsultationPage.tsx"),
  "utf8",
);
const sheet = fs.readFileSync(
  path.join(import.meta.dirname, "print-templates", "ClassicSheet.tsx"),
  "utf8",
);

// Preview draws the summary as a page; Print and Download give the PDF. Both
// come from the server's one summary builder.
test("preview renders the summary page, print and download give the PDF", () => {
  assert.match(source, /getAppointmentSummaryView\(consultation\.id\)/);
  assert.match(source, /<ConsultationSummaryPreview view=\{previewView\} \/>/);
  assert.match(source, /getAppointmentSummaryPdfUrl\(\s*consultation\.id/);
  assert.match(source, /downloadPdf\(printableSummaryUrl\(previewView\?\.template\)\)/);
  assert.doesNotMatch(source, /<iframe/);
  // The old hand-built preview with a hard-coded clinic name is gone.
  assert.doesNotMatch(source, /KLINIVATE HEALTH CLINIC/);
});

test("the consultation is saved before it is previewed or printed", () => {
  const preview = source.slice(source.indexOf("const handlePreview = async"));
  const print = source.slice(source.indexOf("const handlePrint = async"));
  assert.match(preview.slice(0, 600), /await saveBeforePrint\(\)/);
  assert.match(print.slice(0, 600), /await saveBeforePrint\(\)/);
  // A signed consultation is final and is not re-saved as a draft.
  const save = source.slice(source.indexOf("const saveBeforePrint = async"));
  assert.match(save.slice(0, 200), /if \(isPrescriptionSigned\)/);
});

test("the preview offers every print design and prints the one chosen", () => {
  assert.match(source, /CONSULTATION_PRINT_TEMPLATE_OPTIONS\.map/);
  assert.match(source, /handlePreviewTemplateChange\(next\)/);
  assert.match(source, /printableSummaryUrl\(previewView\?\.template\)/);
});

test("the classic preview sheet prints every section of the summary", () => {
  for (const label of [
    "Chief complaint",
    "Symptoms",
    "Examination",
    "Allergy alerts",
    "Diagnosis",
    "Severity",
    "Investigations advised",
    "Prescription",
    "Procedures",
    "Follow-up",
    "Advice",
    "Complication or reaction",
  ]) {
    assert.ok(sheet.includes(label), label);
  }
});
