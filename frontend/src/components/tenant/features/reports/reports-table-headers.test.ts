import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * The Reports tables printed their headers in the same grey as the rows under
 * them, so "Source", "Status" and "Amount" did not read as labels. Headers use
 * the shared table's label colour, and the data tables its header band.
 */
const source = readFileSync(new URL("./ReportsPage.tsx", import.meta.url), "utf8");

test("no Reports table header is in the row grey", () => {
  const headers = source.match(/<th\b[^>]*className="[^"]*"/g) ?? [];
  assert.ok(headers.length >= 7, "the Reports table headers");
  for (const header of headers) {
    assert.doesNotMatch(header, /\btext-gray-500\b/, header);
    assert.match(header, /\btext-gray-600\b/, header);
  }
});

test("the data tables carry the shared header band", () => {
  const bands = source.match(/<thead className="bg-gray-50 dark:bg-zinc-900">/g) ?? [];
  assert.equal(bands.length, 2);
});
