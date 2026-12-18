import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const quickViewPath = path.join(
  import.meta.dirname,
  "components",
  "QuickViewPatient.tsx",
);

test("patient quick view shows no IPD admission block or static IPD data", () => {
  const source = fs.readFileSync(quickViewPath, "utf8");

  assert.doesNotMatch(source, /@\/components\/tenant\/features\/ipd\/data\/ipd/);
  assert.doesNotMatch(source, /admissionsData/);
  // The disabled block held a hardcoded empty list; it is removed outright
  // rather than kept as dead UI over static data.
  assert.doesNotMatch(source, /IPD Admission History/);
  assert.doesNotMatch(source, /const patientAdmissions/);
});
