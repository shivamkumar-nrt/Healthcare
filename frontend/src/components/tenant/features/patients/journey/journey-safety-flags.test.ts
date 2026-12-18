import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("allergies, lab-due flags and conditions are one Safety flags card", () => {
  const sidebar = read("./JourneySidebar.tsx");
  // One card, leading the sidebar (user request 26-10-2026).
  const headings = sidebar.match(/Safety flags\r?\n\s*<\/h3>/g) ?? [];
  assert.equal(headings.length, 1);
  assert.doesNotMatch(sidebar, /<Card title="Safety flags">/);
  // No separate Allergies card any more.
  assert.doesNotMatch(sidebar, /\n\s*Allergies\r?\n\s*<\/p>/);
  assert.ok(
    sidebar.search(/Safety flags\r?\n\s*<\/h3>/) <
      sidebar.indexOf('<Card title="Latest vitals">'),
  );
  // The conditions on record, as the patient portal shows them.
  assert.match(sidebar, /sidebar\.medicalHistory\.map\(\(condition\) =>/);
  assert.match(sidebar, /No allergies or flags recorded\./);

  const rail = read("../../patient-portal/desktop/portal-rail.tsx");
  assert.match(rail, /<EmptyLine>No allergies or flags recorded\.<\/EmptyLine>/);
});
