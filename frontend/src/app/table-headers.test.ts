import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * Table headers read the same everywhere: one size, weight, case and family.
 *
 * They had drifted into four sizes (0.5625 to 0.6875rem, `text-xs`), some
 * uppercase and letter-spaced, while every sortable header sat in a <button>
 * the stylesheet sizes at body text: so "Age / Gender" or "Description" was a
 * tiny caps label beside a full-size "Patient". About 800 header cells across
 * both apps set their own type; one rule in each stylesheet now overrides them
 * all, and keeps future tables in line.
 *
 * Calendars and the printed document designs (consultation sheets, pharmacy
 * invoice and credit note) are left out: they copy a paper layout.
 */
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const stylesheets = {
  frontend: read("./globals.css"),
  pharmacy: read("../../../pharmacy/src/app/globals.css"),
};

for (const [app, css] of Object.entries(stylesheets)) {
  test(`${app}: every table header uses the body size, medium weight, normal case`, () => {
    const rule = css.match(/\nth:not\([^{]*\{([^}]*)\}/);
    assert.ok(rule, "an unlayered table header rule");
    const body = rule[1];
    assert.match(body, /font-size:\s*var\(--text-base\)\s*!important/);
    assert.match(body, /font-weight:\s*var\(--font-weight-medium\)\s*!important/);
    assert.match(body, /font-family:\s*inherit\s*!important/);
    assert.match(body, /text-transform:\s*none\s*!important/);
    assert.match(body, /letter-spacing:\s*normal\s*!important/);
  });
}

test("frontend: every table header is the shared table's grey, in both themes", () => {
  const light = stylesheets.frontend.match(
    /\nth:not\([^{]*\{[^}]*\}[\s\S]*?\nth:not\([^{]*\{([^}]*)\}/,
  );
  assert.ok(light, "a table header colour rule");
  assert.match(light[1], /color:\s*var\(--color-gray-600[^;]*!important/);
  assert.match(
    stylesheets.frontend,
    /\.dark th:not\([^{]*\{[^}]*color:\s*var\(--color-zinc-400[^;]*!important/,
  );
});

test("the rule leaves calendars and printed sheets alone", () => {
  assert.match(stylesheets.frontend, /th:not\([^{]*\[data-print-sheet\] \*/);
  assert.match(stylesheets.frontend, /th:not\([^{]*\[data-slot="calendar"\] \*/);
  assert.match(stylesheets.pharmacy, /th:not\([^{]*\.inv-paper \*/);
  for (const sheet of ["BoldSheet", "ClassicSheet", "MinimalSheet"]) {
    const source = read(
      `../components/tenant/features/consultations/print-templates/${sheet}.tsx`,
    );
    assert.match(source, /<table\b[^>]*\bdata-print-sheet\b/, sheet);
  }
});
