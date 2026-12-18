import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Medical Masters → Prescription Templates (18-11-2026). The page needs auth,
 * the dashboard shell and several services, so these read the source: the
 * page must check its own permissions, and the Add/Edit modal must be a
 * React Hook Form with the same medicine table as the consultation.
 */
const read = (file: string) =>
  fs.readFileSync(path.join(import.meta.dirname, file), "utf8");

const page = read("PrescriptionTemplatesMasterPage.tsx");
const formDialog = read("PrescriptionTemplateFormDialog.tsx");
const viewDialog = read("PrescriptionTemplateViewDialog.tsx");
const route = fs.readFileSync(
  path.join(
    import.meta.dirname,
    "../../../../app/(tenant)/tenant/(dashboard)/medical-masters/prescription-templates/page.tsx",
  ),
  "utf8",
);

describe("Prescription Templates master", () => {
  test("the route renders the page", () => {
    assert.match(route, /<PrescriptionTemplatesMasterPage\s*\/>/);
  });

  test("each control follows its own permission", () => {
    assert.match(page, /"tenant:medical-masters\.prescription-templates"/);
    for (const action of ["create", "update", "delete"]) {
      assert.match(page, new RegExp(`hasAction\\("${action}"\\)`));
    }
    assert.doesNotMatch(page, /Import/);
  });

  test("the list shows doctor, diagnoses, medicines and status, and filters by doctor", () => {
    for (const header of ["Name", "Doctor", "Diagnoses", "Medicines", "Status"]) {
      assert.match(page, new RegExp(`header: "${header}"`));
    }
    assert.match(page, /All doctors/);
    assert.match(page, /doctorFilter/);
  });

  test("Add/Edit is a React Hook Form with the Zod schema", () => {
    assert.match(formDialog, /zodResolver\(prescriptionTemplateMasterSchema\)/);
    assert.match(formDialog, /setError\("name"/);
  });

  test("the modal has the consultation's prescription fields", () => {
    // Same table as the EMR: medicine/generic, dose, frequency, timing,
    // duration, start from, instructions, and the medicine search bar.
    assert.match(formDialog, /<ManualPrescriptionTable\b/);
    assert.match(formDialog, /General Instructions/);
    assert.match(formDialog, /<PrescriptionTemplateDiagnosisPicker\b/);
    assert.match(formDialog, /listMedicineSuggestions\(/);
  });

  test("view shows the medicines read-only", () => {
    for (const label of [
      "Medicine",
      "Dose",
      "Frequency",
      "Timing",
      "Duration",
      "Start from",
      "Instructions",
    ]) {
      assert.match(viewDialog, new RegExp(`"${label}"`));
    }
    assert.match(viewDialog, /General Instructions/);
  });
});

describe("the modal keeps what is typed", () => {
  test("the form resets only when opened or switched to another template", () => {
    // The doctor list loading late changes the default doctor; that must not
    // wipe a half-filled form.
    assert.match(formDialog, /\}, \[open, template, reset\]\);/);
    assert.match(formDialog, /itemsErrorMessage\(errors\.items\)/);
  });

  test("the diagnosis picker only offers results for what is typed now", () => {
    const picker = read("PrescriptionTemplateDiagnosisPicker.tsx");
    assert.match(picker, /debounced === query\.trim\(\)/);
    assert.match(picker, /\}, \[debounced\]\);/);
  });
});
