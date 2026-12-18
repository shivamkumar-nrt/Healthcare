import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Prescription templates on the consultation page (18-11-2026, revision 2):
 * select only. Templates are created and edited in Medical Masters →
 * Prescription Templates.
 *
 * The page is too heavy to render in a unit test (router, auth, tenant, a
 * dozen services), so these read the source.
 */

const read = (file: string) =>
  fs.readFileSync(path.join(import.meta.dirname, file), "utf8");

const page = read("StartConsultationPage.tsx");
const menu = read("PrescriptionTemplateMenu.tsx");
const suggestion = read("PrescriptionTemplateSuggestion.tsx");
const hook = read("use-prescription-templates.ts");

const prescriptionsSection = page.slice(
  page.indexOf("prescriptions: ("),
  page.indexOf("<ManualPrescriptionTable"),
);

describe("the consultation only selects templates", () => {
  test("the menu sits in the section header and there is no save", () => {
    assert.match(prescriptionsSection, /actions=\{/);
    assert.match(prescriptionsSection, /<PrescriptionTemplateMenu\b/);
    assert.doesNotMatch(page, /Save as template/);
    assert.doesNotMatch(page, /PrescriptionTemplateSaveDialog/);
    assert.equal(
      fs.existsSync(
        path.join(import.meta.dirname, "PrescriptionTemplateSaveDialog.tsx"),
      ),
      false,
    );
  });

  test("the menu cannot delete", () => {
    assert.doesNotMatch(menu, /confirmAction|onDelete|Trash2/);
    assert.match(menu, /Medical Masters/);
  });

  test("the diagnosis suggestion sits above the medicine table", () => {
    assert.match(prescriptionsSection, /<PrescriptionTemplateSuggestion\b/);
    assert.match(suggestion, /matchingTemplates\(/);
  });

  test("templates are the appointment doctor's, loaded by appointment", () => {
    assert.match(page, /usePrescriptionTemplates\(consultation\.id\)/);
    assert.match(hook, /prescriptionTemplatesService\.forAppointment\(appointmentId\)/);
    assert.match(
      hook,
      /prescriptionTemplatesService\s*\.markUsed\(appointmentId, id\)/,
    );
    assert.doesNotMatch(hook, /\.save\(|\.remove\(/);
  });

  test("the suggestion matches on the page's structured diagnoses", () => {
    assert.match(
      page,
      /diagnoses\s*\.map\(\(diagnosis\) => \(\{\s*code: diagnosis\.code,\s*description: diagnosis\.description,\s*\}\)\)/,
    );
  });
});

describe("selecting a template adds to the list and never duplicates", () => {
  test("duplicates are checked against every row on the page, AI ones included", () => {
    assert.match(page, /mergeTemplateRows\(prescriptions, template\.items\)/);
  });

  test("each new medicine is appended as a manual row", () => {
    const apply = page.slice(
      page.indexOf("const applyPrescriptionTemplate"),
      page.indexOf("const applyPrescriptionTemplate") + 2500,
    );
    assert.match(apply, /appendManualRow\(/);
    assert.match(apply, /markUsed\(template\.id\)/);
    // General instructions are only filled in when the field is empty.
    assert.match(apply, /current\.trim\(\) \? current : /);
  });

  test("nothing is applied while the saved prescription is still loading", () => {
    // The load replaces the rows when it lands, so anything appended before
    // it would vanish after the toast said it was added.
    const apply = page.slice(
      page.indexOf("const applyPrescriptionTemplate"),
      page.indexOf("const applyPrescriptionTemplate") + 600,
    );
    assert.match(apply, /if \(isPrescriptionDetailLoading\) \{?\s*return;/);
    assert.match(
      prescriptionsSection,
      /<PrescriptionTemplateMenu[\s\S]*?disabled=\{isPrescriptionDetailLoading\}/,
    );
    assert.match(
      prescriptionsSection,
      /!isPrescriptionDetailLoading \? \(\s*<PrescriptionTemplateSuggestion/,
    );
    assert.match(menu, /disabled=\{disabled\}/);
  });
});
