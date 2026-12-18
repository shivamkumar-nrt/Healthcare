import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("scheduled procedure detail exposes consent-gated lifecycle actions", () => {
  const filePath = path.join(
    import.meta.dirname,
    "ViewScheduledProcedurePage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const STATUS_STEPS = \[/);
  assert.match(
    source,
    /Consent must be signed or waived before starting procedure/,
  );
  assert.match(source, /Mark Pre-Op/);
  assert.match(source, /Start \(Engaged\)/);
  assert.match(source, /Check Out/);
  assert.match(source, /label: "Not Available"/);
  assert.doesNotMatch(source, /Move to Recovery/);
  assert.match(source, /SelectItem value="Waived"/);
});
