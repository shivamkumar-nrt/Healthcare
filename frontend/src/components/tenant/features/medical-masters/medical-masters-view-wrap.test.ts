import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * A description typed as one long unbroken word ran straight out of the view
 * box and across the page. Text a clinic types into a master is wrapped at any
 * character in the view box, in the header band as well as the body.
 */
const read = (file: string) =>
  readFileSync(new URL(`./${file}`, import.meta.url), "utf8");

test("the named master view wraps a long name and description", () => {
  const source = read("NamedMedicalMastersPage.tsx");
  assert.match(source, /<h2 className="[^"]*\bwrap-anywhere\b[^"]*">\s*\{viewRow\.name\}/);
  assert.match(source, /<p className="[^"]*\bwrap-anywhere\b[^"]*">\s*\{viewRow\.description\}/);
});

test("the diagnosis view wraps a long description in its header", () => {
  const source = read("DiagnosisMastersPage.tsx");
  assert.match(
    source,
    /<h2 className="[^"]*\bwrap-anywhere\b[^"]*">\s*\{viewRow\.description\}/,
  );
});
