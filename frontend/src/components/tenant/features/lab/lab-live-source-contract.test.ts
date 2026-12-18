import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const labDir = import.meta.dirname;

function readLabFile(fileName: string) {
  return fs.readFileSync(path.join(labDir, fileName), "utf8");
}

test("lab list exports are service backed instead of toast-only", () => {
  const catalog = readLabFile("TestCatalogPage.tsx");
  const orders = readLabFile("LabOrdersPage.tsx");
  const samples = readLabFile("SampleTrackingPage.tsx");
  const results = readLabFile("ResultEntryPage.tsx");

  assert.doesNotMatch(catalog, /onClick:\s*\(\) => toast\.success\("Tests exported!"\)/);
  assert.doesNotMatch(orders, /onClick:\s*\(\) => toast\.success\("Orders exported!"\)/);
  assert.doesNotMatch(samples, /onClick:\s*\(\) => toast\.success\("Samples exported!"\)/);
  assert.doesNotMatch(results, /onClick:\s*\(\) => toast\.success\("Results exported!"\)/);
  assert.match(catalog, /downloadTestsExport/);
  assert.match(orders, /downloadOrdersExport/);
  assert.match(samples, /downloadSamplesExport/);
  assert.match(results, /downloadResultsExport/);
});

test("lab report generation uses existing pdf endpoint", () => {
  const results = readLabFile("ResultEntryPage.tsx");

  assert.doesNotMatch(results, /toast\.info\("Report generated!"\)/);
  assert.match(results, /getOrderReportPdfUrl/);
  assert.match(results, /window\.open/);
});

test("sample quick view status actions call live sample status updates", () => {
  const samples = readLabFile("SampleTrackingPage.tsx");

  assert.match(samples, /mutateSampleStatus\(s\.id, "Collected"\)/);
  assert.match(samples, /mutateSampleStatus\(s\.id, "Processing"\)/);
  assert.doesNotMatch(
    samples,
    /onClick=\{\(\) => \{\s*toast\.success\(`Sample collected/,
  );
  assert.doesNotMatch(
    samples,
    /onClick=\{\(\) => \{\s*toast\.success\(`\$\{s\.id\} processing started/,
  );
});

