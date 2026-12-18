import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * QA 77. A sort button resets `text-transform` (Tailwind's preflight), so on an
 * `uppercase` <th> the sortable columns stayed "Room" while the plain ones beside
 * them turned into "EQUIPMENT". One table, two cases. Most columns sort, so the
 * header takes their case rather than the other way round.
 */
const source = readFileSync(new URL("./DataTable.tsx", import.meta.url), "utf8");

test("the header cell does not force a case its sort buttons ignore", () => {
  const headerCell = source.match(/<th\b[\s\S]*?className=\{`([^`]*)`\}/);
  assert.ok(headerCell, "the table header cell");
  assert.doesNotMatch(headerCell[1], /\buppercase\b/);
});

/*
 * Same root, other property: the global stylesheet sizes every <button> at the
 * body size, so sortable headers read large while a plain one beside them
 * ("Description") kept the cell's tiny size. Plain headers take the button's.
 */
test("a column that does not sort is labelled at the sort buttons' size", () => {
  const plainHeader = source.match(
    /getCanSort\(\) \?[\s\S]*?<\/button>\s*\) : \(\s*<span className="([^"]*)">/,
  );
  assert.ok(plainHeader, "the non-sortable header is wrapped in a sized span");
  assert.match(plainHeader[1], /\btext-base\b/);
  assert.match(plainHeader[1], /\bfont-medium\b/);
});
