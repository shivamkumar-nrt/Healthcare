import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildQuickLabTestPayload,
  quickLabTestSchema,
  quickLabTestShortName,
} from "./consultation-lab-orders.helpers.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("a test the catalogue lacks gets a usable short name", () => {
  assert.equal(quickLabTestShortName("Vitamin B12 Level"), "VB12L");
  assert.equal(quickLabTestShortName("Ferritin"), "FERRIT");
  assert.equal(quickLabTestShortName("CRP"), "CRP");
  assert.ok(quickLabTestShortName("X").length >= 2);
  assert.ok(quickLabTestShortName("a".repeat(80)).length <= 40);
});

test("a doctor-added test joins the master list with safe defaults", () => {
  const payload = buildQuickLabTestPayload({
    name: "  Vitamin D (25-OH) ",
    sampleType: "Serum",
    price: 1200,
  });
  assert.equal(payload.name, "Vitamin D (25-OH)");
  assert.equal(payload.sampleType, "Serum");
  assert.equal(payload.price, 1200);
  assert.equal(payload.isActive, true);
  // One result line named after the test, so results can be entered at once.
  assert.deepEqual(payload.parameters, [
    { name: "Vitamin D (25-OH)", unit: "", refRangeMale: "", refRangeFemale: "" },
  ]);
  assert.match(payload.instructions, /Test Catalog/);
});

test("the quick form needs a name and a non-negative price", () => {
  assert.equal(
    quickLabTestSchema.safeParse({ name: "B", sampleType: "Blood", price: 0 }).success,
    false,
  );
  assert.equal(
    quickLabTestSchema.safeParse({ name: "Ferritin", sampleType: "Blood", price: -5 }).success,
    false,
  );
  assert.equal(
    quickLabTestSchema.safeParse({ name: "Ferritin", sampleType: "Serum", price: "450" }).success,
    true,
  );
});

test("the lab order sheet adds a missing test and takes an outside report", () => {
  const panel = read("./ConsultationLabOrderPanel.tsx");
  // A search with no match offers the test as new.
  assert.match(panel, /emptyAction=\{\(query\) =>/);
  assert.match(panel, /as a new test/);
  assert.match(panel, /labService\.createTest\(/);
  assert.match(panel, /onTestCreated\?\.\(test\)/);
  // The upload is an outside lab report, for the tests it covers.
  assert.match(panel, /Outside Lab Report \(optional\)/);
  assert.match(panel, /Tick the tests this outside report covers/);

  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /labService\.importExternalReport\(savedOrder\.id/);
  assert.doesNotMatch(page, /labOrderDraft\?\.reportFile\b/);
  assert.match(page, /onTestCreated=\{\(test\) =>/);

  const select = read("../../../ui/select.tsx");
  assert.match(select, /emptyAction\?: \(query: string\) => React\.ReactNode;/);
});
