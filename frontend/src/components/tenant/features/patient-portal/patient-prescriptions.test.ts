import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const pageSource = () =>
  fs.readFileSync(
    path.join(import.meta.dirname, "PatientPrescriptionsPage.tsx"),
    "utf8",
  );

test("patient prescriptions page wires download button to patient prescription pdf helper", () => {
  const source = pageSource();

  assert.match(source, /downloadPdf/);
  assert.match(source, /getPatientPrescriptionPdfUrl/);
  assert.match(source, /downloadPdf\(getPatientPrescriptionPdfUrl\(rx\.id\)\)/);
  assert.match(source, /buildPrescriptionFollowUpBookingUrl/);
  assert.match(source, /router\.push\(\s*buildPrescriptionFollowUpBookingUrl/);
  assert.match(source, /toDisplayTime\(rx\.time\)/);
});

test("the search goes through the shared helper and shows the matched medicines (A203)", () => {
  const source = pageSource();

  assert.match(source, /searchPrescriptions\(prescriptions, search\)/);
  // The expanded card lists what the search found, not all eleven medicines.
  assert.match(source, /visibleMedicines\.get\(rx\.id\) \?\? rx\.medicines/);
  assert.match(source, /\{medicines\.map\(\(med, mi\)/);
  assert.match(source, /isNarrowed \? `\$\{medicines\.length\} of `/);
  // Typing opens the newest match so the result is on screen.
  assert.match(source, /onChange=\{handleSearch\}/);
  assert.match(source, /setExpanded\(firstMatch\.id\)/);
  // The old inline filter matched only whole phrases ("Dr Mohan" found nothing).
  assert.doesNotMatch(source, /rx\.doctorName\.toLowerCase\(\)\.includes/);
});

test("each consultation note shows under its own label (A215)", () => {
  const source = pageSource();

  assert.match(source, /label: "Clinical Notes", text: rx\.clinicalNotes/);
  assert.match(source, /label: "Examination Note", text: rx\.examination/);
  assert.match(source, /label: "Advice", text: rx\.advice/);
  assert.match(source, /label: "General Instructions",\s*text: rx\.generalInstructions/);
  // Clinical notes no longer fall back to (or stand in for) the advice.
  assert.doesNotMatch(source, /rx\.clinicalNotes \|\| rx\.advice/);
  // The doctor's private note is never part of the patient's view.
  assert.doesNotMatch(source, /rx\.doctorNote|rx\.privateNote/);
});

test("the portal service carries the examination and general instructions, never the private note (A215)", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "../../../../services/patient-portal.service.ts"),
    "utf8",
  );

  assert.match(source, /examination: asString\(record\.examination\)/);
  assert.match(
    source,
    /generalInstructions: asString\(record\.generalInstructions\)/,
  );
  assert.doesNotMatch(source, /doctorNote/);
});
