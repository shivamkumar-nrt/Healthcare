import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * QA P5 / P6 (Pharmacy sheet): the printed bill showed each line's quantity
 * twice - "Qty: 15 pieces" under the name and 15 in the Qty column - and on the
 * 80 mm roll the item rows did not line up with the column header or the
 * receipt's right edge. The components are JSX, so these read their source.
 */

const source = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), "utf8");

for (const file of ["InvoicePrint.tsx", "CreditNotePrint.tsx"]) {
  test(`${file}: the quantity under an item's name is only the pack breakdown`, () => {
    const text = source(file);
    assert.doesNotMatch(text, /Qty:? \$\{lineQtyText\(line\)\}/);
    assert.match(text, /packQtyText\(line\)/);
  });

  test(`${file}: the total row leaves the quantity to the Qty column`, () => {
    const text = source(file);
    // "Total (3 items · 36 pieces)" beside 36 in the Qty column said it twice.
    assert.doesNotMatch(text, /`Total \([\s\S]{0,160}totalQtyText/);
    assert.doesNotMatch(text, /items\} · \$\{qty\}/);
  });
}

test("the 80 mm text column is exactly as wide as the fixed-width item rows", () => {
  const text = source("InvoicePrint.tsx");
  // Every row - item rows, key/value rows, rules - shares one right edge.
  assert.match(text, /\.inv-thermal\{width:80mm;padding:3mm max\(2mm, calc\(\(80mm - \$\{THERMAL_LINE_CHARS\}ch\) \/ 2\)\) 6mm;/);
});
