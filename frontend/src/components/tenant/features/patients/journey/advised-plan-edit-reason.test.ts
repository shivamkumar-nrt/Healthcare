import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * QA 04-12 #248: saving an advised-plan edit with no "Reason for edit" only
 * raised a toast in the corner; the empty box itself looked fine. Like other
 * required fields, the box now turns red with the message under it.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "JourneyAdvisedPlans.tsx"),
  "utf8",
);

test("a missing edit reason marks the reason box as invalid", () => {
  assert.match(source, /const \[reasonMissing, setReasonMissing\] = useState\(false\)/);
  assert.match(source, /setReasonMissing\(true\)/);
  assert.match(source, /aria-invalid=\{reasonMissing\}/);
  assert.match(source, /reasonMissing \? invalidInputClass : inputClass/);
  assert.match(source, /const invalidInputClass =[\s\S]*?border-red-500/);
});

test("typing a reason clears the error", () => {
  assert.match(
    source,
    /setReason\(event\.target\.value\);\s*if \(event\.target\.value\.trim\(\)\) setReasonMissing\(false\);/,
  );
});
