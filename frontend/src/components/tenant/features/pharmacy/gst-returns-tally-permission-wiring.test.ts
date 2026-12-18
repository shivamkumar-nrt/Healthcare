import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * GET pharmacy/tally/export takes tenant:pharmacy.accounting:read or
 * tenant:pharmacy.costs:read - the file carries purchase values and write-offs
 * at cost. The GST & Tally page opens on the stock permission, so the Tally
 * actions have to follow the export's own permission or a stock-only role is
 * offered a button that always answers 403.
 */

const dir = import.meta.dirname;
const page = fs.readFileSync(path.join(dir, "GstReturnsPage.tsx"), "utf8");

test("the Tally gate is the export endpoint's permission, not the page's", () => {
  const gate = page.match(/const canExportTally =([\s\S]*?);/);
  assert.ok(gate, "canExportTally is defined");
  assert.match(gate[1], /tenant:pharmacy\.accounting:read/);
  assert.match(gate[1], /tenant:pharmacy\.costs:read/);
  assert.doesNotMatch(gate[1], /tenant:pharmacy\.inventory:stock/);
});

test("the header action is only offered to a role that may export", () => {
  assert.match(page, /actions=\{\s*canExportTally\s*\?/);
});

test("both download buttons and the handler follow the same gate", () => {
  const disabled = page.match(
    /disabled=\{isExporting \|\| !canExportTally \|\| !periodValid\}/g,
  );
  assert.equal(disabled?.length, 2);
  assert.match(
    page,
    /const handleTallyExport = async[\s\S]*?if \(!canExportTally\)/,
  );
});
